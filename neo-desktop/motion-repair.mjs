import {randomUUID} from 'node:crypto';
import {mkdir, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, join, resolve} from 'node:path';
import {REPO_ROOT} from '../lib/config.mjs';
import {exportGlb, readGlb} from './export-glb.mjs';
import {activeProject, contained, projectFile, projectId, projectUrl} from './projects.mjs';
import {body} from './transfer.mjs';

const operations = {'in-place':'in-place', 'strip-fingers':'no-fingers'};
const finger = /hand(?:thumb|index|middle|ring|pinky)/i;
const root = /^(root|hips|armature)$/i;

function boneName(nodes, index) {
  return String(nodes?.[index]?.name ?? '').split(/[:|]/).at(-1)
    .replace(/^mixamorig\d*/i,'').replace(/[^a-z0-9]/gi,'');
}

function repairTracks(clip, nodes, operation) {
  let changed = 0;
  const tracks = [];
  for (const track of clip.tracks) {
    const name = boneName(nodes,track.node);
    if (operation === 'strip-fingers' && finger.test(name)) {
      changed++;
      continue;
    }
    if (operation === 'in-place' && track.path === 'translation' && root.test(name)) {
      const {values,interpolation,times} = track;
      const cubic = interpolation === 'CUBICSPLINE';
      const stride = cubic ? 9 : 3;
      if (!Array.isArray(times) || !Array.isArray(values) || !times.length || values.length !== times.length*stride) {
        throw new Error('The selected clip has an invalid root translation track.');
      }
      const first = cubic ? 3 : 0;
      const fixed = values.map((value,i) => {
        if (i%3 === 1) return value;
        if (cubic && Math.floor(i%9/3) !== 1) return 0;
        return values[first+i%3];
      });
      if (fixed.some((value,i)=>Math.abs(value-values[i])>1e-6)) {
        changed++;
        tracks.push({...track,values:fixed});
        continue;
      }
    }
    tracks.push(track);
  }
  return {changed,clip:{...clip,tracks}};
}

async function sourceModel(id,assets) {
  if (!assets.glbs.some(item=>item.name === id)) throw new Error('Load a GLB before repairing its animation.');
  if (id.startsWith('projects/')) {
    const found = await projectFile(id);
    if (found) return found.file;
  } else {
    const path = await realpath(resolve(REPO_ROOT,id));
    if (contained(await realpath(REPO_ROOT),path)) return path;
  }
  throw new Error('The displayed model file could not be found.');
}

export async function repairMotion(req, assets) {
  const {model, clip, operation, apply} = JSON.parse((await body(req,64*1024**2)).toString('utf8'));
  if (!Object.hasOwn(operations,operation)) throw new Error('Choose a motion repair action.');
  if (!Array.isArray(clip?.tracks) || !clip.tracks.length) throw new Error('Load and select an animation clip first.');
  const input = await sourceModel(model,assets);
  const source = await readFile(input);
  const {gltf} = readGlb(source);
  const result = repairTracks(clip,gltf.nodes,operation);
  if (!result.changed || apply !== true) return {changed:result.changed};
  if (!result.clip.tracks.length) throw new Error('This repair would remove every track from the selected clip.');

  const project = await activeProject();
  if (!project) throw new Error('Open an S0 project to save the repaired animation.');
  const folder = join(project.folder,'output');
  await mkdir(folder,{recursive:true});
  const realFolder = await realpath(folder);
  if (!contained(project.folder,realFolder)) throw new Error('The output folder is outside the project.');
  const stem = basename(input).replace(/\.glb$/i,'');
  const file = join(realFolder,stem+'-'+operations[operation]+'-'+randomUUID().slice(0,8)+'.glb');
  const pending = file.replace(/\.glb$/i,'-pending.glb');
  try {
    await writeFile(pending,exportGlb(source,result.clip),{flag:'wx'});
    await rename(pending,file);
  } finally { await rm(pending,{force:true}); }
  const id = projectId(project,file);
  return {changed:result.changed,id,url:projectUrl(id)};
}
