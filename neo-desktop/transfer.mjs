import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { strToU8, zip } from 'fflate';
import { activeProject, contained, projectFile, projectId, projectUrl, saveJson } from './projects.mjs';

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

async function body(req, limit) {
  const chunks = [];
  let size = 0;
  if (Number(req.headers['content-length']) > limit) fail('Die Datei überschreitet das Größenlimit.');
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail('Die Datei überschreitet das Größenlimit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function extension(bytes) {
  if (bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return '.png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return '.jpg';
  if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') return '.webp';
  fail('Bitte wähle ein PNG-, JPEG- oder WebP-Bild.');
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
  if (!project || url.searchParams.get('project') !== project.name) fail('Lege in S0 zuerst einen Projektordner an oder öffne ihn.');
  const image = await body(req,maxUpload);
  const ext = extension(image);
  const dir = join(project.folder,'reference');
  await mkdir(dir,{recursive:true});
  if (!contained(project.folder,await realpath(dir))) fail('Der Referenzordner liegt außerhalb des Projekts.');
  const filename = randomUUID()+ext;
  const file = join(dir,filename);
  await writeFile(file,image,{flag:'wx'});
  const name = outputName(url.searchParams.get('name') ?? 'Referenz'+ext);
  await saveJson(join(project.folder,'.neo3d-reference.json'),{name,filename});
  const path = projectId(project,file);
  return {name,path,url:projectUrl(path),file};
}

async function packageModel(source, model, name, project) {
  const files = { ['Modell/'+outputName(name)]: model };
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
      if (total > maxPackage) fail('Dieses ZIP-Paket wäre größer als 240 MB. Exportiere das Modell als GLB.');
      files[destination+'/'+outputName(entry.name)] = await readFile(path);
    }
  }
  if (source) {
    const dir = dirname(source);
    if (project) {
      await addFrom(dir,'Projekt',file => /\.(glb|blend|png|jpe?g|webp)$/i.test(file) && !/-pending\.glb$/i.test(file));
      await addFrom(join(dirname(dir),'views'),'Referenzen',file => /^(front|back|left|right)\.(png|jpg|webp)$/i.test(file));
      const refName = basename(dirname(dir));
      await addFrom(join(project.folder,'reference'),'Original',file => basename(file,extname(file)) === refName);
    } else if (basename(dir) === 'output' && contained(workspace,dir)) {
      await addFrom(dir,'Projekt',file => /\.(glb|blend|png|jpe?g|webp)$/i.test(file));
      const project = basename(dirname(dir)).replace(/-multiview$/,'');
      await addFrom(join(workspace,'concepts',project),'Referenzen',
        file => /^(front|back|left|right)\.(png|jpg|webp)$/i.test(file));
    } else {
      await addFrom(dir,'Referenzen',file => /^(front|back|left|right)\.(png|jpg|webp)$/i.test(file));
    }
  }
  files['README.txt'] = strToU8('Neo3D Builder Export\nDas ausgewählte GLB liegt im Ordner Modell.\n');
  return archive(files,{level:3});
}

export async function transfer(req,res,url,assets) {
  if (url.pathname === '/api/neo-reference') {
    if (req.method === 'POST') return send(res,await saveReference(req,url));
    const ref = await activeReference();
    return send(res,ref ? {name:ref.name,path:ref.path,url:ref.url,file:ref.file} : null);
  }

  const format = url.searchParams.get('format');
  if (format !== 'glb' && format !== 'zip') fail('Unbekanntes Exportformat.');
  let source;
  let name;
  let model;
  let project;
  if (req.method === 'POST') {
    name = outputName(url.searchParams.get('name') ?? 'model.glb');
    model = await body(req,maxPackage);
    if (extname(name).toLowerCase() !== '.glb' || model.toString('ascii',0,4) !== 'glTF') fail('Bitte öffne ein GLB-Modell.');
  } else {
    const id = url.searchParams.get('model');
    if (!assets.glbs.some(item => item.name === id)) fail('Das angezeigte Modell wurde im Projekt nicht gefunden.');
    if (id.startsWith('projects/')) {
      const found = await projectFile(id);
      if (!found) fail('Das Modell liegt außerhalb des Projekts.');
      ({file:source,project} = found);
    } else {
      source = await realpath(resolve(root,id));
      if (!contained(await realpath(root),source)) fail('Das Modell liegt außerhalb des Projekts.');
    }
    name = basename(source);
    const length = (await stat(source)).size;
    if (format === 'glb') {
      attachment(res,'model/gltf-binary',name,length);
      createReadStream(source).on('error', () => res.destroy()).pipe(res);
      return;
    }
    if (length > maxPackage) fail('Dieses Modell ist zu groß für den ZIP-Export.');
    model = await readFile(source);
  }
  if (format === 'glb') {
    attachment(res,'model/gltf-binary',name,model.length);
    return res.end(model);
  }
  const bytes = await packageModel(source,model,name,project);
  attachment(res,'application/zip',name.replace(/\.glb$/i,'')+'.zip',bytes.length);
  res.end(bytes);
}
