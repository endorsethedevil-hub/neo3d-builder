import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {REPO_ROOT} from '../lib/config.mjs';
import {buildCharpipeArgs, createStudioServer, readBody, scanAssets, sendJson, serveStaticFile} from '../ui/studio-server.mjs';
import localRuntime from './local-runtime.cjs';
import { askChat, chatJobs, chatProviders } from './chat.mjs';
import { body, transfer, activeReference, activeImport } from './transfer.mjs';
import { importFbx, sharedAnimation, animationJobs } from './animation.mjs';
import { skinStatus, installSkinTokens, startSkinning, skinJobs } from './skintokens.mjs';
import { installLocalDependencies, localDependencyStatus, localDependencyJob } from './local-dependencies.mjs';
import { setupJobs } from './skintokens-setup.mjs';
import { anyMoveJobs, anyMoveStatus, startAnyMove } from './anymove.mjs';
import { repairMotion } from './motion-repair.mjs';
import { activeProject, assertProjectOutput, listProjectAssets, projectFile, projectId, projectList, registerProjectFolder, selectProject } from './projects.mjs';
import { processPaths } from './process.mjs';

localRuntime.activate();
const tripoRunner = 'codex';
process.env.CHARPIPE_MCP_RUNNER = tripoRunner;
const token = process.env.N30_SESSION_TOKEN;
delete process.env.N30_SESSION_TOKEN;
if (!token) throw new Error('Desktop server requires a session token.');

const workflowFile = fileURLToPath(new URL('./process.mjs',import.meta.url));
const rendererPage = fileURLToPath(new URL('./renderer/index.html',import.meta.url));
const rendererAssets = new Map([
  'entry.mjs','studio.mjs','workbench.js','action-graph.js','viewport-display.mjs','workbench.css',
].map(name=>['/neo/renderer/'+name,fileURLToPath(new URL('./renderer/'+name,import.meta.url))]));
const viewerFile = resolve(REPO_ROOT,'../data/viewer.json');
let closing = false;
let processJob;

let folderRequest;
process.on('message',message => {
  if (message?.type !== 'project-folder-result' || message.id !== folderRequest?.id) return;
  const {resolve,reject} = folderRequest;
  folderRequest = undefined;
  if (message.error) reject(new Error(message.error));
  else resolve(message.folder ?? null);
});
function pickProjectFolder(defaultPath) {
  if (!process.connected) throw new Error('The folder picker is only available in the desktop app.');
  if (folderRequest) throw new Error('The project folder picker is already open.');
  return new Promise((resolve,reject) => {
    const id = randomUUID();
    folderRequest = {id,resolve,reject};
    process.send({type:'pick-project-folder',id,defaultPath},error => {
      if (error && folderRequest?.id === id) { folderRequest = undefined; reject(error); }
    });
  });
}

async function allAssets() {
  const base = scanAssets();
  const project = await listProjectAssets();
  return {...base,glbs:[...project.glbs,...base.glbs],anims:[...project.anims,...base.anims],viewSets:[...project.viewSets,...base.viewSets]};
}
async function desktopRoute(req,res,url,{jobs,startJob}) {
  const {pathname} = url;
  if (req.method === 'GET') {
    if (pathname === '/neo/renderer/') return serveStaticFile(res,rendererPage);
    const asset = rendererAssets.get(pathname);
    if (asset) return serveStaticFile(res,asset);
    if (pathname === '/api/neo-viewer') {
      let preferences;
      try { preferences = JSON.parse(await readFile(viewerFile,'utf8')); }
      catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      return sendJson(res,200,{startupModel:preferences?.startupModel});
    }
  }
  if (req.method === 'GET' && pathname.startsWith('/files/projects/')) {
    const id = decodeURIComponent(pathname.slice('/files/'.length));
    const item = /\.(glb|png|jpe?g|webp)$/i.test(id) ? await projectFile(id) : null;
    if (!item) { res.writeHead(404); return res.end('Not found'); }
    return serveStaticFile(res,item.file);
  }
  if ((req.method === 'GET' || req.method === 'POST') && pathname === '/api/neo-project') {
    try {
      let project;
      if (req.method === 'POST') {
        if (closing || skinJobs.size || anyMoveJobs.size || [...jobs.values()].some(job => job.status === 'running')) return sendJson(res,409,{error:'Wait for the current job to finish.'});
        const selection = JSON.parse(await readBody(req));
        if (selection.pick === true) {
          const current = await activeProject();
          const folder = await pickProjectFolder(current?.folder);
          if (!folder) return sendJson(res,200,{canceled:true});
          project = await registerProjectFolder(folder);
        } else project = await selectProject(selection.id ?? selection.name,selection.create === true);
      } else project = await activeProject();
      return sendJson(res,200,{project,projects:await projectList()});
    } catch(error) { return sendJson(res,400,{error:error.message}); }
  }

  if ((req.method === 'GET' || req.method === 'POST') &&
      (pathname === '/api/neo-reference' || pathname === '/api/neo-export' || pathname === '/api/neo-import-glb')) {
    try {
      return await transfer(req,res,url,pathname === '/api/neo-export' ? await allAssets() : null);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      return sendJson(res, 400, { error: error.message });
    }
  }

  if (pathname === '/api/neo-motion-repair' && req.method === 'POST') {
    if (closing) return sendJson(res,503,{error:'N30BUILD3R is shutting down.'});
    try { return sendJson(res,200,await repairMotion(req,await allAssets())); }
    catch(error) { return sendJson(res,400,{error:error.message}); }
  }

  if (pathname === '/api/neo-local-dependencies') {
    if (req.method === 'GET') return sendJson(res,200,localDependencyStatus());
    if (req.method === 'POST') {
      if (closing) return sendJson(res,503,{error:'N30BUILD3R is shutting down.'});
      const target = url.searchParams.get('tool');
      if (target !== null && !['python3','blender'].includes(target)) return sendJson(res,400,{error:'Unknown local tool.'});
      installLocalDependencies(target);
      return sendJson(res,202,localDependencyStatus());
    }
    return sendJson(res,405,{error:'Method not allowed.'});
  }
  if (pathname === '/api/neo-codex-login' && req.method === 'POST') {
    if (closing || !process.connected) return sendJson(res,503,{error:'The desktop window is unavailable.'});
    process.send({type:'open-codex-login'});
    return sendJson(res,202,{started:true});
  }
  if (pathname === '/api/neo-anymove') {
    try {
      if (req.method === 'GET') return sendJson(res,200,await anyMoveStatus());
      if (req.method === 'POST') {
        if (closing || skinJobs.size || [...jobs.values()].some(job => job.status === 'running')) return sendJson(res,409,{error:'Wait for the current job to finish.'});
        const mode = url.searchParams.get('mode');
        if (!['setup','demo','video'].includes(mode)) return sendJson(res,400,{error:'Choose an AnyMove action.'});
        const video = mode === 'video' ? await body(req,64*1024**2) : undefined;
        startAnyMove(mode,video);
        return sendJson(res,202,await anyMoveStatus());
      }
    } catch(error) {
      return sendJson(res,400,{error:error.message});
    }
  }

  if (pathname === '/api/neo-skintokens/setup' && req.method === 'POST') {
    if (closing) return sendJson(res,503,{error:'N30BUILD3R is shutting down.'});
    try { return sendJson(res,202,await installSkinTokens()); }
    catch(error) { return sendJson(res,400,{error:error.message}); }
  }

  if (pathname === '/api/neo-faceforge' && req.method === 'POST') {
    if (closing || skinJobs.size || anyMoveJobs.size || [...jobs.values()].some(job => job.status === 'running')) {
      return sendJson(res,409,{error:'Wait for the current job to finish.'});
    }
    res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'});
    const send = event => { if (!res.destroyed) res.write(JSON.stringify(event)+'\n'); };
    try {
      send({message:'Reading FaceForge pose file'});
      const poses = await body(req,512*1024**2);
      if (!poses.length) throw new Error('Choose a Blender pose file.');
      const result = await startSkinning(url.searchParams.get('model'),await allAssets(),poses,message=>send({message}));
      send({result});
    } catch(error) {
      send({error:error.message});
    } finally { res.end(); }
    return;
  }

  if (pathname === '/api/neo-skintokens') {
    try {
      if (req.method === 'GET') return sendJson(res,200,await skinStatus());
      if (req.method === 'POST') {
        if (closing || [...jobs.values()].some(job => job.status === 'running')) return sendJson(res,409,{error:'Wait for the current job to finish.'});
        return sendJson(res,200,await startSkinning(url.searchParams.get('model'),await allAssets()));
      }
    } catch(error) {
      return sendJson(res,400,{error:error.message});
    }
  }

  if (req.method === 'POST' && pathname === '/api/neo-animation-fbx') {
    if (closing) return sendJson(res,503,{error:'N30BUILD3R is shutting down.'});
    if (url.searchParams.get('progress') === '1') {
      res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'});
      const send = event => { if (!res.destroyed) res.write(JSON.stringify(event)+'\n'); };
      try {
        const result = await importFbx(req,url,await allAssets(),(percent,message) => send({percent,message}));
        send({result});
      } catch (error) {
        send({error:error.message});
      } finally {
        res.end();
      }
      return;
    }
    try {
      return sendJson(res,200,await importFbx(req,url,await allAssets()));
    } catch (error) {
      return sendJson(res,400,{error:error.message});
    }
  }

  if (req.method === 'GET' && pathname.startsWith('/api/neo-animation-clips/')) {
    const clip = sharedAnimation(pathname.split('/').slice(3).join('/'));
    if (!clip) { res.writeHead(404); return res.end('Not found'); }
    return serveStaticFile(res,clip);
  }

  if (req.method === 'GET' && pathname === '/api/neo-chat/providers') {
    return sendJson(res, 200, await chatProviders(resolve(REPO_ROOT, '../data')));
  }

  if (req.method === 'POST' && pathname === '/api/neo-chat') {
    if (closing) return sendJson(res, 503, { error: 'N30BUILD3R is shutting down.' });
    try {
      const body = JSON.parse(await readBody(req));
      const ref = body.reference ? await activeReference() : null;
      const answer = await askChat(body, resolve(REPO_ROOT, '../data'), ref?.file);
      return sendJson(res, 200, { answer });
    } catch (error) {
      return sendJson(res, 400, { error: error.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/run') {
    const body = JSON.parse((await readBody(req)) || '{}');
    if (closing) return sendJson(res, 503, { error: 'Studio is closing' });
    if (body.action === 'process') {
      if (body.params?.approved !== true) return sendJson(res, 400, { error: 'Cost approval is required.' });
      const ref = await activeReference();
      if (!ref || body.params.reference !== ref.path) return sendJson(res, 400, { error: 'The reference is missing or has changed.' });
      if ([...jobs.values()].some(job => job.status === 'running')) return sendJson(res, 409, { error: 'A pipeline job is already running.' });
      const paths = processPaths(ref);
      const info = startJob([ref.project.id,ref.file],workflowFile,'Start Process · '+paths.project);
      processJob = info.id;
      return sendJson(res,200,{...info,output:paths.asset});
    }
    const outputFields = {'concept-gen':'out','tripo-mcp':'outDir','refine-all':'output',
      'mixamo-to-fbx':'output','motion-in-place':'lib','motion-strip-fingers':'lib'};
    if (Object.hasOwn(outputFields,body.action)) {
      try { await assertProjectOutput(await activeProject(),body.params?.[outputFields[body.action]]); }
      catch(error) { return sendJson(res,400,{error:error.message}); }
    }
    if (body.action === 'refine-all' && body.params?.input) {
      const selected = await activeProject();
      const imported = selected && await activeImport(selected);
      if (imported && resolve(body.params.input) === imported.file) {
        if (!imported.rigged) return sendJson(res,400,{error:'Stage 3 needs a Mixamo-rigged GLB.'});
        if ([...jobs.values()].some(job => job.status === 'running')) return sendJson(res,409,{error:'A pipeline job is already running.'});
        const output = resolve(body.params.output);
        const info = startJob(['--refine-import',selected.id,imported.file,output,JSON.stringify(body.params)],
          workflowFile,'S3 · Refine imported GLB');
        processJob = info.id;
        return sendJson(res,200,{...info,stage3:true,output:projectId(selected,output)});
      }
    }
    const args = buildCharpipeArgs(body,tripoRunner);
    if (jobs.get(processJob)?.status === 'running') {
      return sendJson(res,409,{ error:'Wait for the current character workflow to finish.' });
    }
    const info = startJob(args);
    return sendJson(res, 200, info);
  }

  if (req.method === 'POST' && pathname.startsWith('/api/kill/')) {
    const id = pathname.slice('/api/kill/'.length);
    if (id === processJob && jobs.get(id)?.status === 'running') {
      return sendJson(res,409,{error:'The job may already be running in Tripo. Monitoring will continue.'});
    }
  }
}
const {server,jobs} = createStudioServer({page:rendererPage,token,route:desktopRoute,listAssets:allAssets});
process.on('message', (message) => {
  if (message !== 'shutdown' || closing) return;
  closing = true;
  const active = [...jobs.values()].filter(job => job.status === 'running');
  Promise.allSettled([...chatJobs, ...animationJobs, ...skinJobs, ...setupJobs, localDependencyJob(), ...anyMoveJobs, ...active.map(job => new Promise(resolve => job.child.once('close', resolve)))]).then(() => {
    server.close(() => process.connected && process.disconnect());
    server.closeAllConnections();
  });
});
server.listen(0,'127.0.0.1',() => {
  const {port} = server.address();
  process.send?.({port});
  console.log(`N30BUILD3R listening at http://127.0.0.1:${port}`);
});
