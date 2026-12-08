import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, realpath, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {downloadPinnedFile, findUv} from './skintokens-setup.mjs';
import {loadConfig, REPO_ROOT, resolveBlender} from '../lib/config.mjs';
import {activeProject, contained, projectId, projectUrl} from './projects.mjs';
import {readGlb} from './export-glb.mjs';

const execute = promisify(execFile);
const root = resolve(REPO_ROOT,'../data/anymove');
const source = join(root,'source');
const python = join(root,'venv/Scripts/python.exe');
const clip = 'runs/dragon/videos/roar/s1/h3max.mp4';
const revision = '7a82a0a8fadffddd5c24fabf0697d9b6c814ce6e';
const transformersVersion = '5.20.2';
const config = 'https://huggingface.co/facebook/dinov2-with-registers-base/resolve/a1d738ccfa7ae170945f210395d99dde8adb1805/config.json';
const release = 'https://github.com/Patch-gg/anymove/releases/download/examples-v1/';
const demoAssets = [
  ['dragon.glb','assets/dragon/model.glb',13256908,'bf2f97d4220cad1c208580fde139990da7b9552717f7962c9e9f081ce79d8128'],
  ['reader-dragon.pt','runs/dragon/reader.pt',355306587,'17066c0f4c3900445b6e406271d7ac9d113094888f84655d1c50b8c5a661f29a'],
  ['ref-dragon.png','runs/dragon/ref/ref.png',209092,'9c7ad169c241842202bb3c68413b3633aa084706d96a80d58015de4b8d67a9fb'],
  ['clip-dragon-roar.mp4',clip,3766498,'135f4e8d79f7b8f76c122cc4abce7bc3d8f3f7a3cfd44350f3e82939ad7855f6']
];
let status = {running:false, message:''};
let active;
export const anyMoveJobs = new Set();

async function exists(file) {
  try { return (await stat(file)).size > 0; }
  catch(error) { if (error.code === 'ENOENT') return false; throw error; }
}

export async function anyMoveStatus() {
  return {...status, ready:await isReady()};
}

async function isReady() {
  const file = join(root,'ready.json');
  if (!await exists(file)) return false;
  const installed = JSON.parse(await readFile(file,'utf8'));
  if (installed.revision !== revision || installed.transformersVersion !== transformersVersion) return false;
  const required = [python,join(root,'dinov2-config.json'),join(source,'mocap/solve.py'),
    join(source,'assets/dragon/rigged/rigged.blend'),join(source,'assets/dragon/rigged/rig_info.json'),
    ...demoAssets.map(([,file])=>join(source,file))];
  return (await Promise.all(required.map(exists))).every(Boolean);
}

function report(message) { status = {...status,running:true,message}; }

async function command(binary,args,cwd,env = process.env) {
  try {
    return await execute(binary,args,{cwd,env,windowsHide:true,maxBuffer:4*1024**2});
  } catch(error) {
    const detail = /ANYMOVE_ERROR: ([^\r\n]+)/.exec(error.stderr ?? '')?.[1];
    throw new Error(detail ?? status.message+' failed. '+(error.stderr ?? '').trim().split(/\r?\n/).at(-1).slice(0,320));
  }
}

function blender(args,env) {
  const binary = resolveBlender(loadConfig().config);
  if (!binary) throw new Error('Blender was not found. Check Settings.');
  return command(binary,['-b','--factory-startup','--python-exit-code','1',...args],source,env);
}

async function setup() {
  if (await isReady()) return;
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('AnyMove setup requires Windows x64.');
  await mkdir(source,{recursive:true});
  report('Checking NVIDIA GPU availability');
  await command('nvidia-smi.exe',['--query-gpu=name','--format=csv,noheader'],root);
  report('Preparing local AnyMove files');
  if (!await exists(join(source,'.git/HEAD'))) await command('git.exe',['init'],source);
  if (!await exists(join(source,'requirements.txt'))) {
    await command('git.exe',['fetch','--depth=1','https://github.com/bakboem/anymove.git',revision],source);
    await command('git.exe',['checkout','--detach',revision],source);
  }
  const {stdout} = await command('git.exe',['rev-parse','HEAD'],source);
  if (stdout.trim() !== revision) throw new Error('The local AnyMove checkout has an unsupported revision.');
  report('Downloading verified Dragon demo files');
  for (const [name,file,size,hash] of demoAssets) {
    await downloadPinnedFile({path:name,url:release+name,size,hash},join(source,file));
  }
  await downloadPinnedFile({path:'DINOv2 config',url:config,size:1002,
    hash:'6af60aa760138fc90db0ba37b7701730b140b9bf1742514412d03050e72bf7e0'},join(root,'dinov2-config.json'));
  report('Installing local Python and CUDA dependencies');
  const uv = await findUv(root);
  const env = {...process.env,UV_CACHE_DIR:process.env.UV_CACHE_DIR || join(root,'package-cache'),
    UV_PYTHON_INSTALL_DIR:join(root,'python'),UV_NO_PROGRESS:'1'};
  if (!await exists(python)) await command(uv,['venv','--python','3.11',join(root,'venv')],root,env);
  const pip = (...args) => command(uv,['pip','install','--python',python,...args],root,env);
  await pip('torch==2.7.0+cu128','torchvision==0.22.0+cu128','--index-url','https://download.pytorch.org/whl/cu128');
  await pip('transformers=='+transformersVersion,'numpy<2.5','opencv-python-headless==4.11.0.86','pillow');
  await command(python,['-c','import cv2, torch; torch.ones(1, device="cuda").item()'],source);
  report('Building the bundled Dragon rig');
  const dragon = join(source,'assets/dragon');
  const rigEnv = {...process.env,MOCAP_CREATURE:dragon};
  if (!await exists(join(dragon,'rigged/rigged.blend')) || !await exists(join(dragon,'rigged/rig_info.json'))) {
    await blender(['-P','blender/prep_mesh.py','--',join(dragon,'model.glb'),'3',join(dragon,'prep'),'0','y'],rigEnv);
    await blender(['-P','blender/build_rig.py','--',join(dragon,'prep/static.blend'),join(dragon,'rig.json'),join(dragon,'rigged')],rigEnv);
  }
  if (!await exists(join(dragon,'rigged/rigged.blend')) || !await exists(join(dragon,'rigged/rig_info.json'))) {
    throw new Error('Blender did not produce the Dragon rig.');
  }
  await writeFile(join(root,'ready.json'),JSON.stringify({revision,transformersVersion}));
}

async function capture(bytes) {
  if (!await isReady()) throw new Error('Set up the AnyMove demo first.');
  if (bytes && bytes.toString('ascii',4,8) !== 'ftyp') throw new Error('Choose a compatible two-view MP4 of the Dragon.');
  const project = await activeProject();
  if (!project) throw new Error('Create or open the S0 project first.');
  const folder = join(project.folder,'output');
  await mkdir(folder,{recursive:true});
  if (!contained(project.folder,await realpath(folder))) throw new Error('The output folder is outside the project.');
  const work = join(folder,'anymove-dragon-'+randomUUID().slice(0,8));
  await mkdir(work);
  let video = join(source,clip);
  if (bytes) {
    video = join(work,'motion.mp4');
    await writeFile(video,bytes);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^FAL_/i.test(key)));
  const dragon = join(source,'assets/dragon');
  Object.assign(env,{MOCAP_CREATURE:dragon,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'});
  const reader = fileURLToPath(new URL('./anymove-offline.py',import.meta.url));
  const detected = join(work,'det.npz'), motion = join(work,'motion.json');
  report('Reading joints in the two views');
  await command(python,[reader,join(root,'dinov2-config.json'),video,'runs/dragon/reader.pt','runs/dragon/ref/ref.png',detected],source,env);
  report('Fitting motion to the Dragon rig');
  await command(python,['-m','mocap.solve',detected,'assets/dragon/rigged/rig_info.json',motion],source,env);
  report('Baking and exporting the animation in Blender');
  await blender(['-P','blender/apply_motion.py','--',join(dragon,'rigged/rigged.blend'),join(dragon,'rigged/rig_info.json'),motion,work,'--glb'],env);
  const file = join(work,'animation.glb');
  const {gltf} = readGlb(await readFile(file));
  if (!gltf.meshes?.length || !gltf.skins?.length || !gltf.animations?.some(item=>item.channels?.length)) {
    throw new Error('Blender did not return a skinned model with an animation.');
  }
  const id = projectId(project,file);
  return {id,url:projectUrl(id)};
}

export function startAnyMove(mode, video) {
  if (active) throw new Error('An AnyMove job is already running.');
  status = {mode,running:true,message:'Starting AnyMove'};
  const job = mode === 'setup' ? setup() : capture(video);
  active = job.then(
    result => { status = {mode,running:false,message:result ? 'Animation saved in the project output.' : 'AnyMove is ready.',result}; },
    error => { status = {mode,running:false,message:error.message,error:true}; }
  ).finally(() => { anyMoveJobs.delete(active); active = undefined; });
  anyMoveJobs.add(active);
}
