import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {appendFile, mkdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {unzipSync} from 'fflate';
import runtimePaths from './local-runtime.cjs';
import {REPO_ROOT} from '../lib/config.mjs';

const run = promisify(execFile);
const root = resolve(REPO_ROOT,'../data/skintokens');
export const skinSetupHome = join(root,'managed','SkinTokens');
export const pythonFile = '.venv/Scripts/python.exe';
export const checkpoint = 'experiments/articulation_xl_quantization_256_token_4/grpo_1400.ckpt';
export const vae = 'experiments/skin_vae_2_10_32768/last.ckpt';
export const receipt = '.neo-skintokens-ready.json';
const revision = '273b691d35989d71cd17ff2895fdc735097b92d1';
const upstream = 'https://github.com/VAST-AI-Research/SkinTokens.git';
const models = 'https://huggingface.co/VAST-AI/SkinTokens/resolve/79736cad0fd84de384d5eede659b4ebd24effe33';
const uvVersion = '0.12.5';
const uvHash = '4c4d49d8738847d9b71ba319e49a5688c93eac0fe6204b1df24e98528dddf39a';
const chunkSize = 16*1024**2;
const log = join(root,'install.log');
const files = [
  {path:vae,url:models+'/'+vae,size:487311745,hash:'4843f49e58afff88345806b94ca82e6cc9d8def6e7432e2853c677b154de0ed4'},
  {path:checkpoint,url:models+'/'+checkpoint,size:1131603979,hash:'f4e4706a11cfb520cdde65156a0358545e4fbf8f36237aca01ea5e79d5cb5692'},
  {path:'models/Qwen3-0.6B/config.json',url:'https://huggingface.co/Qwen/Qwen3-0.6B/resolve/c1899de289a04d12100db370d81485cdf75e47ca/config.json',
    size:726,hash:'660db3b73d788119c04535e48cf9be5f55bc3100841a718637ae695b442f27dd'}
];
let status = {installing:false, message:''};
let setupJob;
export const setupJobs = new Set();
export const setupStatus = () => status;

async function sizeOf(file) {
  try { return (await stat(file)).size; }
  catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
}

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function report(message, percent) {
  status = {installing:true, message, percent};
}

async function command(binary, args, options) {
  try {
    const result = await run(binary,args,{windowsHide:true,maxBuffer:4*1024**2,...options});
    await appendFile(log,result.stdout + result.stderr);
    return result.stdout.trim();
  } catch (error) {
    await appendFile(log,(error.stdout ?? '')+(error.stderr ?? '')+'\n'+error.message+'\n');
    throw new Error(status.message+' failed. See SkinTokens install.log for details.');
  }
}

export async function findUv(binRoot = root,{managed = false} = {}) {
  const shared = join(runtimePaths.runtime,'uv.exe');
  if (await sizeOf(shared)) return shared;
  if (!managed) try {
    await run('uv.exe',['--version'],{windowsHide:true,timeout:5000});
    return 'uv.exe';
  } catch { }
  const local = join(binRoot,'uv.exe');
  if (await sizeOf(local)) return local;
  const archive = 'uv-x86_64-pc-windows-msvc.zip';
  const url = 'https://github.com/astral-sh/uv/releases/download/'+uvVersion+'/'+archive;
  const response = await fetch(url,{signal:AbortSignal.timeout(180000)});
  if (!response.ok) throw new Error('Could not download the Windows uv installer.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== uvHash) throw new Error('The uv download failed checksum verification.');
  const content = unzipSync(bytes,{filter:entry => /(^|\/)uv\.exe$/i.test(entry.name)});
  const exe = Object.values(content)[0];
  if (!exe) throw new Error('The uv archive did not include uv.exe.');
  await writeFile(local+'.pending',exe);
  await rename(local+'.pending',local);
  return local;
}

async function fetchPart(spec, part, start, end) {
  const expected = end-start+1;
  if (await sizeOf(part) === expected) return;
  for (let attempt=0; attempt<3; attempt++) {
    try {
      const ranged = spec.size > chunkSize;
      const url = new URL(spec.url);
      if (ranged) url.searchParams.set('slice',String(start));
      const response = await fetch(url,{headers:ranged ? {Range:`bytes=${start}-${end}`} : {},
        signal:AbortSignal.timeout(180000)});
      if (response.status !== (ranged ? 206 : 200) ||
          (ranged && response.headers.get('content-range') !== `bytes ${start}-${end}/${spec.size}`)) {
        await response.body?.cancel();
        throw new Error('Unexpected HTTP response '+response.status+'.');
      }
      await pipeline(Readable.fromWeb(response.body),createWriteStream(part+'.pending'));
      if (await sizeOf(part+'.pending') !== expected) throw new Error('Incomplete file.');
      await rename(part+'.pending',part);
      return;
    } catch (error) {
      await rm(part+'.pending',{force:true});
      if (attempt === 2) throw new Error('Could not download '+spec.path+': '+error.message);
    }
  }
}

export async function downloadPinnedFile(spec, target, notify = () => {}) {
  if (await sizeOf(target) === spec.size && await checksum(target) === spec.hash) {
    notify(spec.size);
    return;
  }
  await mkdir(dirname(target),{recursive:true});
  const chunks = Array.from({length:Math.ceil(spec.size/chunkSize)},(_,i) => ({
    start:i*chunkSize, end:Math.min((i+1)*chunkSize,spec.size)-1, part:target+'.part-'+i
  }));
  let next = 0;
  let failed;
  async function worker() {
    while (!failed && next < chunks.length) {
      const {part,start,end} = chunks[next++];
      try {
        await fetchPart(spec,part,start,end);
        notify(end-start+1);
      } catch (error) { failed = error; }
    }
  }
  await Promise.all(Array.from({length:Math.min(6,chunks.length)},worker));
  if (failed) throw failed;
  await pipeline(Readable.from((async function* () {
    for (const {part} of chunks) yield* createReadStream(part);
  })()),createWriteStream(target+'.pending'));
  if (await checksum(target+'.pending') !== spec.hash) {
    await rm(target+'.pending',{force:true});
    await Promise.all(chunks.map(({part})=>rm(part,{force:true})));
    throw new Error('Checksum verification failed for '+spec.path+'. Retry the download.');
  }
  await rename(target+'.pending',target);
  await Promise.all(chunks.map(({part})=>rm(part,{force:true})));
}

async function setup() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Automatic setup requires Windows x64.');
  await mkdir(skinSetupHome,{recursive:true});
  await appendFile(log,'\nSkinTokens install '+new Date().toISOString()+'\n');
  report('Checking NVIDIA CUDA support');
  try { await run('nvidia-smi.exe',['--query-gpu=name','--format=csv,noheader'],{windowsHide:true,timeout:10000}); }
  catch { throw new Error('SkinTokens requires an NVIDIA GPU and a working NVIDIA driver.'); }

  const env = {...process.env,
    UV_CACHE_DIR:join(root,'package-cache'),
    UV_PYTHON_INSTALL_DIR:join(root,'python'),
    UV_NO_PROGRESS:'1', UV_HTTP_TIMEOUT:'180', GIT_TERMINAL_PROMPT:'0'};
  const options = {cwd:skinSetupHome,env};
  report('Downloading SkinTokens source');
  const git = (...args) => command('git.exe',args,options);
  if (!await sizeOf(join(skinSetupHome,'.git','HEAD'))) await git('init');
  if (!await sizeOf(join(skinSetupHome,'demo.py'))) {
    await git('fetch','--depth=1',upstream,revision);
    await git('checkout','--detach',revision);
  }
  if (await git('rev-parse','HEAD') !== revision) throw new Error('The managed SkinTokens source has a different revision.');

  report('Preparing Python and uv');
  const uv = await findUv();
  const python = join(skinSetupHome,pythonFile);
  if (!await sizeOf(python)) await command(uv,['venv','--managed-python','--python','3.11',join(skinSetupHome,'.venv')],options);
  const pip = (...args) => command(uv,['pip','install','--python',python,...args],options);
  report('Installing PyTorch and CUDA libraries');
  await pip('torch==2.7.0+cu128','torchvision==0.22.0+cu128','--index-url','https://download.pytorch.org/whl/cu128');
  report('Installing Blender and SkinTokens dependencies');
  await pip('-r','requirements.txt','transformers>=4.57,<5','scipy>=1.13,<1.17','bpy==5.0.1');

  let received = 0;
  const total = files.reduce((sum,file)=>sum+file.size,0);
  report('Downloading model weights',0);
  for (const spec of files) await downloadPinnedFile(spec,join(skinSetupHome,spec.path),bytes => {
    received += bytes;
    report('Downloading model weights',Math.floor(100*received/total));
  });
  report('Verifying SkinTokens and CUDA');
  await command(python,['-c','import torch, bpy, scipy; torch.ones(1, device="cuda").item()'],options);
  await writeFile(join(skinSetupHome,receipt),JSON.stringify({revision}));
}

export function startSetup() {
  if (setupJob) return;
  report('Starting SkinTokens setup');
  setupJob = setup().then(
    () => { status = {installing:false,message:'SkinTokens is installed and ready.'}; },
    error => { status = {installing:false,message:error.message,error:true}; }
  ).finally(() => { setupJobs.delete(setupJob); setupJob = undefined; });
  setupJobs.add(setupJob);
}
