import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { REPO_ROOT } from '../lib/config.mjs';

export const PROJECTS_ROOT = resolve(REPO_ROOT,'../projects');
const activeFile = resolve(REPO_ROOT,'../data/project.json');
const foldersFile = resolve(REPO_ROOT,'../data/project-folders.json');

export function contained(folder,file) {
  const part = relative(folder,file);
  return Boolean(part) && !isAbsolute(part) && part !== '..' && !part.startsWith('..'+sep);
}

function validName(input) {
  const name = typeof input === 'string' ? input.trim() : '';
  return /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u.test(name) && !name.endsWith('.') &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name);
}

async function projectByName(name) {
  if (!validName(name)) throw new Error('Use a valid folder name of up to 60 characters.');
  const folder = await checkedFolder(join(PROJECTS_ROOT,name));
  const base = await realpath(PROJECTS_ROOT);
  if (!contained(base,folder) || relative(base,folder).toLowerCase() !== name.toLowerCase() || !(await stat(folder)).isDirectory()) {
    throw new Error('This folder is outside the Neo3D projects directory.');
  }
  return {id:name,name,folder};
}

async function savedFolders() {
  try { return JSON.parse(await readFile(foldersFile,'utf8')); }
  catch(error) { if (error.code === 'ENOENT') return {}; throw error; }
}

async function checkedFolder(path) {
  const folder = await realpath(path);
  const checkout = await realpath(REPO_ROOT);
  if (!basename(folder) || !relative(checkout,folder) || contained(checkout,folder) ||
      contained(folder,checkout) || !(await stat(folder)).isDirectory()) {
    throw new Error('Choose a project folder outside the Git checkout.');
  }
  for (let candidate = folder; dirname(candidate) !== candidate; candidate = dirname(candidate)) {
    const metadata = await stat(join(candidate,'.git')).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (metadata) throw new Error('Choose a project folder outside any Git checkout.');
  }
  return folder;
}

export async function projectById(id) {
  const folders = await savedFolders();
  if (!Object.hasOwn(folders,id)) return projectByName(id);
  const folder = await checkedFolder(folders[id]);
  return {id,name:basename(folder),folder};
}

export async function activeProject() {
  try {
    const {id,name} = JSON.parse(await readFile(activeFile,'utf8'));
    return await projectById(id ?? name);
  } catch(error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function projectList() {
  let records = [];
  try { records = await readdir(PROJECTS_ROOT,{withFileTypes:true}); }
  catch(error) { if (error.code !== 'ENOENT') throw error; }
  const projects = records.filter(item => item.isDirectory() && validName(item.name))
    .map(({name}) => ({id:name,name,folder:join(PROJECTS_ROOT,name)}));
  for (const [id,folder] of Object.entries(await savedFolders())) {
    projects.push({id,name:basename(folder),folder});
  }
  return projects.sort((a,b) => a.name.localeCompare(b.name) || a.folder.localeCompare(b.folder));
}

export async function saveJson(path,value) {
  const temp = path+'.'+randomUUID();
  await mkdir(resolve(path,'..'),{recursive:true});
  await writeFile(temp,JSON.stringify(value),{flag:'wx'});
  await rename(temp,path);
}

export async function selectProject(input,create) {
  const name = typeof input === 'string' ? input.trim() : '';
  if (create) {
    if (!validName(name)) throw new Error('Use a valid folder name of up to 60 characters.');
    await mkdir(PROJECTS_ROOT,{recursive:true});
    try { await mkdir(join(PROJECTS_ROOT,name)); }
    catch(error) { if (error.code === 'EEXIST') throw new Error('This folder already exists. Select it from the project list.'); throw error; }
  }
  const project = await projectById(name);
  await saveJson(activeFile,project);
  return project;
}

export async function registerProjectFolder(path) {
  const folder = await checkedFolder(path);
  const name = basename(folder);
  const base = await realpath(PROJECTS_ROOT).catch(error => {
    if (error.code === 'ENOENT') return PROJECTS_ROOT;
    throw error;
  });
  if (!relative(base,dirname(folder)) && validName(name)) return selectProject(name,false);
  const folders = await savedFolders();
  let id = Object.entries(folders).find(([,known]) => !relative(known,folder))?.[0];
  if (!id) {
    id = 'external-'+randomUUID();
    folders[id] = folder;
    await saveJson(foldersFile,folders);
  }
  return selectProject(id,false);
}

export function projectId(project,file) {
  return ['projects',project.id,...relative(project.folder,file).split(sep)].join('/');
}

export function projectUrl(id) {
  return '/files/'+id.split('/').map(encodeURIComponent).join('/');
}

export async function projectFile(id) {
  const [prefix,projectKey,...parts] = String(id).split('/');
  if (prefix !== 'projects' || !parts.length || parts.some(p => !p || p.startsWith('.') || /[\\:]/.test(p))) return null;
  try {
    const project = await projectById(projectKey);
    const file = await realpath(join(project.folder,...parts));
    return contained(project.folder,file) && (await stat(file)).isFile() ? {project,file} : null;
  } catch(error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function assertProjectOutput(project,path) {
  const file = resolve(REPO_ROOT,String(path ?? ''));
  if (!project || !contained(project.folder,file)) throw new Error('Choose an output path inside the active S0 project folder.');
  let candidate = file;
  for (;;) {
    try {
      const actual = await realpath(candidate);
      if (actual !== project.folder && !contained(project.folder,actual)) throw new Error('The destination is outside the project folder.');
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      candidate = dirname(candidate);
    }
  }
}

export async function listProjectAssets() {
  const project = await activeProject();
  const result = {glbs:[],anims:[],viewSets:[]};
  if (!project) return result;
  const views = ['front','left','back','right'];
  async function walk(dir,depth) {
    if (depth > 5) return;
    const items = await readdir(dir,{withFileTypes:true});
    const names = new Set(items.filter(item=>item.isFile()).map(item=>item.name));
    if (names.has('front.png') && names.has('back.png')) {
      result.viewSets.push({name:projectId(project,dir),views:views.filter(view=>names.has(view+'.png'))
        .map(view=>({view,url:projectUrl(projectId(project,join(dir,view+'.png')))}))});
    }
    for (const item of items) {
      if (item.name.startsWith('.') || item.name === 'refine') continue;
      const path = join(dir,item.name);
      if (item.isDirectory() && (depth > 0 || ['imports','runs','manual','views','output','animations'].includes(item.name))) {
        await walk(path,depth+1);
      }
      else if (item.isFile() && /\.glb$/i.test(item.name) && !/-pending\.glb$/i.test(item.name)) {
        const name = projectId(project,path);
        const info = await stat(path);
        const target = /(?:_motion\.glb$|\/animations\/)/i.test(name) ? result.anims : result.glbs;
        target.push({name,url:projectUrl(name)+'?v='+Math.floor(info.mtimeMs),bytes:info.size});
      }
    }
  }
  await walk(project.folder,0);
  return result;
}
