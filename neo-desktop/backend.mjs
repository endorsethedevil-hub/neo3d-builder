import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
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
const dockTabs = '<div class="neo-dock-tabs" aria-label="Unterer Arbeitsbereich"><button type="button" class="pill-btn" data-dock="chat">Codex</button><button type="button" class="pill-btn" data-dock="jobs">Protokoll</button></div>';
const dock = `<section class="neo-chat" id="neo-chat" aria-label="Codex-Chat">
  <div class="neo-chat-log" id="neo-chat-log" role="log" aria-live="polite"></div>
  <form><textarea rows="2" maxlength="4000" aria-label="Nachricht an Codex" placeholder="Codex zum Modell oder zum Workflow fragen"></textarea>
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
import { askCodex, chatJobs } from ${JSON.stringify(chatModule)};`);
    replace("        : 'auto';", `        : ${JSON.stringify(tripoRunner)};`);
    replace("  res.end(readFileSync(fullPath));", `  if (fullPath === UI_HTML) {
    const markup = readFileSync(fullPath, 'utf8');
    return res.end(markup
      .replace('<option value="auto" selected>', '<option value="auto">')
      .replace('<option value="${tripoRunner}">', '<option value="${tripoRunner}" selected>')
      .replace('<title>charpipe Studio — AI 3D Character & Animation Pipeline</title>', '<title>Neo3D Builder</title>')
      .replace('</head>', '<style>' + ${JSON.stringify(theme)} + '</style></head>')
      .replace('<aside class="sidebar">', '<aside class="sidebar"><div class="command-title">Arbeitswerkzeuge</div>')
      .replace('<div class="console-head">', '<div class="console-head">' + ${JSON.stringify(dockTabs)})
      .replace('<pre id="console-body" class="console-body"></pre>', '<pre id="console-body" class="console-body" hidden></pre>' + ${JSON.stringify(dock)})
      .replace('<div id="anim-bar" class="vp-anim-bar">', '<div id="anim-bar" class="vp-anim-bar"><input id="neo-timeline" type="range" min="0" max="1" step="0.001" value="0" aria-label="Animationsposition">')
      .replace('window.playSelectedClip =', ${JSON.stringify(timeline)})
      .replace('  if (mixer && isPlaying) mixer.update(dt);', ${JSON.stringify(timelineUpdate)})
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
    const args = buildCharpipeArgs(body);`);
    replace("    if (req.method === 'POST' && pathname === '/api/run') {", `    if (req.method === 'POST' && pathname === '/api/neo-chat') {
      if (closing) return sendJson(res, 503, { error: 'Neo3D Builder wird beendet.' });
      try {
        const answer = await askCodex(JSON.parse(await readBody(req)), resolve(REPO_ROOT, '../data'));
        return sendJson(res, 200, { answer });
      } catch (error) {
        return sendJson(res, 400, { error: error.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/run') {`);
    replace("server.listen(PORT, HOST, () => {", `let closing = false;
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
