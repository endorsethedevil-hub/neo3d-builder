import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {downloadPinnedFile,findUv} from './skintokens-setup.mjs';
import paths from './local-runtime.cjs';

const {runtime,blender,git,python,bundledPythonReady,activate} = paths;
const run = promisify(execFile);
const tools = [
  {name:'Portable Git',binary:git,folder:resolve(dirname(git),'..'),
    path:'MinGit-2.56.1.2-64-bit.zip',size:52686313,hash:'e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28',
    url:'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip'},
  {name:'Portable Blender',binary:blender,folder:dirname(blender),archiveFolder:'blender-5.2.5-windows-x64',
    path:'blender-5.2.5-windows-x64.zip',size:405726688,hash:'1fad54a676c3bb08fdcb5a2ae1eaaf02f8c492af02bd5ca292bcdbb28b6bb29a',
    url:'https://download.blender.org/release/Blender5.2/blender-5.2.5-windows-x64.zip'}
];
let status = {running:false,message:''};
let job;
const pythonReceipt = join(runtime,'pipeline-python','neo-ready');
const pythonReady = () => bundledPythonReady || (existsSync(python) && existsSync(pythonReceipt));

export const localDependencyStatus = () => ({...status, tools:[
  ...tools.map(({name,binary})=>({name,ready:existsSync(binary)})),
  {name:'Python 3.11 and pipeline packages',ready:pythonReady()},
  {name:'Node.js and npm',ready:existsSync(join(runtime,'node.exe')) &&
    existsSync(join(runtime,'npm','bin','npm-cli.js'))}
]});

async function command(binary,args,options) {
  try {
    await run(binary,args,{windowsHide:true,timeout:600000,...options});
  } catch(error) {
    throw new Error((error.stderr || error.message).trim().slice(-600));
  }
}

async function installArchive(spec) {
  if (existsSync(spec.binary)) return;
  const archive = join(runtime,'downloads',spec.path);
  let bytes = 0;
  status.message = 'Downloading '+spec.name;
  await downloadPinnedFile(spec,archive,count=>{
    bytes += count;
    status.percent = Math.min(100,Math.round(bytes/spec.size*100));
  });
  status.message = 'Extracting '+spec.name;
  delete status.percent;
  const staging = await mkdtemp(join(runtime,'.extract-'));
  try {
    const tar = join(process.env.SystemRoot,'System32','tar.exe');
    await command(tar,['-xf',archive,'-C',staging]);
    const extracted = spec.archiveFolder ? join(staging,spec.archiveFolder) : staging;
    const relativeBinary = spec === tools[0] ? join('cmd',basename(spec.binary)) : basename(spec.binary);
    await command(join(extracted,relativeBinary),['--version']);
    await rename(extracted,spec.folder);
  } finally {
    if (dirname(staging) === runtime) await rm(staging,{recursive:true,force:true});
  }
  await rm(archive,{force:true});
}

async function install(target) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Local setup requires Windows x64.');
  await mkdir(runtime,{recursive:true});
  for (const spec of tools) {
    if (!target || (target === 'blender' && spec.binary === blender)) await installArchive(spec);
  }
  if ((!target || target === 'python3') && !pythonReady()) {
    status.message = 'Installing Python 3.11 and pipeline packages';
    const uv = await findUv(runtime,{managed:true});
    const env = {...process.env,UV_CACHE_DIR:join(runtime,'package-cache'),
      UV_PYTHON_INSTALL_DIR:join(runtime,'python'),UV_NO_PROGRESS:'1'};
    if (!existsSync(python)) {
      await command(uv,['venv','--managed-python','--python','3.11',resolve(dirname(python),'..')],{env});
    }
    await command(uv,['pip','install','--python',python,'pillow==12.2.0','numpy==2.4.4'],{env});
    await command(python,['-c','import PIL, numpy']);
    await writeFile(pythonReceipt,'ready\n');
  }
  activate();
}

export function installLocalDependencies(target) {
  if (job) return;
  status = {running:true,message:'Preparing local dependencies'};
  job = install(target).then(
    ()=>{ status = {running:false,message:target ? 'The selected local tool is ready.' : 'Local dependencies are ready.'}; },
    error=>{ status = {running:false,error:true,message:error.message}; }
  ).finally(()=>{job=undefined;});
}

export const localDependencyJob = () => job;
