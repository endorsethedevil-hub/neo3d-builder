import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { strToU8, zip } from 'fflate';

const archive = promisify(zip);
const root = process.cwd();
const workspace = join(root, 'workspace');
const stateFile = resolve(root, '../data/reference.json');
const maxUpload = 20 * 1024 ** 2;
const maxPackage = 240 * 1024 ** 2;

function contained(folder, file) {
  const part = relative(folder, file);
  return part && !isAbsolute(part) && !part.startsWith('..');
}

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
  let ref;
  try { ref = JSON.parse(await readFile(stateFile, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!/^workspace\/references\/[a-f0-9-]+\.(png|jpg|webp)$/.test(ref.path ?? '')) return null;
  let file;
  try { file = await realpath(resolve(root,ref.path)); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!contained(await realpath(workspace),file)) return null;
  return { ...ref, file };
}

async function saveReference(req, url) {
  const image = await body(req,maxUpload);
  const ext = extension(image);
  const dir = join(workspace,'references');
  await mkdir(dir,{recursive:true});
  const filename = randomUUID()+ext;
  await writeFile(join(dir,filename),image,{flag:'wx'});
  const ref = { name: outputName(url.searchParams.get('name') ?? 'Referenz'+ext),
    path:'workspace/references/'+filename };
  const temp = stateFile+'.'+randomUUID();
  await mkdir(dirname(stateFile),{recursive:true});
  await writeFile(temp,JSON.stringify(ref),{flag:'wx'});
  await rename(temp,stateFile);
  return ref;
}

async function packageModel(source, model, name) {
  const files = { ['Modell/'+outputName(name)]: model };
  let total = model.length;
  async function addFrom(dir, destination, filter) {
    let candidate;
    try { candidate = await realpath(dir); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (!contained(await realpath(root),candidate)) return;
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
    if (basename(dir) === 'output' && contained(workspace,dir)) {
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
    return send(res,ref ? { name:ref.name,path:ref.path } : null);
  }

  const format = url.searchParams.get('format');
  if (format !== 'glb' && format !== 'zip') fail('Unbekanntes Exportformat.');
  let source;
  let name;
  let model;
  if (req.method === 'POST') {
    name = outputName(url.searchParams.get('name') ?? 'model.glb');
    model = await body(req,maxPackage);
    if (extname(name).toLowerCase() !== '.glb' || model.toString('ascii',0,4) !== 'glTF') fail('Bitte öffne ein GLB-Modell.');
  } else {
    const id = url.searchParams.get('model');
    if (!assets.glbs.some(item => item.name === id)) fail('Das angezeigte Modell wurde im Projekt nicht gefunden.');
    source = await realpath(resolve(root,id));
    if (!contained(await realpath(root),source)) fail('Das Modell liegt außerhalb des Projekts.');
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
  const bytes = await packageModel(source,model,name);
  attachment(res,'application/zip',name.replace(/\.glb$/i,'')+'.zip',bytes.length);
  res.end(bytes);
}
