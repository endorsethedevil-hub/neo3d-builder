import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { strToU8, zip } from 'fflate';
import { activeProject, contained, projectFile, projectId, projectUrl, saveJson } from './projects.mjs';
import { exportGlb } from './export-glb.mjs';

const archive = promisify(zip);
const root = process.cwd();
const workspace = join(root, 'workspace');
const maxUpload = 20 * 1024 ** 2;
const maxPackage = 240 * 1024 ** 2;

function fail(message) { throw new Error(message); }

function outputName(name) {
  return basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 130) || 'model';
}

function send(res, value) {
  res.writeHead(200, { 'Content-Type':'application/json', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(value));
}

function attachment(res, type, filename, length) {
  res.writeHead(200, {
    'Content-Type': type, 'Content-Disposition': 'attachment; filename="'+outputName(filename)+'"',
    'Content-Length': length, 'Cache-Control':'no-store'
  });
}

export async function body(req, limit) {
  const chunks = [];
  let size = 0;
  if (Number(req.headers['content-length']) > limit) fail('The file exceeds the size limit.');
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail('The file exceeds the size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function extension(bytes) {
  if (bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return '.png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return '.jpg';
  if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') return '.webp';
  fail('Choose a PNG, JPEG, or WebP image.');
}

export async function activeReference() {
  const project = await activeProject();
  if (!project) return null;
  let ref;
  try { ref = JSON.parse(await readFile(join(project.folder,'.neo3d-reference.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(ref.filename ?? '')) return null;
  const path = projectId(project,join(project.folder,'reference',ref.filename));
  const found = await projectFile(path);
  return found ? { name:ref.name,path,url:projectUrl(path),file:found.file,project } : null;
}

async function saveReference(req, url) {
  const project = await activeProject();
  if (!project || url.searchParams.get('project') !== project.id) fail('Create or open a project folder in S0 first.');
  const image = await body(req,maxUpload);
  const ext = extension(image);
  const dir = join(project.folder,'reference');
  await mkdir(dir,{recursive:true});
  if (!contained(project.folder,await realpath(dir))) fail('The reference folder is outside the project.');
  const filename = randomUUID()+ext;
  const file = join(dir,filename);
  await writeFile(file,image,{flag:'wx'});
  const name = outputName(url.searchParams.get('name') ?? 'Reference'+ext);
  await saveJson(join(project.folder,'.neo3d-reference.json'),{name,filename});
  const path = projectId(project,file);
  return {name,path,url:projectUrl(path),file};
}

async function importInfo(project,record) {
  const {id,name,rigged} = record;
  if (!/^[a-f0-9-]{36}$/.test(id ?? '') || !/^[a-z0-9][a-z0-9._-]*\.glb$/i.test(name ?? '')) return null;
  const folder = join(project.folder,'imports',id);
  const path = projectId(project,join(folder,'source',name));
  const source = await projectFile(path);
  if (!source) return null;
  const output = join(folder,'output',name.replace(/\.glb$/i,'-game.glb'));
  const outputPath = projectId(project,output);
  const ready = await projectFile(outputPath);
  return {name,path,url:projectUrl(path),file:source.file,rigged,
    output,completed:ready ? outputPath : null};
}

export async function activeImport(project) {
  const selected = project ?? await activeProject();
  if (!selected) return null;
  const marker = join(selected.folder,'.neo3d-import.json');
  try {
    const ref = await stat(join(selected.folder,'.neo3d-reference.json')).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (ref && ref.mtimeMs > (await stat(marker)).mtimeMs) return null;
    return await importInfo(selected,JSON.parse(await readFile(marker,'utf8')));
  } catch(error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function importGlb(req,url) {
  const project = await activeProject();
  if (!project || url.searchParams.get('project') !== project.id) fail('Create or open a project folder in S0 first.');
  const bytes = await body(req,maxPackage);
  if (bytes.length < 20 || bytes.toString('ascii',0,4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length || bytes.readUInt32LE(16) !== 0x4e4f534a ||
    20+bytes.readUInt32LE(12) > bytes.length) fail('Choose a valid glTF 2.0 binary (.glb).');
  let document;
  try { document = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12))); }
  catch { fail('The GLB contains invalid scene data.'); }
  if (!document.meshes?.length) fail('The GLB does not contain a mesh.');
  const label = basename(url.searchParams.get('name') ?? 'character.glb');
  const stem = outputName(label.slice(0,-extname(label).length)).replace(/^[^a-z0-9]+/i,'') || 'character';
  const record = {id:randomUUID(),name:stem+'.glb',rigged:Boolean(document.skins?.some(skin=>skin.joints?.length))};
  const imports = join(project.folder,'imports');
  await mkdir(imports,{recursive:true});
  if (!contained(project.folder,await realpath(imports))) fail('The import folder is outside the project.');
  const destination = join(imports,record.id,'source');
  await mkdir(destination,{recursive:true});
  await writeFile(join(destination,record.name),bytes,{flag:'wx'});
  await saveJson(join(project.folder,'.neo3d-import.json'),record);
  return importInfo(project,record);
}

async function packageModel(source, model, name, project) {
  const files = { ['Model/'+outputName(name)]: model };
  let total = model.length;
  async function addFrom(dir, destination, filter) {
    let candidate;
    try { candidate = await realpath(dir); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (!contained(project ? project.folder : await realpath(root),candidate)) return;
    for (const entry of await readdir(candidate,{withFileTypes:true})) {
      if (!entry.isFile() || !filter(entry.name)) continue;
      const path = join(candidate,entry.name);
      if (path === source) continue;
      total += (await stat(path)).size;
      if (total > maxPackage) fail('This ZIP package would exceed 240 MB. Export the model as GLB.');
      files[destination+'/'+outputName(entry.name)] = await readFile(path);
    }
  }
  if (source) {
    const dir = dirname(source);
    if (project) {
      await addFrom(dir,'Project',file => /\.(glb|blend|png|jpe?g|webp)$/i.test(file) && !/-pending\.glb$/i.test(file));
      await addFrom(join(dirname(dir),'views'),'References',file => /^(front|back|left|right)\.(png|jpg|webp)$/i.test(file));
      const refName = basename(dirname(dir));
      await addFrom(join(project.folder,'reference'),'Original',file => basename(file,extname(file)) === refName);
      if (basename(dirname(dirname(dir))) === 'imports') {
        await addFrom(join(dirname(dir),'source'),'Original',file => /\.glb$/i.test(file));
        if (basename(dir) === 'source') {
          await addFrom(join(dirname(dir),'output'),'Project',file => /-game\.glb$/i.test(file));
        }
      }
    } else if (basename(dir) === 'output' && contained(workspace,dir)) {
      await addFrom(dir,'Project',file => /\.(glb|blend|png|jpe?g|webp)$/i.test(file));
      const project = basename(dirname(dir)).replace(/-multiview$/,'');
      await addFrom(join(workspace,'concepts',project),'References',
        file => /^(front|back|left|right)\.(png|jpg|webp)$/i.test(file));
    } else {
      await addFrom(dir,'References',file => /^(front|back|left|right)\.(png|jpg|webp)$/i.test(file));
    }
  }
  files['README.txt'] = strToU8('N30BUILD3R Export\nThe selected GLB is in the Model folder.\n');
  return archive(files,{level:3});
}

export async function transfer(req,res,url,assets) {
  if (url.pathname === '/api/neo-import-glb') {
    return send(res,req.method === 'POST' ? await importGlb(req,url) : await activeImport());
  }
  if (url.pathname === '/api/neo-reference') {
    if (req.method === 'POST') return send(res,await saveReference(req,url));
    const ref = await activeReference();
    return send(res,ref ? {name:ref.name,path:ref.path,url:ref.url,file:ref.file} : null);
  }

  const format = url.searchParams.get('format');
  if (!['glb', 'glb-current', 'zip'].includes(format)) fail('Unsupported export format.');
  let source;
  let name;
  let model;
  let project;
  const clip = format === 'glb-current' && req.method === 'POST'
    ? JSON.parse((await body(req, 64 * 1024 ** 2)).toString('utf8')) : null;
  if (format === 'glb-current' && !Array.isArray(clip?.tracks)) fail('Select an animation clip first.');
  if (req.method === 'POST' && !clip) {
    name = outputName(url.searchParams.get('name') ?? 'model.glb');
    model = await body(req,maxPackage);
    if (extname(name).toLowerCase() !== '.glb' || model.toString('ascii',0,4) !== 'glTF') fail('Open a GLB model first.');
  } else {
    const id = url.searchParams.get('model');
    if (!assets.glbs.some(item => item.name === id)) fail('The displayed model was not found in the project.');
    if (id.startsWith('projects/')) {
      const found = await projectFile(id);
      if (!found) fail('The model is outside the project folder.');
      ({file:source,project} = found);
    } else {
      source = await realpath(resolve(root,id));
      if (!contained(await realpath(root),source)) fail('The model is outside the project folder.');
    }
    name = basename(source);
    if (format === 'zip' && (await stat(source)).size > maxPackage) fail('This model is too large to export as ZIP.');
    model = await readFile(source);
  }
  if (format !== 'zip') {
    const bytes = exportGlb(model, clip);
    if (clip) name = basename(name,extname(name)) + '-animated.glb';
    attachment(res,'model/gltf-binary',name,bytes.length);
    return res.end(bytes);
  }
  const bytes = await packageModel(source,model,name,project);
  attachment(res,'application/zip',name.replace(/\.glb$/i,'')+'.zip',bytes.length);
  res.end(bytes);
}
