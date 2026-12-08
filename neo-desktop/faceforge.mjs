import {execFile} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {REPO_ROOT,loadConfig,resolveBlender} from '../lib/config.mjs';
import {contained} from './projects.mjs';

const execute = promisify(execFile);
const tools = resolve(REPO_ROOT,'../data/faceforge');
const checkout = join(tools,'captureforge');
const revision = '1f2183b47d2306c6ec370fb1ab925fd938055d0e';

async function faceForgeSource() {
  const git = (cwd,...args) => execute('git.exe',args,{cwd,windowsHide:true,timeout:120000,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});
  try {
    const {stdout} = await git(checkout,'rev-parse','HEAD');
    if (stdout.trim() !== revision || (await git(checkout,'status','--porcelain','--untracked-files=no')).stdout.trim()) {
      throw new Error('The local FaceForge checkout does not match the supported revision.');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await mkdir(tools,{recursive:true});
    const staging = await mkdtemp(join(tools,'.checkout-'));
    try {
      await git(staging,'init');
      await git(staging,'fetch','--depth=1','https://github.com/H0wZy/captureforge.git',revision);
      await git(staging,'checkout','--detach',revision);
      await rename(staging,checkout);
    } finally {
      if (dirname(staging) === tools) await rm(staging,{recursive:true,force:true});
    }
  }
  return checkout;
}

export async function bakeFaceForge(project, input, poses, output, report) {
  const blender = resolveBlender(loadConfig().config);
  if (!blender) throw new Error('Install Blender under Settings → Local Dependencies.');
  report('Preparing local FaceForge');
  const source = await faceForgeSource();
  const scratch = await mkdtemp(join(output,'.faceforge-'));
  try {
    const posed = join(scratch,'poses.blend');
    const pending = join(scratch,'faceforge.glb');
    await writeFile(posed,poses);
    report('Baking FaceForge poses in Blender');
    const script = fileURLToPath(new URL('./faceforge.py',import.meta.url));
    try {
      await execute(blender,['-b','--factory-startup','--disable-autoexec',posed,'--python-exit-code','1',
        '-P',script,'--',source,input,pending],{windowsHide:true,timeout:600000,maxBuffer:4*1024**2,
        env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
    } catch (error) {
      const detail = /FACEFORGE_ERROR: ([^\r\n]+)/.exec(error.stderr ?? '')?.[1];
      throw new Error(detail || 'Blender could not bake the FaceForge poses.');
    }
    const candidate = join(output,basename(scratch).slice(1)+'.glb');
    await rename(pending,candidate);
    return candidate;
  } finally {
    if (contained(project.folder,scratch) && dirname(await realpath(scratch)) === output) {
      await rm(scratch,{recursive:true,force:true});
    }
  }
}
