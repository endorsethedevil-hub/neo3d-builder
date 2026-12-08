import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { loadConfig, resolveBlender } from '../lib/config.mjs';
import { codexTripo, makeTripoModel } from './tripo.mjs';
import { assertProjectOutput, contained, projectById, projectId } from './projects.mjs';

const root = process.cwd();
const views = { front:'frontal', left:'strict left profile', back:'strict rear', right:'strict right profile' };

export function processPaths(ref) {
  const {project:folder,file} = ref;
  const title = folder.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,42);
  const suffix = basename(file).match(/^[0-9a-f]{8}(?=-)/)?.[0];
  if (!suffix) throw new Error('Invalid reference ID.');
  const project = (title || 'charakter')+'-'+suffix;
  const jobDir = join(folder.folder,'runs',basename(file,extname(file)));
  const output = join(jobDir,'output',project+'.glb');
  return {project,jobDir,viewDir:join(jobDir,'views'),output,asset:projectId(folder,output)};
}

function run(binary,args,env) {
  return new Promise((resolve,reject) => {
    const child = spawn(binary,args,{cwd:root,env,stdio:'inherit',windowsHide:true});
    child.once('error',reject);
    child.once('close',code => code === 0 ? resolve() : reject(new Error(basename(binary)+' exited with code '+code+'.')));
  });
}

function environment() {
  const blender = resolveBlender(loadConfig().config);
  if (!blender) throw new Error('Blender was not found. Check the environment in Settings.');
  execFileSync((process.env.CHARPIPE_PYTHON || 'python3'),['--version'],{windowsHide:true,stdio:'ignore'});
  const login = spawnSync('codex',['login','status'],{windowsHide:true,encoding:'utf8',timeout:5000});
  if (login.status !== 0 || !`${login.stdout}\n${login.stderr}`.includes('Logged in using ChatGPT')) {
    throw new Error('Sign in to Codex CLI with ChatGPT to generate the reference views.');
  }
  return {blender,disabledServers:codexTripo(),env:{...process.env,BLENDER_BIN:blender,PYTHONUTF8:'1',PYTHONUNBUFFERED:'1'}};
}

async function refineImport([projectKey,input,output,settings]) {
  const project = await projectById(projectKey);
  if (!contained(project.folder,await realpath(input))) throw new Error('The imported GLB is outside the project folder.');
  await assertProjectOutput(project,output);
  if (!/\.glb$/i.test(output) || existsSync(output)) throw new Error('Choose a new GLB output filename.');
  const options = JSON.parse(settings);
  const blender = resolveBlender(loadConfig().config);
  if (!blender) throw new Error('Blender was not found. Check the environment in Settings.');
  const env = {...process.env,BLENDER_BIN:blender,PYTHONUTF8:'1',PYTHONUNBUFFERED:'1'};
  console.log('S3 · Validating the imported rigged GLB');
  await run((process.env.CHARPIPE_PYTHON || 'python3'),['stage2-tripo/check_glb.py','--max-tris','2000000','--allow-sockets',input],env);
  const pending = output.replace(/\.glb$/i,'-pending.glb');
  const args = ['bin/charpipe.mjs','refine','all','--in',input,'--out',pending,'--skip-check',
    '--work-dir',join(dirname(output),'refine',basename(output,extname(output))),
    '--texture-px',String(options.texturePx || 2048)];
  if (options.base) args.push('--base',String(options.base));
  if (options.noKtx2) args.push('--no-ktx2');
  if (options.pbr) args.push('--pbr');
  await run(process.execPath,args,env);
  await run((process.env.CHARPIPE_PYTHON || 'python3'),['stage2-tripo/check_glb.py','--max-tris','2000000','--allow-sockets',pending],env);
  await rename(pending,output);
  console.log('Game GLB: '+output);
}

async function generate(projectKey,reference,plan) {
  const projectInfo = await projectById(projectKey);
  const {folder} = projectInfo;
  const file = await realpath(reference);
  if (dirname(dirname(file)) !== folder || basename(dirname(file)) !== 'reference') {
    throw new Error('The reference is outside the project folder.');
  }
  const locations = processPaths({file,project:projectInfo});
  const {project,jobDir,viewDir,output} = locations;
  if (plan) {
    console.log(JSON.stringify({reference,steps:['S1 · Four reference views','S2 · Tripo HD and Mixamo rig','S3 · Blender and GLB'],output},null,2));
    return;
  }
  const {blender,disabledServers,env} = environment();
  await mkdir(viewDir,{recursive:true});
  await mkdir(join(jobDir,'output'),{recursive:true});
  if (!contained(folder,await realpath(viewDir)) || !contained(folder,await realpath(join(jobDir,'output')))) {
    throw new Error('The destination is outside the project folder.');
  }
  const state = join(jobDir,'run.json');
  const record = existsSync(state) ? JSON.parse(await readFile(state,'utf8')) : { reference:relative(folder,file) };
  const save = async () => {
    await writeFile(state+'.tmp',JSON.stringify(record,null,2));
    await rename(state+'.tmp',state);
  };
  if (record.reference !== relative(folder,file)) throw new Error('This run folder belongs to a different reference.');
  await save();

  console.log('[neo3d-stage:s1]');
  console.log('S1 · Four orthographic reference views');
  for (const [view,camera] of Object.entries(views)) {
    const image = join(viewDir,view+'.png');
    if (!existsSync(image)) {
      console.log('S1 · '+view);
      const prompt = join(jobDir,'prompt-'+view+'.txt');
      await writeFile(prompt,[
        'Create one full-body '+camera+' orthographic modeling reference of the exact character in the first source image.',
        'Preserve the visible anatomy, face silhouette, eye shape, mouth, tongue, hair, outfit and equipment, colors and texture.',
        'Preserve all existing appendages at their visible lengths. Never invent a tail, extra limbs, props, or anatomy.',
        'Use the same neutral A-pose and height for all views, with arms slightly separated from the torso and flat feet.',
        'Use a plain light gray backdrop, no text, even lighting, full body and all appendages fully in frame.',
        view === 'front' ? '' : 'The second reference is the front view: match its pose and scale without changing the original design.'
      ].join('\n'));
      await run(process.execPath,['bin/charpipe.mjs','concept','gen','--engine','codex','--prompt',prompt,
        '--out',image,'--ref',reference,...(view==='front'?[]:['--ref',join(viewDir,'front.png')]),'--yes'],env);
    }
    const meta = await sharp(image).metadata();
    if (meta.format !== 'png' || !meta.width || !meta.height) throw new Error('Invalid reference view: '+view);
  }

  console.log('[neo3d-stage:s2]');
  const raw = join(jobDir,'output',project+'-rig.glb');
  if (!existsSync(raw)) await makeTripoModel(project,viewDir,raw,record,save,disabledServers);
  await run((process.env.CHARPIPE_PYTHON || 'python3'),['stage2-tripo/check_glb.py','--max-tris','2000000',raw],env);

  console.log('[neo3d-stage:s3]');
  console.log('S3 · Editable Blender file and optimized GLB');
  const blend = join(jobDir,'output',project+'.blend');
  if (!existsSync(blend)) {
    await run(blender,['-b','--factory-startup','--python-exit-code','1','-P',
      fileURLToPath(new URL('./save-blend.py',import.meta.url)),'--',resolve(raw),resolve(blend)],env);
  }
  const pending = output.replace(/\.glb$/,'-pending.glb');
  if (!existsSync(output)) {
    await run(process.execPath,['bin/charpipe.mjs','refine','all','--in',raw,'--out',pending,
      '--work-dir',join(jobDir,'refine'),'--max-raw-tris','2000000','--texture-px','2048','--no-ktx2','--pbr'],env);
    await run((process.env.CHARPIPE_PYTHON || 'python3'),['stage2-tripo/check_glb.py','--max-tris','2000000','--allow-sockets',pending],env);
    await rename(pending,output);
  }
  console.log('Complete: '+output);
  console.log('Add your own clips to use Mixamo animation and Motion Repair.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const [name,ref,mode] = args;
  const job = name === '--refine-import' ? refineImport(args.slice(1)) :
    name && ref ? generate(name,resolve(ref),mode==='--plan') : Promise.reject(new Error('Load a reference image first.'));
  job.catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
