import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {access, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dequantize} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import {REPO_ROOT} from '../lib/config.mjs';
import {activeProject, contained, projectFile, projectId, projectUrl} from './projects.mjs';
import {bakeFaceForge} from './faceforge.mjs';
import {readGlb, writeGlb} from './export-glb.mjs';
import {checkpoint, pythonFile, receipt, setupStatus, skinSetupHome, startSetup, vae} from './skintokens-setup.mjs';

const execute = promisify(execFile);
export const skinJobs = new Set();

async function installation() {
  const homes = [
    process.env.N30_SKINTOKENS_HOME,
    skinSetupHome,
    resolve(REPO_ROOT,'../data/skintokens/SkinTokens'),
    resolve(REPO_ROOT,'../data/carnage-rig-test/SkinTokens')
  ].filter(Boolean);
  for (const home of homes) {
    try {
      if (home === skinSetupHome) await access(join(home,receipt));
      const required = await Promise.all(['demo.py', pythonFile, checkpoint, vae, 'models/Qwen3-0.6B/config.json']
        .map(file => stat(join(home,file))));
      if (!required.every(file => file.isFile() && file.size > 0) ||
          required[2].size !== 1131603979 || required[3].size !== 487311745) continue;
      const modules = await Promise.all(['torch','bpy','scipy','transformers']
        .map(name => stat(join(home,'.venv','Lib','site-packages',name))));
      if (modules.every(directory => directory.isDirectory())) return home;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return null;
}

export async function skinStatus() {
  return {ready: Boolean(await installation()), running: Boolean(skinJobs.size), ...setupStatus()};
}

export async function installSkinTokens() {
  if (!await installation()) startSetup();
  return skinStatus();
}

async function prepare(model, gltf, scratch) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.decoder': MeshoptDecoder});
  const doc = await io.readBinary(model);
  await doc.transform(dequantize());
  const root = doc.getRoot();
  const tasks = [];
  const seen = new Set();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin) continue;
    const meshIndex = root.listMeshes().indexOf(mesh);
    if (seen.has(meshIndex)) throw new Error('Shared skinned meshes are unsupported.');
    seen.add(meshIndex);
    const joints = skin.listJoints().map(joint => joint.getName());
    if (joints.some(name => !name) || new Set(joints).size !== joints.length) {
      throw new Error('SkinTokens requires uniquely named joints.');
    }
    const matrix = node.getWorldMatrix();
    for (const [primitiveIndex,primitive] of mesh.listPrimitives().entries()) {
      const positions = primitive.getAttribute('POSITION')?.getArray();
      const raw = gltf.meshes[meshIndex]?.primitives[primitiveIndex];
      if (!positions || positions.length !== gltf.accessors[raw?.attributes.POSITION]?.count * 3) {
        throw new Error('Could not match the skinned mesh primitives.');
      }
      const count = positions.length / 3;
      const points = new Float32Array(positions.length);
      for (let i = 0; i < positions.length; i += 3) {
        const [x,y,z] = [positions[i],positions[i+1],positions[i+2]];
        points[i] = matrix[0]*x + matrix[4]*y + matrix[8]*z + matrix[12];
        points[i+1] = -(matrix[2]*x + matrix[6]*y + matrix[10]*z + matrix[14]);
        points[i+2] = matrix[1]*x + matrix[5]*y + matrix[9]*z + matrix[13];
      }
      const id = tasks.length;
      await writeFile(join(scratch,id+'.positions'),Buffer.from(points.buffer));
      tasks.push({id,meshIndex,primitiveIndex,count,joints});
    }
  }
  if (!tasks.length || root.listSkins().length !== 1) {
    throw new Error('Choose a GLB with one existing character armature.');
  }
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) primitive.listTargets().forEach(target => target.dispose());
  }
  root.listAnimations().forEach(animation => animation.dispose());
  root.listTextures().forEach(texture => texture.dispose());
  for (const name of ['EXT_meshopt_compression','KHR_mesh_quantization','KHR_texture_basisu']) {
    root.listExtensionsUsed().find(extension => extension.extensionName === name)?.dispose();
  }
  await io.write(join(scratch,'input.glb'),doc);
  await writeFile(join(scratch,'primitives.json'),JSON.stringify(tasks));
  return tasks;
}

async function merge(model, gltf, tail, tasks, scratch) {
  const binLength = tail.length >= 8 && tail.readUInt32LE(4) === 0x004e4942 ? tail.readUInt32LE(0) : 0;
  if (!binLength || binLength % 4 || binLength > tail.length - 8 || gltf.buffers?.[0]?.uri) {
    throw new Error('The model needs an embedded binary buffer.');
  }
  const parts = [tail.subarray(8,8+binLength)];
  let offset = binLength;
  function append(bytes, componentType, count) {
    const bufferView = gltf.bufferViews.length;
    const accessor = gltf.accessors.length;
    gltf.bufferViews.push({buffer:0, byteOffset:offset, byteLength:bytes.length, target:34962});
    gltf.accessors.push({bufferView, componentType, count, type:'VEC4'});
    offset += bytes.length;
    parts.push(bytes);
    return accessor;
  }
  for (const {id,meshIndex,primitiveIndex,count} of tasks) {
    const [joints,weights] = await Promise.all(['joints','weights'].map(key => readFile(join(scratch,id+'.'+key))));
    if (joints.length !== count*8 || weights.length !== count*16) throw new Error('Invalid SkinTokens weight output.');
    const {attributes} = gltf.meshes[meshIndex].primitives[primitiveIndex];
    for (const key of Object.keys(attributes)) if (/^(JOINTS|WEIGHTS)_\d+$/.test(key)) delete attributes[key];
    attributes.JOINTS_0 = append(joints,5123,count);
    attributes.WEIGHTS_0 = append(weights,5126,count);
  }
  gltf.buffers[0].byteLength = offset;
  const header = Buffer.alloc(8);
  header.writeUInt32LE(offset,0);
  header.writeUInt32LE(0x004e4942,4);
  return writeGlb(model,gltf,[header,...parts,tail.subarray(8+binLength)]);
}

async function skinModel(id, assets, poses, report) {
  const project = await activeProject();
  const item = typeof id === 'string' && id.startsWith('projects/') && await projectFile(id);
  if (!project || item?.project.id !== project.id || !assets.glbs.some(model => model.name === id)) {
    throw new Error('Select a rigged GLB from the active S0 project.');
  }
  const home = await installation();
  if (!home) throw new Error('Set up the local SkinTokens environment first.');
  const folder = join(project.folder,'output');
  await mkdir(folder,{recursive:true});
  const output = await realpath(folder);
  if (!contained(project.folder,output)) throw new Error('The output folder is outside the project.');
  const input = poses ? await bakeFaceForge(project,item.file,poses,output,report) : item.file;
  if (poses) report('FaceForge complete. Recalculating skin weights with SkinTokens');
  const scratch = await mkdtemp(join(output,'.skintokens-'));
  try {
    const model = await readFile(input);
    const {gltf,tail} = readGlb(model);
    const tasks = await prepare(model,gltf,scratch);
    const runner = fileURLToPath(new URL('./skintokens.py',import.meta.url));
    try {
      await execute(join(home,pythonFile),[runner,scratch,checkpoint],{
        cwd:home, windowsHide:true, maxBuffer:2*1024**2,
        env:{...process.env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',TORCH_COMPILE_DISABLE:'1',PYTHONUNBUFFERED:'1'}
      });
    } catch (error) {
      const message = /SKINTOKENS_ERROR: ([^\r\n]+)/.exec(error.stderr ?? '')?.[1];
      throw new Error(message ?? 'SkinTokens did not finish. Check the local Python and CUDA setup.');
    }
    const file = join(output,basename(input,'.glb')+'-skintokens-'+randomUUID().slice(0,8)+'.glb');
    const pending = join(scratch,'result.glb');
    await writeFile(pending,await merge(model,gltf,tail,tasks,scratch));
    await rename(pending,file);
    const name = projectId(project,file);
    return {name,url:projectUrl(name),file,...(poses ? {faceForge:projectId(project,input)} : {})};
  } catch (error) {
    if (poses) throw new Error('FaceForge GLB saved as '+basename(input)+'. '+error.message);
    throw error;
  } finally {
    if (dirname(await realpath(scratch)) === output) await rm(scratch,{recursive:true,force:true});
  }
}

export function startSkinning(id, assets, poses, report) {
  if (skinJobs.size) throw new Error('SkinTokens is already recalculating weights.');
  const job = skinModel(id,assets,poses,report);
  skinJobs.add(job);
  job.then(() => skinJobs.delete(job), () => skinJobs.delete(job));
  return job;
}
