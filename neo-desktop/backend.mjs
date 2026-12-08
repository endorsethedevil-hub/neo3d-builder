import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const tripoRunner = 'codex';
const preferences = resolve('../data/viewer.json');
const startupModel = existsSync(preferences) ? JSON.parse(readFileSync(preferences, 'utf8')).startupModel : '';
const theme = readFileSync(new URL('./workbench.css', import.meta.url), 'utf8');
const workbench = readFileSync(new URL('./workbench.js', import.meta.url), 'utf8');
const timeline = `const neoTimeline = document.getElementById('neo-timeline');
neoTimeline.addEventListener('input', () => {
  if (!activeAction && activeClips.length) window.playSelectedClip();
  if (!activeAction || !mixer) return;
  activeAction.time = Number(neoTimeline.value) * activeAction.getClip().duration;
  mixer.update(0);
});
window.playSelectedClip =`;
const timelineUpdate = `  if (mixer && isPlaying) mixer.update(dt);
  if (activeAction) neoTimeline.value = activeAction.time / activeAction.getClip().duration;`;
const chatModule = new URL('./chat.mjs', import.meta.url).href;
const transferModule = new URL('./transfer.mjs', import.meta.url).href;
const projectsModule = new URL('./projects.mjs', import.meta.url).href;
const workflowModule = new URL('./process.mjs', import.meta.url);
const originalDoctorTab = `<button class="tab active" data-tab="doctor" onclick="switchTab('doctor')" data-i18n="tab_doctor">Doctor</button>`;
const settingsTab = `<button class="tab active" data-tab="doctor" onclick="switchTab('doctor')">Settings</button>`;
const referenceTab = `<button class="tab" data-tab="s0" onclick="switchTab('s0')">S0 Referenz laden</button>`;
const referenceDock = `<section class="pane" id="pane-s0">
  <div class="card">
    <div class="card-title">S0 Referenz laden</div>
    <form id="neo-project-form">
      <label>Neuer Projektordner<input id="neo-project-name" type="text" maxlength="60" required placeholder="z. B. Carnage V2"></label>
      <button class="btn primary" type="submit">Ordner anlegen</button>
    </form>
    <label>Vorhandenes Projekt<select id="neo-project-select"><option value="">Projekt auswählen</option></select></label>
    <div id="neo-project-status" role="status"></div>
    <button class="btn primary" type="button" data-reference-picker disabled>Bild auswählen</button>
    <img id="neo-reference-preview" hidden alt="Aktive Referenz">
    <div id="neo-reference-status" role="status">PNG, JPEG oder WebP · bis 20 MB</div>
    <button id="neo-start-process" class="btn primary" type="button" disabled>Start Process</button>
    <dialog id="neo-process-confirm">
      <form method="dialog">
        <h2>Charakterlauf starten?</h2>
        <p>Vier Referenzansichten mit Codex, ein HD-Modell mit Tripo, Mixamo-Rig und lokale Blender-Aufbereitung.</p>
        <p>Codex nutzt dein ChatGPT-Kontingent. Tripo berechnet nach aktueller Liste 15 Credits für HD H3.1, 20 Credits für das Rigging und zusätzliche Credits für die Textur. Der genaue Gesamtpreis hängt vom Tarif ab.</p>
        <div class="row"><button class="btn" value="cancel" autofocus>Abbrechen</button><button class="btn primary" value="start">Kosten bestätigen und starten</button></div>
      </form>
    </dialog>
  </div>
</section>`;
const exportMenu = `<details class="neo-export">
  <summary class="vp-btn">Export</summary>
  <div class="neo-export-options">
    <button type="button" class="vp-btn" data-format="glb" disabled>GLB speichern</button>
    <button type="button" class="vp-btn" data-format="zip" disabled>ZIP-Paket speichern</button>
    <span id="neo-export-status" role="status"></span>
  </div>
</details>`;
const dockTabs = '<div class="neo-dock-tabs" aria-label="Unterer Arbeitsbereich"><button type="button" class="pill-btn" data-dock="jobs">Protokoll</button></div>';
const dock = `<section class="neo-chat" id="neo-chat" aria-label="Chat" hidden>
  <div class="neo-chat-log" id="neo-chat-log" role="log" aria-live="polite"></div>
  <form><button class="btn" type="button" data-reference-picker aria-label="Referenzbild hinzufügen" title="Referenzbild hinzufügen">+</button>
  <input id="neo-reference-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
  <textarea rows="2" maxlength="4000" aria-label="Chat-Nachricht" placeholder="Zum Modell oder zum Workflow fragen"></textarea>
  <span role="status"></span><button class="btn primary" type="submit">Senden</button></form>
</section>`;
const startupLoad = `
    const startupModel = assetCache.glbs.find(asset => asset.name === ${JSON.stringify(startupModel)});
    if (startupModel) {
      gSel.value = startupModel.url;
      await loadGlbUrl(startupModel.url, startupModel.name, false);
      if (activeRoot) {
        const distance = camera.position.distanceTo(controls.target);
        camera.position.copy(controls.target).add(new THREE.Vector3(distance, distance * 0.06, 0));
        controls.update();
      }
    } else {
      await window.loadDemo3D();
    }`;
const projectViewer = `window.addEventListener('neo-project-selected', async event => {
  await loadAssets();
  const prefix = 'projects/' + event.detail + '/';
  const models = assetCache.glbs.filter(item => item.name.startsWith(prefix));
  const model = models.find(item => !item.name.endsWith('-rig.glb')) ?? models[0];
  const chooser = document.getElementById('glb-select');
  if (model) {
    chooser.value = model.url;
    await loadGlbUrl(model.url,model.name);
  } else {
    chooser.selectedIndex = -1;
    clearModel();
    window.neoModel = null;
    window.dispatchEvent(new Event('neo-model-loaded'));
    for (const id of ['st-name','st-tris','st-bones','st-socks','st-height']) document.getElementById(id).textContent = '—';
  }
});
loadAssets();`;
const loadFinishedModel = `      if (action === 'demo' && d.exitCode === 0) window.loadDemo3D();
      if (action === 'process') {
        const model = d.exitCode === 0 && assetCache.glbs.find(item => item.name === res.output);
        if (model) {
          document.getElementById('glb-select').value = model.url;
          loadGlbUrl(model.url,model.name);
        }
        window.dispatchEvent(new CustomEvent('neo-process-ended',{detail:{ok:d.exitCode === 0}}));
      }`;
process.env.CHARPIPE_MCP_RUNNER = tripoRunner;

const entry = pathToFileURL(resolve('ui/server.mjs')).href;
const token = process.env.N30_SESSION_TOKEN;
delete process.env.N30_SESSION_TOKEN;

registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (url !== entry) return result;
    let source = Buffer.from(result.source).toString('utf8');
    function replace(original, replacement) {
      if (!source.includes(original)) throw new Error('Unsupported upstream Studio server: ' + original);
      source = source.replace(original, replacement);
    }

    replace("const PORT = Number(opt.port) || 4173;", "const PORT = 0;");
    replace("import { createServer } from 'node:http';", `import { createServer } from 'node:http';
import { askChat, chatJobs, chatProviders } from ${JSON.stringify(chatModule)};
import { transfer, activeReference } from ${JSON.stringify(transferModule)};
import { activeProject, assertProjectOutput, listProjectAssets, projectFile, projectList, selectProject } from ${JSON.stringify(projectsModule)};
import { processPaths } from ${JSON.stringify(workflowModule.href)};`);
    replace("const server = createServer(async (req, res) => {", `async function allAssets() {
  const base = scanAssets();
  const project = await listProjectAssets();
  return {...base,glbs:[...project.glbs,...base.glbs],anims:[...project.anims,...base.anims],viewSets:[...project.viewSets,...base.viewSets]};
}
const server = createServer(async (req, res) => {`);
    replace("return sendJson(res, 200, scanAssets());", "return sendJson(res, 200, await allAssets());");
    replace("    if (req.method === 'GET' && pathname.startsWith('/files/')) {", `    if (req.method === 'GET' && pathname.startsWith('/files/projects/')) {
      const id = decodeURIComponent(pathname.slice('/files/'.length));
      const item = /\\.(glb|png|jpe?g|webp)$/i.test(id) ? await projectFile(id) : null;
      if (!item) { res.writeHead(404); return res.end('Not found'); }
      return serveStaticFile(res,item.file);
    }
    if (req.method === 'GET' && pathname.startsWith('/files/')) {`);
    replace("function startJob(charpipeArgs) {", "function startJob(charpipeArgs, entry = CHARPIPE_BIN, label = '') {");
    replace("const cmdDisplay = `node bin/charpipe.mjs ${charpipeArgs.join(' ')}`;", "const cmdDisplay = label || 'node bin/charpipe.mjs ' + charpipeArgs.join(' ');");
    replace("[CHARPIPE_BIN, ...charpipeArgs]", "[entry, ...charpipeArgs]");
    replace("        : 'auto';", `        : ${JSON.stringify(tripoRunner)};`);
    replace("  res.end(readFileSync(fullPath));", `  if (fullPath === UI_HTML) {
    const markup = readFileSync(fullPath, 'utf8');
    return res.end(markup
      .replace('<option value="auto" selected>', '<option value="auto">')
      .replace('<option value="${tripoRunner}">', '<option value="${tripoRunner}" selected>')
      .replace('<title>charpipe Studio — AI 3D Character & Animation Pipeline</title>', '<title>Neo3D Builder</title>')
      .replace('</head>', '<style>' + ${JSON.stringify(theme)} + '</style></head>')
      .replace('<aside class="sidebar">', '<aside class="sidebar"><div class="command-title">Arbeitswerkzeuge</div>')
      .replace(${JSON.stringify(originalDoctorTab)}, ${JSON.stringify(settingsTab+referenceTab)})
      .replace('<span data-i18n="env_checks_title">Local Environment Doctor</span>', '<span>Umgebung und Verbindungen</span>')
      .replace('<section id="pane-doctor"', ${JSON.stringify(referenceDock)} + '<section id="pane-doctor"')
      .replace('<select id="glb-select"', ${JSON.stringify(exportMenu)} + '<select id="glb-select"')
      .replace('<div class="console-head">', '<div class="console-head">' + ${JSON.stringify(dockTabs)})
      .replace('<pre id="console-body" class="console-body"></pre>', '<pre id="console-body" class="console-body" hidden></pre>' + ${JSON.stringify(dock)})
      .replace('<div id="anim-bar" class="vp-anim-bar">', '<div id="anim-bar" class="vp-anim-bar"><input id="neo-timeline" type="range" min="0" max="1" step="0.001" value="0" aria-label="Animationsposition">')
      .replace('window.playSelectedClip =', ${JSON.stringify(timeline)})
      .replace('else inspectLoadedGltf(gltf, label);', "else { inspectLoadedGltf(gltf, label); window.neoModel = {url,label}; window.dispatchEvent(new Event('neo-model-loaded')); }")
      .replace("  stopBtn.style.display = 'inline-flex';", "  stopBtn.style.display = action === 'process' ? 'none' : 'inline-flex';")
      .replace("    appendLog(d.text, d.stream);", "    if (action === 'process' && d.stream === 'stdout') window.dispatchEvent(new CustomEvent('neo-process-log',{detail:d.text})); appendLog(d.text, d.stream);")
      .replace("    loadAssets().then(() => {", "    loadAssets().finally(() => {")
      .replace("      if (action === 'demo' && d.exitCode === 0) window.loadDemo3D();", ${JSON.stringify(loadFinishedModel)})
      .replace("    st.textContent = 'ERROR';", "    st.textContent = 'ERROR'; if (action === 'process') window.dispatchEvent(new CustomEvent('neo-process-ended',{detail:{ok:false}}));")
      .replace('  if (mixer && isPlaying) mixer.update(dt);', ${JSON.stringify(timelineUpdate)})
      .replace('loadAssets();', ${JSON.stringify(projectViewer)})
      .replace('</body>', '<script type="module">' + ${JSON.stringify(workbench)} + '</script></body>')
      .replace('    await window.loadDemo3D();', ${JSON.stringify(startupLoad)}));
  }
  res.end(readFileSync(fullPath));`);
    replace("    const url = new URL(req.url", `    if (req.headers['x-n30-session'] !== ${JSON.stringify(token)}) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    const url = new URL(req.url`);
    replace("    const args = buildCharpipeArgs(body);", `    if (closing) return sendJson(res, 503, { error: 'Studio is closing' });
    if (body.action === 'process') {
      if (body.params?.approved !== true) return sendJson(res, 400, { error: 'Kostenfreigabe erforderlich.' });
      const ref = await activeReference();
      if (!ref || body.params.reference !== ref.path) return sendJson(res, 400, { error: 'Die Referenz fehlt oder wurde gewechselt.' });
      if ([...jobs.values()].some(job => job.status === 'running')) return sendJson(res, 409, { error: 'Ein Pipeline-Auftrag ist bereits aktiv.' });
      const paths = processPaths(ref);
      const info = startJob([ref.project.name,ref.file],${JSON.stringify(fileURLToPath(workflowModule))},'Start Process · '+paths.project);
      processJob = info.id;
      return sendJson(res,200,{...info,output:paths.asset});
    }
    const outputFields = {'concept-gen':'out','tripo-mcp':'outDir','refine-all':'output',
      'mixamo-to-fbx':'output','motion-in-place':'lib','motion-strip-fingers':'lib'};
    if (Object.hasOwn(outputFields,body.action)) {
      try { await assertProjectOutput(await activeProject(),body.params?.[outputFields[body.action]]); }
      catch(error) { return sendJson(res,400,{error:error.message}); }
    }
    const args = buildCharpipeArgs(body);`);
    replace("    const info = startJob(args);", `    if (jobs.get(processJob)?.status === 'running') {
      return sendJson(res,409,{ error:'Der Charakterlauf ist aktiv. Warte, bis er abgeschlossen ist.' });
    }
    const info = startJob(args);`);
    replace("      if (job && job.status === 'running') {", `      if (id === processJob && job?.status === 'running') {
        return sendJson(res,409,{ error:'Der Auftrag kann bei Tripo bereits laufen und wird weiter überwacht.' });
      }
      if (job && job.status === 'running') {`);
    replace("    if (req.method === 'POST' && pathname === '/api/run') {", `    if ((req.method === 'GET' || req.method === 'POST') && pathname === '/api/neo-project') {
      try {
        let project;
        if (req.method === 'POST') {
          if (closing || [...jobs.values()].some(job => job.status === 'running')) return sendJson(res,409,{error:'Warte, bis der aktuelle Auftrag abgeschlossen ist.'});
          const selection = JSON.parse(await readBody(req));
          project = await selectProject(selection.name,selection.create === true);
        } else project = await activeProject();
        return sendJson(res,200,{project,projects:await projectList()});
      } catch(error) { return sendJson(res,400,{error:error.message}); }
    }

    if ((req.method === 'GET' || req.method === 'POST') &&
        (pathname === '/api/neo-reference' || pathname === '/api/neo-export')) {
      try {
        return await transfer(req,res,url,pathname === '/api/neo-export' ? await allAssets() : null);
      } catch (error) {
        if (res.headersSent) return res.destroy();
        return sendJson(res, 400, { error: error.message });
      }
    }

    if (req.method === 'GET' && pathname === '/api/neo-chat/providers') {
      return sendJson(res, 200, await chatProviders(resolve(REPO_ROOT, '../data')));
    }

    if (req.method === 'POST' && pathname === '/api/neo-chat') {
      if (closing) return sendJson(res, 503, { error: 'Neo3D Builder wird beendet.' });
      try {
        const body = JSON.parse(await readBody(req));
        const ref = body.reference ? await activeReference() : null;
        const answer = await askChat(body, resolve(REPO_ROOT, '../data'), ref?.file);
        return sendJson(res, 200, { answer });
      } catch (error) {
        return sendJson(res, 400, { error: error.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/run') {`);
    replace("server.listen(PORT, HOST, () => {", `let closing = false;
let processJob;
process.on('message', (message) => {
  if (message !== 'shutdown' || closing) return;
  closing = true;
  const active = [...jobs.values()].filter(job => job.status === 'running');
  Promise.allSettled([...chatJobs, ...active.map(job => new Promise(resolve => job.child.once('close', resolve)))]).then(() => {
    server.close(() => process.disconnect());
    server.closeAllConnections();
  });
});
server.listen(PORT, HOST, () => {
  process.send({ port: server.address().port });`);
    return { ...result, source };
  }
});

process.argv = [process.execPath, resolve('ui/server.mjs'), '--no-open'];
await import(entry);
