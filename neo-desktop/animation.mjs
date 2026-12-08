import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { loadConfig, REPO_ROOT, resolveBlender } from '../lib/config.mjs';
import { activeProject, contained, projectFile, projectId, projectUrl } from './projects.mjs';
import { body } from './transfer.mjs';

const run = promisify(execFile);
const shared = resolve(REPO_ROOT,'../data/animations');
export const animationJobs = new Set();

export function sharedAnimation(name) {
  return /^[a-z0-9][a-z0-9_-]*-[a-f0-9]{8}\.glb$/i.test(name) ? join(shared,name) : null;
}

async function displayedModel(id,assets) {
  if (!assets.glbs.some(item=>item.name === id)) throw new Error('Load a character before importing an animation.');
  if (id.startsWith('projects/')) {
    const found = await projectFile(id);
    if (found) return found.file;
  } else {
    const file = await realpath(resolve(REPO_ROOT,id));
    if (contained(await realpath(REPO_ROOT),file)) return file;
  }
  throw new Error('The displayed model was not found.');
}

async function bake(req,url,assets,report) {
  const target = await displayedModel(url.searchParams.get('model'),assets);
  const original = basename(url.searchParams.get('name') ?? '');
  if (!/\.fbx$/i.test(original)) throw new Error('Choose a Mixamo FBX animation.');
  const blender = resolveBlender(loadConfig().config);
  if (!blender) throw new Error('Blender was not found. Check the environment in Settings.');
  const project = await activeProject();
  const base = project?.folder ?? await realpath(dirname(shared));
  const folder = project ? join(base,'animations') : shared;
  await mkdir(folder,{recursive:true});
  const realFolder = await realpath(folder);
  if (!contained(base,realFolder)) throw new Error('The animation folder is outside the project.');
  report(5,'Reading FBX');
  const data = await body(req,64*1024**2);
  if (data.toString('ascii',0,20) !== 'Kaydara FBX Binary  ') {
    throw new Error('Choose a binary FBX animation exported from Mixamo.');
  }
  const scratch = await mkdtemp(join(realFolder,'.bake-'));
  const name = original.replace(/\.fbx$/i,'');
  const label = name.replace(/[^a-z0-9 _()-]/gi,'_').trim().slice(0,75) || 'Animation';
  const stem = label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'animation';
  const filename = stem+'-'+randomUUID().slice(0,8)+'.glb';
  try {
    const source = join(scratch,'source.fbx');
    const decoded = join(scratch,'rig.glb');
    const clip = join(scratch,'clip.glb');
    const options = {cwd:REPO_ROOT,windowsHide:true,maxBuffer:2*1024**2};
    await writeFile(source,data);
    report(15,'Preparing character rig');
    let rig = target;
    try {
      await run(process.execPath,['stage4-mixamo/decode_glb.mjs',target,decoded],options);
      rig = decoded;
    } catch { }
    try {
      report(25,'Starting Blender');
      const process = run(blender,['-b','--factory-startup','--python-exit-code','1','-P',
        fileURLToPath(new URL('./bake-animation.py',import.meta.url)),'--',source,rig,clip,label],options);
      const lines = createInterface({input:process.child.stdout});
      lines.on('line',line => {
        const progress = /^FBX_PROGRESS (\d+) (.+)$/.exec(line);
        if (progress) report(Number(progress[1]),progress[2]);
      });
      try { await process; } finally { lines.close(); }
    } catch(error) {
      const problem = /FBX_IMPORT_ERROR: ([^\r\n]+)/.exec(error.stderr ?? '')?.[1];
      throw new Error(problem ?? 'Blender could not transfer this animation. Check the FBX and the displayed rig.');
    }
    report(96,'Validating animation clip');
    const bytes = await readFile(clip);
    const gltf = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    if (gltf.animations?.length !== 1 || !gltf.animations[0].channels?.length || gltf.meshes?.length) {
      throw new Error('Blender did not return an animation-only GLB.');
    }
    const output = join(realFolder,filename);
    await rename(clip,output);
    return {name:label,url:project ? projectUrl(projectId(project,output)) : '/api/neo-animation-clips/'+filename};
  } finally {
    if (dirname(await realpath(scratch)) === realFolder) await rm(scratch,{recursive:true,force:true});
  }
}

export function importFbx(req,url,assets,report = () => {}) {
  if (animationJobs.size) throw new Error('Blender is already processing an FBX animation.');
  const job = bake(req,url,assets,report);
  animationJobs.add(job);
  job.then(() => animationJobs.delete(job),() => animationJobs.delete(job));
  return job;
}
