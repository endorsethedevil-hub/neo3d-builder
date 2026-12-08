import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import localRuntime from './local-runtime.cjs';

localRuntime.activate();
const localDependencyModule = new URL('./local-dependencies.mjs',import.meta.url).href;
const tripoRunner = 'codex';
const preferences = resolve('../data/viewer.json');
const startupModel = existsSync(preferences) ? JSON.parse(readFileSync(preferences, 'utf8')).startupModel : '';
const theme = readFileSync(new URL('./workbench.css', import.meta.url), 'utf8');
const { title } = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'));
const workbench = ['workbench.js','action-graph.js'].map(file => readFileSync(new URL(file,import.meta.url),'utf8')).join('\n');
const viewportModule = fileURLToPath(new URL('./viewport-display.mjs', import.meta.url));
const oldWireButton = '<button id="btn-wire" class="vp-btn" onclick="toggleWireframe()">Wireframe</button>';
const viewportButtons = `<button id="btn-shaded" class="vp-btn on" aria-pressed="true" title="Show the model’s surface materials">Shaded</button>
        <button id="btn-normal-map" class="vp-btn on" aria-pressed="true" title="Apply the model’s normal maps to lighting">Normal Map</button>
        <button id="btn-wire" class="vp-btn" aria-pressed="false" title="Overlay visible mesh edges on the surface">Wireframe</button>`;
const oldWireSetup = 'const wireMat = new THREE.MeshBasicMaterial({ color: 0x3fb950, wireframe: true, transparent: true, opacity: 0.45 });';
const oldWireOverlays = String.raw`  for \(const obj of meshes\) \{[\s\S]*?\r?\n  \}\r?\n`;
const oldWireToggle = String.raw`window\.toggleWireframe = \(\) => \{[\s\S]*?\r?\n\};\r?\n`;
const timeline = `const neoTimeline = document.getElementById('neo-timeline');
let exportNodes;
window.neoAnimationView = () => ({
  clip:activeClips[Number(document.getElementById('clip-select').value)],
  playing:Boolean(activeAction && isPlaying), time:activeAction?.time ?? 0
});
window.neoCurrentClip = () => {
  const clip = activeClips[Number(document.getElementById('clip-select').value)];
  if (!clip || !activeRoot) return null;
  const properties = {position:'translation', quaternion:'rotation', scale:'scale', morphTargetInfluences:'weights'};
  const tracks = [];
  for (const track of clip.tracks) {
    const binding = THREE.PropertyBinding.parseTrackName(track.name);
    const object = THREE.PropertyBinding.findNode(activeRoot,binding.nodeName);
    const path = properties[binding.propertyName];
    let node = exportNodes?.get(object)?.nodes;
    if (path === 'weights' && node === undefined) node = exportNodes?.get(object?.parent)?.nodes;
    if (!path || node === undefined) continue;
    const interpolation = track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline
      ? 'CUBICSPLINE' : track.getInterpolation() === THREE.InterpolateDiscrete ? 'STEP' : 'LINEAR';
    tracks.push({node,path,interpolation,times:Array.from(track.times),values:Array.from(track.values)});
  }
  return {name:clip.name,tracks};
};
neoTimeline.addEventListener('input', () => {
  if (!activeAction && activeClips.length) {
    window.playSelectedClip();
    if (activeAction) window.togglePlay();
  }
  if (!activeAction || !mixer) return;
  const duration = activeAction.getClip().duration;
  activeAction.time = Math.min(Number(neoTimeline.value) * duration,Math.max(0,duration - 0.000001));
  mixer.update(0);
});
window.playSelectedClip =`;
const timelineUpdate = `  if (mixer && isPlaying) mixer.update(dt);
  neoTimeline.value = activeAction?.getClip().duration > 0 ? activeAction.time / activeAction.getClip().duration : 0;
  window.neoActionTick?.();`;
const chatModule = new URL('./chat.mjs', import.meta.url).href;
const transferModule = new URL('./transfer.mjs', import.meta.url).href;
const animationModule = new URL('./animation.mjs', import.meta.url).href;
const skinModule = new URL('./skintokens.mjs', import.meta.url).href;
const skinSetupModule = new URL('./skintokens-setup.mjs', import.meta.url).href;
const anyMoveModule = new URL('./anymove.mjs', import.meta.url).href;
const motionRepairModule = new URL('./motion-repair.mjs', import.meta.url).href;
const repairFields = String.raw`<label>Animation Library GLB\s*<input[^>]*id="s5-lib"[^>]*>\s*</label>\s*<label>Clip Name\(s\)[\s\S]*?</label>`;
const repairControls = `
        <p id="neo-repair-clip" class="muted">Load an animation to begin.</p>
        <label>Project Animation
          <select id="neo-repair-source"><option value="">Select a saved clip</option></select>
        </label>
        <p id="neo-repair-status" class="muted" role="status"></p>`;
const anyMovePanel = `
      <div class="card">
        <div class="card-title">AnyMove · Video Motion Capture</div>
        <p class="muted">Uses the bundled Dragon rig and reader. Import a compatible front-and-side Dragon MP4 or run the supplied example.</p>
        <div class="row">
          <button id="neo-anymove-demo" class="btn" disabled>Run Dragon Demo</button>
          <label class="btn" for="neo-anymove-video">Load Dragon MP4</label>
          <input id="neo-anymove-video" type="file" accept=".mp4,video/mp4" hidden disabled>
        </div>
        <p id="neo-anymove-status" class="muted" role="status">Checking local AnyMove setup…</p>
        <progress id="neo-anymove-progress" aria-label="AnyMove job progress" hidden></progress>
      </div>`;
const projectsModule = new URL('./projects.mjs', import.meta.url).href;
const workflowModule = new URL('./process.mjs', import.meta.url);
const settingsBoundary = String.raw`</section>(\s*<!-- Tab 1: Stage 1 Concept \(Any Agent\) -->)`;
const anyMoveSettings = `
      <div class="card">
        <div class="card-title">AnyMove</div>
        <p class="muted">Downloads the local capture tools, Python and CUDA dependencies, the Dragon model and reader, and the sample video. Requires an NVIDIA GPU and several GB of disk space.</p>
        <button id="neo-anymove-setup" class="btn" disabled>Install AnyMove</button>
        <p id="neo-anymove-setup-status" class="muted" role="status">Checking installation…</p>
        <progress id="neo-anymove-setup-progress" aria-label="AnyMove installation progress" hidden></progress>
      </div>`;
const dependencySettings = `
      <div class="card">
        <div class="card-title">Local Dependencies</div>
        <p class="muted">Install the pipeline tools inside NeoBuilder. AnyMove and SkinTokens have separate setup controls below.</p>
        <ul id="neo-dependency-tools"></ul>
        <button id="neo-dependency-install" class="btn" disabled>Install Local Dependencies</button>
        <p id="neo-dependency-status" class="muted" role="status">Checking local dependencies…</p>
        <progress id="neo-dependency-progress" max="100" aria-label="Local dependency installation progress" hidden></progress>
      </div>`;
const skinSettings = `
      <div class="card">
        <div class="card-title">SkinTokens</div>
        <p class="muted">Installs the local CUDA environment and model weights. Allow several GB of downloads.</p>
        <button id="neo-skin-install" class="btn" disabled>Install SkinTokens</button>
        <p id="neo-skin-install-status" class="muted" role="status">Checking installation…</p>
        <progress id="neo-skin-install-progress" max="100" aria-label="SkinTokens download progress" hidden></progress>
      </div>`;
const refineBoundary = String.raw`(<button class="btn primary" onclick="runStage3\(\)"[^>]*>[^<]+<\/button>\s*<\/div>)`;
const refineTools = `
      <div class="card">
        <div class="card-title">FaceForge → SkinTokens</div>
        <p class="muted">Choose a Blender file with FaceForge poses for the displayed GLB. The baked shape keys pass directly to SkinTokens.</p>
        <input id="neo-faceforge-file" type="file" accept=".blend" disabled>
        <button id="neo-faceforge-run" class="btn" disabled>Bake Face &amp; Recalculate Weights</button>
        <p id="neo-faceforge-status" class="muted" role="status"></p>
        <progress id="neo-faceforge-progress" aria-label="FaceForge and SkinTokens progress" hidden></progress>
      </div>
      <div class="card">
        <div class="card-title">Skin Weights</div>
        <button id="neo-skin-run" class="btn" disabled>Recalculate with SkinTokens</button>
        <p id="neo-skin-status" class="muted" role="status">Checking local SkinTokens setup…</p>
      </div>
      <div class="card">
        <div class="card-title">Face Shapes</div>
        <p class="muted">Preview morph targets from an imported GLB, including OmniFaceRig results. Meta has not released a runner for custom meshes.</p>
        <div id="neo-face-targets"></div>
      </div>`;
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
globalThis.neoPickProjectFolder = pickProjectFolder;
const originalDoctorTab = `<button class="tab active" data-tab="doctor" onclick="switchTab('doctor')" data-i18n="tab_doctor">Doctor</button>`;
const settingsTab = `<button class="tab active" data-tab="doctor" onclick="switchTab('doctor')">Settings</button>`;
const actionTab = `<button class="tab" data-tab="s6" onclick="switchTab('s6')">S6 Action Graph</button>`;
const actionPane = `<section id="pane-s6" class="pane">
      <div class="card">
        <div class="card-title">Action Graph</div>
        <p class="muted">Inspect the selected clip and export it with the model.</p>
        <button type="button" class="btn" id="neo-action-load">Load Animation</button>
      </div>
    </section>`;
const actionGraph = `<section id="neo-action-graph" class="neo-action-graph" aria-label="Animation graph" hidden>
      <div class="neo-action-toolbar">
        <button id="neo-action-play" class="vp-btn" type="button" disabled>Play</button>
        <button id="neo-action-stop" class="vp-btn" type="button" disabled>Stop</button>
        <select id="neo-action-track" class="vp-select" aria-label="Animation track" disabled></select>
        <span id="neo-action-clip" role="status">Load an animation to begin.</span>
        <span id="neo-action-time"></span>
      </div>
      <div class="neo-action-plot">
        <canvas id="neo-action-curve" aria-label="Keyframe values by time"></canvas>
        <span id="neo-action-playhead" aria-hidden="true" hidden></span>
      </div>
      <input id="neo-action-scrub" type="range" min="0" max="1" step="0.001" value="0" aria-label="Scrub animation" disabled>
    </section>`;
const referenceTab = `<button class="tab" data-tab="s0" onclick="switchTab('s0')">S0 Load Reference</button>`;
const referenceDock = `<section class="pane" id="pane-s0">
  <div class="card">
    <div class="card-title">S0 Load Reference</div>
    <button class="btn primary" id="neo-project-picker" type="button">New Project Folder</button>
    <label>Existing project<select id="neo-project-select"><option value="">Select a project</option></select></label>
    <div id="neo-project-status" role="status"></div>
    <button class="btn primary" type="button" data-reference-picker disabled>Choose Image</button>
    <img id="neo-reference-preview" hidden alt="Active reference">
    <div id="neo-reference-status" role="status">PNG, JPEG or WebP up to 20 MB</div>
    <button id="neo-start-process" class="btn primary" type="button" disabled>Start Process</button>
    <dialog id="neo-process-confirm">
      <form method="dialog">
        <h2>Start the character workflow?</h2>
        <p>Create four reference views with Codex, generate an HD model with Tripo, add a Mixamo rig, and refine it locally in Blender.</p>
        <p>Codex uses your ChatGPT allowance. Tripo lists 15 credits for HD H3.1 and 20 credits for rigging. Texturing costs extra, and the total depends on your plan.</p>
        <div class="row"><button class="btn" value="cancel" autofocus>Cancel</button><button class="btn primary" value="start">Approve Costs and Start</button></div>
      </form>
    </dialog>
  </div>
</section>`;
const exportMenu = `<details class="neo-export">
  <summary class="vp-btn">Export</summary>
  <div class="neo-export-options">
    <button type="button" class="vp-btn" data-format="glb" disabled>Export GLB No Animation</button>
    <button type="button" class="vp-btn" data-format="glb-current" disabled>Export GLB Current Animation</button>
    <button type="button" class="vp-btn" data-format="zip" disabled>Save ZIP Package</button>
    <span id="neo-export-status" role="status"></span>
  </div>
</details>`;
const dockTabs = '<div class="neo-dock-tabs" aria-label="Bottom panel"><button type="button" class="pill-btn" data-dock="jobs">Log</button></div>';
const dock = `<section class="neo-chat" id="neo-chat" aria-label="Chat" hidden>
  <div class="neo-chat-log" id="neo-chat-log" role="log" aria-live="polite"></div>
  <form><button class="btn" type="button" data-reference-picker aria-label="Attach Reference Image" title="Attach Reference Image">+</button>
  <input id="neo-reference-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
  <textarea rows="2" maxlength="4000" aria-label="Chat message" placeholder="Ask about the model or workflow"></textarea>
  <span role="status"></span><button class="btn primary" type="submit">Send</button></form>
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
    ++modelLoadId;
    clearModel();
    window.neoModel = null;
    window.dispatchEvent(new Event('neo-model-loaded'));
    for (const id of ['st-name','st-tris','st-bones','st-socks','st-height']) document.getElementById(id).textContent = '—';
  }
});
window.addEventListener('neo-glb-imported', async ({detail}) => {
  await loadAssets();
  const model = assetCache.glbs.find(item => item.name === detail.path);
  if (model) {
    document.getElementById('glb-select').value = model.url;
    await loadGlbUrl(model.url,model.name);
  }
});
loadAssets();`;
const loadFinishedModel = `      if (action === 'demo' && d.exitCode === 0) window.loadDemo3D();
      if (res.output) {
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
import { body, transfer, activeReference, activeImport } from ${JSON.stringify(transferModule)};
import { importFbx, sharedAnimation, animationJobs } from ${JSON.stringify(animationModule)};
import { skinStatus, installSkinTokens, startSkinning, skinJobs } from ${JSON.stringify(skinModule)};
import { installLocalDependencies, localDependencyStatus, localDependencyJob } from ${JSON.stringify(localDependencyModule)};
import { setupJobs } from ${JSON.stringify(skinSetupModule)};
import { anyMoveJobs, anyMoveStatus, startAnyMove } from ${JSON.stringify(anyMoveModule)};
import { repairMotion } from ${JSON.stringify(motionRepairModule)};
import { activeProject, assertProjectOutput, listProjectAssets, projectFile, projectId, projectList, registerProjectFolder, selectProject } from ${JSON.stringify(projectsModule)};
import { processPaths } from ${JSON.stringify(workflowModule.href)};`);
    replace("const server = createServer(async (req, res) => {", `async function allAssets() {
  const base = scanAssets();
  const project = await listProjectAssets();
  return {...base,glbs:[...project.glbs,...base.glbs],anims:[...project.anims,...base.anims],viewSets:[...project.viewSets,...base.viewSets]};
}
const server = createServer(async (req, res) => {`);
    replace("return sendJson(res, 200, scanAssets());", "return sendJson(res, 200, await allAssets());");
    replace("    if (req.method === 'GET' && pathname.startsWith('/files/')) {", `    if (req.method === 'GET' && pathname === '/neo/viewport-display.mjs') {
      return serveStaticFile(res,${JSON.stringify(viewportModule)});
    }
    if (req.method === 'GET' && pathname.startsWith('/files/')) {`);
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
      .replace('<title>charpipe Studio — AI 3D Character & Animation Pipeline</title>', ${JSON.stringify('<title>' + title + '</title>')})
      .replace("let lang = (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';", "let lang = 'en';")
      .replace('</head>', '<style>' + ${JSON.stringify(theme)} + '</style></head>')
      .replace(${JSON.stringify(oldWireButton)}, ${JSON.stringify(viewportButtons)})
      .replace('<div class="vp-telemetry">', '<div id="neo-normal-status" class="neo-viewport-info" role="status" hidden>No normal map in this model</div><div class="vp-telemetry">')
      .replace("import * as THREE from 'three';", "import * as THREE from 'three'; import { createViewportDisplay } from '/neo/viewport-display.mjs';")
      .replace(${JSON.stringify(oldWireSetup)}, 'const viewportDisplay = createViewportDisplay();')
      .replace('let showWire = false;', '')
      .replace('let wireGroup = new THREE.Group();', '')
      .replace('scene.add(wireGroup, socketGroup);', 'scene.add(socketGroup);')
      .replace('wireGroup.clear();', 'viewportDisplay.clear();')
      .replace(new RegExp(${JSON.stringify(oldWireOverlays)}), ${JSON.stringify('  viewportDisplay.track(meshes);\n')})
      .replace(new RegExp(${JSON.stringify(oldWireToggle)}), '')
      .replace('<aside class="sidebar">', '<aside class="sidebar"><div class="command-title">Command Panel</div>')
      .replace(${JSON.stringify(originalDoctorTab)}, ${JSON.stringify(settingsTab+referenceTab)})
      .replace('<span data-i18n="env_checks_title">Local Environment Doctor</span>', '<span>Environment and Connections</span>')
      .replace('<section id="pane-doctor"', ${JSON.stringify(referenceDock)} + '<section id="pane-doctor"')
      .replace('>S4 Mixamo</button>', '>S4 Animation</button>')
      .replace('>S5 Repair</button>', '>S5 Repair</button>' + ${JSON.stringify(actionTab)})
      .replace('</aside>', ${JSON.stringify(actionPane)} + '</aside>')
      .replace('<section class="console">', ${JSON.stringify(actionGraph)} + '<section class="console">')
      .replace(new RegExp(${JSON.stringify(repairFields)}), ${JSON.stringify(repairControls)})
      .replace('Apply changes (unchecked = dry-run)', 'Save a repaired GLB (unchecked = dry run)')
      .replace('window.runStage5 = (action)', 'window.runLegacyStage5 = (action)')
      .replace('<section id="pane-s4" class="pane">', '<section id="pane-s4" class="pane">' + ${JSON.stringify(anyMovePanel)})
      .replace(new RegExp(${JSON.stringify(settingsBoundary)}), ${JSON.stringify(dependencySettings + skinSettings + anyMoveSettings)} + '</section>$1')
      .replace('<select id="glb-select"', ${JSON.stringify(exportMenu)} + '<select id="glb-select"')
      .replace(new RegExp(${JSON.stringify(refineBoundary)}), '$1' + ${JSON.stringify(refineTools)})
      .replace('+ Open GLB', 'Import GLB')
      .replace('<label>Input Rigged GLB (Stage 2 output)', '<div id="neo-import-status" class="muted" role="status"></div><label>Input GLB (Stage 2 Output)')
      .replace('id="glb-file-input" type="file" accept=".glb,.gltf"', 'id="glb-file-input" type="file" accept=".glb"')
      .replace('id="anim-file-input" type="file" accept=".glb,.gltf"', 'id="anim-file-input" type="file" accept=".glb,.gltf,.fbx"')
      .replace('  const url = URL.createObjectURL(file);', "  if (!animOnly || file.name.toLowerCase().endsWith('.fbx')) { window.dispatchEvent(new CustomEvent(animOnly ? 'neo-fbx-animation-request' : 'neo-glb-import-request',{detail:file})); ev.target.value = ''; return; } const url = URL.createObjectURL(file);")
      .replace('  if (!activeRoot || !clips.length) return;', '  if (!activeRoot || !clips.length) return; mixer?.stopAllAction();')
      .replace('  activeRoot = gltf.scene;', '  activeRoot = gltf.scene; exportNodes = gltf.parser.associations; window.neoFaceRoot = activeRoot;')
      .replace("  document.getElementById('anim-bar').classList.add('show');", "  document.getElementById('anim-bar').classList.add('show'); queueMicrotask(() => window.dispatchEvent(new Event('neo-clips-loaded')));")
      .replace('window.loadSelectedGlb =', "window.neoPlayFbxClip = async (url,target) => { const gltf = await gltfLoader.loadAsync(url); if (window.neoModel !== target) return false; if (!gltf.animations.length) throw new Error('The imported file contains no animation clip.'); attachClips(gltf.animations); return true; }; window.loadSelectedGlb =")
      .replace('    loadGlbUrl(URL.createObjectURL(file), file.name, false);', "    window.dispatchEvent(new CustomEvent('neo-glb-import-request',{detail:file}));")
      .replace('<div class="console-head">', '<div class="console-head">' + ${JSON.stringify(dockTabs)})
      .replace('<pre id="console-body" class="console-body"></pre>', '<pre id="console-body" class="console-body" hidden></pre>' + ${JSON.stringify(dock)})
      .replace('<div id="anim-bar" class="vp-anim-bar">', '<div id="anim-bar" class="vp-anim-bar"><input id="neo-timeline" type="range" min="0" max="1" step="0.001" value="0" aria-label="Animation position">')
      .replace('window.playSelectedClip =', ${JSON.stringify(timeline)})
      .replace('async function loadGlbUrl(url, label, animOnly = false) {', 'let modelLoadId = 0; async function loadGlbUrl(url, label, animOnly = false) { const loadId = animOnly ? modelLoadId : ++modelLoadId; if (!animOnly && activeRoot && window.neoModel?.url === url) return;')
      .replace('if (animOnly) attachClips(gltf.animations);', 'if (loadId !== modelLoadId) return; if (animOnly) attachClips(gltf.animations);')
      .replace('else inspectLoadedGltf(gltf, label);', "else { inspectLoadedGltf(gltf, label); window.neoModel = {url,label}; window.dispatchEvent(new Event('neo-model-loaded')); }")
      .replace("  stopBtn.style.display = 'inline-flex';", "  stopBtn.style.display = action === 'process' ? 'none' : 'inline-flex';")
      .replace('  currentJobId = res.id;', "  currentJobId = res.id; if (res.stage3) { stopBtn.style.display = 'none'; window.dispatchEvent(new Event('neo-import-refine-started')); }")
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
      if (body.params?.approved !== true) return sendJson(res, 400, { error: 'Cost approval is required.' });
      const ref = await activeReference();
      if (!ref || body.params.reference !== ref.path) return sendJson(res, 400, { error: 'The reference is missing or has changed.' });
      if ([...jobs.values()].some(job => job.status === 'running')) return sendJson(res, 409, { error: 'A pipeline job is already running.' });
      const paths = processPaths(ref);
      const info = startJob([ref.project.id,ref.file],${JSON.stringify(fileURLToPath(workflowModule))},'Start Process · '+paths.project);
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
          ${JSON.stringify(fileURLToPath(workflowModule))},'S3 · Refine imported GLB');
        processJob = info.id;
        return sendJson(res,200,{...info,stage3:true,output:projectId(selected,output)});
      }
    }
    const args = buildCharpipeArgs(body);`);
    replace("    const info = startJob(args);", `    if (jobs.get(processJob)?.status === 'running') {
      return sendJson(res,409,{ error:'Wait for the current character workflow to finish.' });
    }
    const info = startJob(args);`);
    replace("      if (job && job.status === 'running') {", `      if (id === processJob && job?.status === 'running') {
        return sendJson(res,409,{ error:'The job may already be running in Tripo. Monitoring will continue.' });
      }
      if (job && job.status === 'running') {`);
    replace("    if (req.method === 'POST' && pathname === '/api/run') {", `    if ((req.method === 'GET' || req.method === 'POST') && pathname === '/api/neo-project') {
      try {
        let project;
        if (req.method === 'POST') {
          if (closing || skinJobs.size || anyMoveJobs.size || [...jobs.values()].some(job => job.status === 'running')) return sendJson(res,409,{error:'Wait for the current job to finish.'});
          const selection = JSON.parse(await readBody(req));
          if (selection.pick === true) {
            const current = await activeProject();
            const folder = await globalThis.neoPickProjectFolder(current?.folder);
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
        installLocalDependencies();
        return sendJson(res,202,localDependencyStatus());
      }
      return sendJson(res,405,{error:'Method not allowed.'});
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
      const send = event => { if (!res.destroyed) res.write(JSON.stringify(event)+'\\n'); };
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
        const send = event => { if (!res.destroyed) res.write(JSON.stringify(event)+'\\n'); };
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

    if (req.method === 'POST' && pathname === '/api/run') {`);
    replace("server.listen(PORT, HOST, () => {", `let closing = false;
let processJob;
process.on('message', (message) => {
  if (message !== 'shutdown' || closing) return;
  closing = true;
  const active = [...jobs.values()].filter(job => job.status === 'running');
  Promise.allSettled([...chatJobs, ...animationJobs, ...skinJobs, ...setupJobs, localDependencyJob(), ...anyMoveJobs, ...active.map(job => new Promise(resolve => job.child.once('close', resolve)))]).then(() => {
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
