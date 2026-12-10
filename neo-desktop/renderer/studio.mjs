import * as THREE from 'three';
import { createViewportDisplay } from './viewport-display.mjs';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from '/vendor/meshoptimizer/meshopt_decoder.mjs';

// ---------- Bilingual i18n ----------
const I18N = {
  en: {
    top_tripo_btn: 'Tripo Studio ↗',
    tab_doctor: 'Doctor',
    tab_s1: 'S1 Concept',
    quick_demo_title: 'Zero-Cost Quick Verification',
    quick_demo_desc: 'Runs a full dry-run across Stage 1 (Any Agent) & Stage 2 (Tripo MCP) and loads the bundled Cold Elf Ranger 3D character + animations with zero credits.',
    btn_view_3d: 'View 3D Demo',
    btn_run_demo: 'Run Zero-Cost Demo',
    btn_recheck: 'Recheck Env',
    env_checks_title: 'Local Environment Doctor',
    s1_views_title: '4-View Orthographic Preview',
    s1_gen_title: 'Concept Image Generator',
    s1_engine_label: 'Agent / Engine',
    chk_exec_codex: 'Execute (--yes; unchecked = dry-run, manual exports prompt)',
    btn_run_s1: 'Run Stage 1 Concept',
    s2_desc: '2-step headless flow via any MCP agent: smart_mesh Nexus v2 (20K tris + 4K texture) → Mixamo biped auto-rig → GLB delivery check.',
    s2_runner_label: 'MCP Agent Runner',
    chk_exec_tripo: 'Execute (--yes, spends ~130 Tripo credits)',
    btn_run_s2: 'Run Tripo MCP Pipeline',
    btn_open_tripo: 'Open Tripo ↗',
    s3_desc: 'Runs face_rig → refine_body → torso_weights → process (meshopt/KTX2) → align_feet → [align_bones + sockets] → add_root.',
    btn_run_s3: 'Run Stage 3 Refine',
    s4_desc: 'Paste stage4-mixamo/mixamo_page.js into DevTools Console on your logged-in mixamo.com tab to batch-download MotionPacks safely.',
    s5_tip: 'Drag any character .glb onto the 3D viewport on the right, then load an animation library .glb using "+ Load Anim" to inspect foot grounding, bone alignment, and wrist angles in real time.',
    btn_expand_console: '↑ Expand',
    btn_compact_console: '↓ Compact',
    btn_setup_plan: 'Commands',
    btn_setup_auto: 'Auto-Install Missing',
    btn_item_install: 'Install',
    btn_item_copy: 'Copy Cmd',
    btn_item_site: 'Open ↗',
    btn_anim_pause: 'Pause',
    btn_anim_play: 'Play',
    btn_anim_stop: 'Stop',
  },
  zh: {
    top_tripo_btn: '打开 Tripo Studio ↗',
    tab_doctor: '环境体检',
    tab_s1: 'S1 出图',
    quick_demo_title: '零积分快速跑通验证',
    quick_demo_desc: '零额度演练 Stage 1（任意 Agent）与 Stage 2（Tripo MCP），并直接加载内置的冷面精灵 3D 成品角色与动作库。',
    btn_view_3d: '查看 3D 演示',
    btn_run_demo: '运行零成本演练',
    btn_recheck: '重新体检',
    env_checks_title: '本机环境依赖体检',
    s1_views_title: '正交四视图预览',
    s1_gen_title: '概念出图（兼容任意 Agent）',
    s1_engine_label: '出图 Agent / 引擎',
    chk_exec_codex: '正式执行（--yes；不勾为演练，manual 模式直接导出提示词）',
    btn_run_s1: '运行阶段 1 出图',
    s2_desc: '支持任意 MCP Agent 驱动：smart_mesh Nexus v2（2 万面 + 4K 贴图）→ Mixamo 人形绑骨 → GLB 收货质检。',
    s2_runner_label: 'MCP 驱动 Agent',
    chk_exec_tripo: '正式执行（--yes，约消耗 130 Tripo 积分）',
    btn_run_s2: '运行 Tripo MCP 建构',
    btn_open_tripo: '前往 Tripo 官网 ↗',
    s3_desc: '一键串行：face_rig → refine_body → torso_weights → process（meshopt/KTX2）→ 脚掌对齐 → 补 Root。',
    btn_run_s3: '运行阶段 3 Blender 精修',
    s4_desc: '在已登录的 mixamo.com 网页控制台粘贴 mixamo_page.js，带 30 秒限流间隔批量下载动作包。',
    s5_tip: '把任意角色 .glb 拖进右侧 3D 视口，再用 "+ Load Anim" 加载动作库 .glb，即可实时检视贴地、骨骼和手腕角度。',
    btn_expand_console: '↑ 展开',
    btn_compact_console: '↓ 收起',
    btn_setup_plan: '查看命令',
    btn_setup_auto: '一键安装缺失',
    btn_item_install: '一键安装',
    btn_item_copy: '复制命令',
    btn_item_site: '打开链接 ↗',
    btn_anim_pause: '暂停',
    btn_anim_play: '播放',
    btn_anim_stop: '停止',
  },
};

let lang = 'en';
function applyLang() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const k = el.getAttribute('data-i18n');
    if (I18N[lang][k]) el.textContent = I18N[lang][k];
  }
  updateConsoleExpandLabel();
  updateAnimButtons();
}
function updateAnimButtons() {
  const playBtn = document.getElementById('btn-play');
  const stopBtn = document.getElementById('btn-stop-anim');
  if (playBtn) {
    playBtn.textContent = isPlaying && activeAction ? I18N[lang].btn_anim_pause : I18N[lang].btn_anim_play;
    playBtn.classList.toggle('on', Boolean(isPlaying && activeAction));
  }
  if (stopBtn) {
    stopBtn.classList.toggle('on', !activeAction && activeClips.length > 0);
  }
}
function updateConsoleExpandLabel() {
  const btn = document.getElementById('btn-console-expand');
  if (!btn) return;
  const expanded = currentConsoleHeight > Math.round(window.innerHeight * 0.34);
  btn.textContent = expanded ? I18N[lang].btn_compact_console : I18N[lang].btn_expand_console;
}
let currentConsoleHeight = 195;
let mixer = null;
let activeClips = [];
let activeAction = null;
let isPlaying = true;
let initialTransforms = [];
window.toggleLang = () => { lang = lang === 'en' ? 'zh' : 'en'; applyLang(); renderDoctor(); };
applyLang();

window.switchTab = (id) => {
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === id);
  for (const p of document.querySelectorAll('.pane')) p.classList.toggle('active', p.id === `pane-${id}`);
};

// ---------- Three.js 3D Studio Viewport ----------
const canvas = document.getElementById('three-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.92;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
camera.position.set(0, 1.0, 2.6);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 0.65, 0);

// Balanced studio 3-point lighting (gentle on pale faces & PBR metals)
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
scene.add(hemiLight);
const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
keyLight.position.set(2.5, 4, 3);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.65);
rimLight.position.set(-2.5, 2.5, -3);
scene.add(rimLight);

window.updateLight = (rawVal, persist = true) => {
  const v = Math.min(1.6, Math.max(0.35, Number(rawVal) || 0.9));
  const scale = v / 0.9;
  renderer.toneMappingExposure = v;
  hemiLight.intensity = 0.85 * scale;
  keyLight.intensity = 1.15 * scale;
  rimLight.intensity = 0.65 * scale;
  const slider = document.getElementById('light-slider');
  const label = document.getElementById('light-val');
  if (slider) slider.value = String(v);
  if (label) label.textContent = v.toFixed(2);
  if (persist) {
    try { localStorage.setItem('charpipe_light_val', String(v)); } catch {}
  }
};
{
  let savedLight = 0.9;
  try { savedLight = Number(localStorage.getItem('charpipe_light_val')) || 0.9; } catch {}
  window.updateLight(savedLight, false);
}

const grid = new THREE.GridHelper(4, 20, 0x3b82f6, 0x253041);
scene.add(grid);

const ktx2Loader = new KTX2Loader().setTranscoderPath('/vendor/three/examples/jsm/libs/basis/').detectSupport(renderer);
const gltfLoader = new GLTFLoader();
gltfLoader.setKTX2Loader(ktx2Loader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

let activeRoot = null;
let skelHelper = null;

let socketGroup = new THREE.Group();
scene.add(socketGroup);


let showSkel = false;
let showSock = false;
let autoSpin = false;

const viewportDisplay = createViewportDisplay();

function clearModel() {
  if (activeRoot) { scene.remove(activeRoot); activeRoot = null; }
  if (skelHelper) { scene.remove(skelHelper); skelHelper = null; }
  viewportDisplay.clear();
  socketGroup.clear();
  if (mixer) { mixer.stopAllAction(); mixer = null; }
  activeClips = [];
  activeAction = null;
  initialTransforms = [];
  document.getElementById('anim-bar').classList.remove('show');
}

function inspectLoadedGltf(gltf, label) {
  clearModel();
  activeRoot = gltf.scene; exportNodes = gltf.parser.associations; window.neoFaceRoot = activeRoot;
  scene.add(activeRoot);

  let tris = 0;
  let boneCount = 0;
  let socketCount = 0;
  const boneNames = new Set();
  const meshes = [];
  const sockets = [];

  activeRoot.traverse((obj) => {
    if (obj.userData.isWireOverlay || obj.userData.isSocketGizmo) return;
    initialTransforms.push({
      obj,
      pos: obj.position.clone(),
      quat: obj.quaternion.clone(),
      scale: obj.scale.clone(),
    });
    if (obj.isBone) { boneCount++; boneNames.add(obj.name); }
    if (obj.name && obj.name.startsWith('socket_')) {
      socketCount++;
      sockets.push(obj);
    }
    if (obj.isMesh && obj.geometry) {
      const geo = obj.geometry;
      const count = geo.index ? geo.index.count : (geo.attributes.position?.count ?? 0);
      tris += Math.floor(count / 3);
      meshes.push(obj);
    }
  });

  for (const obj of sockets) {
    const axes = new THREE.AxesHelper(0.09);
    axes.userData.isSocketGizmo = true;
    axes.visible = showSock;
    obj.add(axes);
  }
  viewportDisplay.track(meshes);

  activeRoot.updateMatrixWorld(true);

  if (boneCount > 0 || activeRoot.children.length > 0) {
    skelHelper = new THREE.SkeletonHelper(activeRoot);
    skelHelper.visible = showSkel;
    scene.add(skelHelper);
  }

  // Fit camera nicely
  const box = new THREE.Box3().setFromObject(activeRoot);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const h = Math.max(size.y, 0.2);
  controls.target.copy(center);
  camera.position.set(center.x, center.y + h * 0.12, center.z + Math.max(h * 2.1, 1.4));
  controls.update();

  document.getElementById('st-name').textContent = label;
  document.getElementById('st-tris').textContent = tris.toLocaleString();
  document.getElementById('st-bones').textContent = String(boneCount || boneNames.size);
  document.getElementById('st-socks').textContent = String(socketCount);
  document.getElementById('st-height').textContent = size.y > 0.001 ? `${size.y.toFixed(2)} m` : 'skeleton';

  if (gltf.animations && gltf.animations.length > 0) {
    attachClips(gltf.animations);
  }
}

function attachClips(clips) {
  if (!activeRoot || !clips.length) return; mixer?.stopAllAction();
  activeClips = clips;
  mixer = new THREE.AnimationMixer(activeRoot);
  const sel = document.getElementById('clip-select');
  sel.replaceChildren(...clips.map((clip,i) => new Option(`${clip.name || 'clip_' + i} (${clip.duration.toFixed(2)}s)`,i)));
  const idleIdx = clips.findIndex((c) => /idle/i.test(c.name || ''));
  if (idleIdx >= 0) sel.value = String(idleIdx);
  document.getElementById('anim-bar').classList.add('show'); queueMicrotask(() => window.dispatchEvent(new Event('neo-clips-loaded')));
  window.playSelectedClip();
}

const neoTimeline = document.getElementById('neo-timeline');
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
window.playSelectedClip = () => {
  if (!mixer || !activeClips.length) return;
  const idx = Number(document.getElementById('clip-select').value) || 0;
  mixer.stopAllAction();
  activeAction = mixer.clipAction(activeClips[idx]);
  activeAction.timeScale = Number(document.getElementById('speed-select').value) || 1;
  activeAction.play();
  isPlaying = true;
  updateAnimButtons();
};

window.togglePlay = () => {
  if (!activeAction) {
    window.playSelectedClip();
    return;
  }
  isPlaying = !isPlaying;
  activeAction.paused = !isPlaying;
  updateAnimButtons();
};

window.stopAnimation = () => {
  if (mixer) mixer.stopAllAction();
  activeAction = null;
  isPlaying = false;
  for (const t of initialTransforms) {
    t.obj.position.copy(t.pos);
    t.obj.quaternion.copy(t.quat);
    t.obj.scale.copy(t.scale);
  }
  activeRoot?.updateMatrixWorld(true);
  updateAnimButtons();
};
window.updateSpeed = () => {
  if (activeAction) activeAction.timeScale = Number(document.getElementById('speed-select').value) || 1;
};

window.toggleSkeleton = () => {
  showSkel = !showSkel;
  document.getElementById('btn-skel').classList.toggle('on', showSkel);
  if (skelHelper) skelHelper.visible = showSkel;
};
window.toggleSockets = () => {
  showSock = !showSock;
  document.getElementById('btn-sock').classList.toggle('on', showSock);
  activeRoot?.traverse((o) => { if (o.userData.isSocketGizmo) o.visible = showSock; });
};
window.toggleGrid = () => {
  grid.visible = !grid.visible;
  document.getElementById('btn-grid').classList.toggle('on', grid.visible);
};
window.toggleSpin = () => {
  autoSpin = !autoSpin;
  document.getElementById('btn-spin').classList.toggle('on', autoSpin);
};
window.resetCamera = () => {
  if (!activeRoot) return;
  const box = new THREE.Box3().setFromObject(activeRoot);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  controls.target.copy(center);
  camera.position.set(center.x, center.y + Math.max(size.y, 0.2) * 0.12, center.z + Math.max(size.y * 2.1, 1.4));
  controls.update();
};

let modelLoadId = 0; async function loadGlbUrl(url, label, animOnly = false) { const loadId = animOnly ? modelLoadId : ++modelLoadId; if (!animOnly && activeRoot && window.neoModel?.url === url) return;
  try {
    const gltf = await gltfLoader.loadAsync(url);
    if (loadId !== modelLoadId) return; if (animOnly) attachClips(gltf.animations);
    else { inspectLoadedGltf(gltf, label); window.neoModel = {url,label}; window.dispatchEvent(new Event('neo-model-loaded')); }
  } catch (err) {
    appendLog(`[viewer error] ${err.message || err}\n`, 'stderr');
  }
}

window.neoPlayFbxClip = async (url,target) => { const gltf = await gltfLoader.loadAsync(url); if (window.neoModel !== target) return false; if (!gltf.animations.length) throw new Error('The imported file contains no animation clip.'); attachClips(gltf.animations); return true; }; window.loadSelectedGlb = () => {
  const sel = document.getElementById('glb-select');
  if (sel.value) loadGlbUrl(sel.value, sel.options[sel.selectedIndex].text.split(' (')[0]);
};

window.handleFileInput = (ev, animOnly) => {
  const file = ev.target.files?.[0];
  if (!file) return;
  if (!animOnly || file.name.toLowerCase().endsWith('.fbx')) { window.dispatchEvent(new CustomEvent(animOnly ? 'neo-fbx-animation-request' : 'neo-glb-import-request',{detail:file})); ev.target.value = ''; return; } const url = URL.createObjectURL(file);
  loadGlbUrl(url, file.name, animOnly);
  ev.target.value = '';
};

// Drag & Drop support
const dropZone = document.getElementById('drop-zone');
const dropHint = document.getElementById('drop-hint');
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropHint.classList.add('show'); });
dropZone.addEventListener('dragleave', () => dropHint.classList.remove('show'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropHint.classList.remove('show');
  const file = e.dataTransfer?.files?.[0];
  if (file && /\.(glb|gltf)$/i.test(file.name)) {
    window.dispatchEvent(new CustomEvent('neo-glb-import-request',{detail:file}));
  }
});

// Resize & Render loop
const clock = new THREE.Clock();
function resize() {
  const rect = dropZone.getBoundingClientRect();
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / Math.max(rect.height, 1);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', () => {
  setConsoleHeight(currentConsoleHeight, false);
  resize();
});
new ResizeObserver(() => resize()).observe(dropZone);

// Resizable bottom console (drag handle + double-click + Expand button)
const appEl = document.querySelector('.app');
const consoleResizer = document.getElementById('console-resizer');
function clampConsoleHeight(px) {
  const maxH = Math.max(240, window.innerHeight - 140);
  return Math.round(Math.min(maxH, Math.max(110, px)));
}
function setConsoleHeight(px, persist = true) {
  currentConsoleHeight = clampConsoleHeight(px);
  appEl.style.setProperty('--console-h', `${currentConsoleHeight}px`);
  updateConsoleExpandLabel();
  if (persist) {
    try { localStorage.setItem('charpipe_console_h', String(currentConsoleHeight)); } catch {}
  }
  resize();
}
window.toggleConsoleHeight = () => {
  const expanded = currentConsoleHeight > Math.round(window.innerHeight * 0.34);
  setConsoleHeight(expanded ? 195 : Math.round(window.innerHeight * 0.55));
};
{
  let saved = 0;
  try { saved = Number(localStorage.getItem('charpipe_console_h')) || 0; } catch {}
  if (saved >= 110) setConsoleHeight(saved, false);
  else updateConsoleExpandLabel();
}
let dragStartY = 0;
let dragStartH = 195;
consoleResizer.addEventListener('pointerdown', (e) => {
  dragStartY = e.clientY;
  dragStartH = currentConsoleHeight;
  consoleResizer.classList.add('dragging');
  document.body.classList.add('resizing-console');
  consoleResizer.setPointerCapture(e.pointerId);
});
consoleResizer.addEventListener('pointermove', (e) => {
  if (!consoleResizer.classList.contains('dragging')) return;
  setConsoleHeight(dragStartH + (dragStartY - e.clientY), false);
});
function endConsoleDrag(e) {
  if (!consoleResizer.classList.contains('dragging')) return;
  consoleResizer.classList.remove('dragging');
  document.body.classList.remove('resizing-console');
  if (consoleResizer.hasPointerCapture(e.pointerId)) consoleResizer.releasePointerCapture(e.pointerId);
  setConsoleHeight(currentConsoleHeight, true);
}
consoleResizer.addEventListener('pointerup', endConsoleDrag);
consoleResizer.addEventListener('pointercancel', endConsoleDrag);
consoleResizer.addEventListener('dblclick', () => window.toggleConsoleHeight());
resize();

(function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (mixer && isPlaying) mixer.update(dt);
  neoTimeline.value = activeAction?.getClip().duration > 0 ? activeAction.time / activeAction.getClip().duration : 0;
  window.neoActionTick?.();
  if (autoSpin && activeRoot) activeRoot.rotation.y += dt * 0.65;
  controls.update();
  renderer.render(scene, camera);
})();

// ---------- Backend APIs: Doctor, Assets, SSE Runner ----------
let assetCache = { viewSets: [], glbs: [], prompts: [] };
let currentJobId = null;
let activeEventSource = null;

let lastDoctorData = null;
function escHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
window.copyInstallCmd = async (btn, cmd) => {
  try {
    await navigator.clipboard.writeText(cmd);
    const prev = btn.textContent;
    btn.textContent = lang === 'zh' ? '✓ 已复制' : '✓ Copied';
    setTimeout(() => { btn.textContent = prev; }, 1800);
  } catch {
    appendLog(`[copy] ${cmd}\n`, 'sys');
  }
};
function renderDoctor() {
  if (!lastDoctorData) return;
  const res = lastDoctorData;
  document.getElementById('doctor-platform').textContent = res.platform;
  const pill = document.getElementById('doctor-pill');
  const agentCount = (res.detectedAgents || []).length;
  pill.textContent = res.coreReady
    ? `Core: ${res.coreOkCount}/${res.coreTotalCount} OK${agentCount ? ` · ${agentCount} Agent${agentCount > 1 ? 's' : ''}` : ''}`
    : `Core: ${res.coreOkCount}/${res.coreTotalCount} OK`;
  pill.className = `pill-btn ${res.coreReady ? 'ok' : 'warn'}`;

  const setupBar = document.getElementById('doctor-setup-bar');
  const setupMsg = document.getElementById('doctor-setup-msg');
  const autoBtn = document.getElementById('btn-setup-auto');
  if (res.missingCount > 0) {
    setupBar.classList.add('show');
    setupMsg.textContent =
      lang === 'zh'
        ? res.missingCoreCount > 0
          ? `缺少 ${res.missingCoreCount} 项核心工具`
          : `${res.missingCount} 项推荐预设未装（可选）`
        : res.missingCoreCount > 0
          ? `${res.missingCoreCount} core tool${res.missingCoreCount > 1 ? 's' : ''} missing`
          : `${res.missingCount} recommended preset${res.missingCount > 1 ? 's' : ''} optional`;
    const localMissing = res.checks.filter(c => !c.ok && ['python3','blender'].includes(c.id));
    autoBtn.style.display = localMissing.length || res.autoFixableCount > 0 ? 'inline-flex' : 'none';
    autoBtn.onclick = localMissing.length
      ? () => window.neoInstallLocalTool(localMissing.length === 1 ? localMissing[0].id : undefined)
      : () => window.runAction('setup', {yes:true});
  } else {
    setupBar.classList.remove('show');
  }

  const renderItem = (c) => {
    const parts = [];
    const installLabel = I18N[lang].btn_item_install;
    if (c.id === 'python3' || c.id === 'blender') {
      parts.push(`<button class="mini-btn install" onclick="neoInstallLocalTool('${c.id}')">${installLabel}</button>`);
    } else if (c.id === 'node' || c.id === 'basisu') {
      const url = c.id === 'node' ? 'https://nodejs.org/en/download' : 'https://github.com/BinomialLLC/basis_universal/releases';
      parts.push(`<a class="mini-btn install" href="${url}" target="_blank" rel="noopener noreferrer">${installLabel}</a>`);
    } else if (c.id === 'codex_login') {
      const hasCodex = res.checks.some(check => check.id === 'codex' && check.ok);
      parts.push(hasCodex
        ? `<button class="mini-btn install" onclick="neoCodexLogin()">${lang === 'zh' ? '登录' : 'Sign in'}</button>`
        : `<button class="mini-btn install" onclick="runAction('setup', { yes: true, only: 'codex' })">${installLabel}</button>`);
    } else if (!c.ok && c.install?.auto) {
      parts.push(`<button class="mini-btn install" onclick="runAction('setup', { yes: true, only: '${c.id}' })">${installLabel}</button>`);
    }
    if (!c.ok && c.install?.display) {
      parts.push(`<button class="mini-btn" data-cmd="${escHtml(c.install.display)}" onclick="copyInstallCmd(this, this.dataset.cmd)">${I18N[lang].btn_item_copy}</button>`);
    }
    if (!c.ok && c.install?.url && !['node','basisu'].includes(c.id)) {
      parts.push(`<a class="mini-btn" href="${escHtml(c.install.url)}" target="_blank" rel="noopener noreferrer">${I18N[lang].btn_item_site}</a>`);
    }
    const actions = parts.length ? `<div class="doc-actions">${parts.join('')}</div>` : '';
    const dotCls = c.ok ? 'ok' : c.group === 'core' && !c.optional ? 'miss' : 'opt';
    return `
      <div class="doc-item">
        <span class="dot ${dotCls}"></span>
        <div class="doc-meta">
          <div class="doc-name">${escHtml(c.label)}</div>
          <div class="doc-out">${escHtml(c.output)}</div>
          ${actions}
        </div>
      </div>
    `;
  };

  const coreItems = res.checks.filter((c) => c.group === 'core');
  const agentItems = res.checks.filter((c) => c.group === 'agent');
  const list = document.getElementById('doctor-list');
  list.innerHTML = `
    <div class="doc-group-hd">${lang === 'zh' ? '核心本地工具（必需）' : 'Core Pipeline Tools (Required)'}</div>
    ${coreItems.map(renderItem).join('')}
    <div class="doc-group-hd">${lang === 'zh' ? 'AI Agent 与 MCP（兼容任意 Agent · 推荐预设）' : 'AI Agents & MCP (Any Agent · Recommended Presets)'}</div>
    ${agentItems.map(renderItem).join('')}
  `;
}

window.neoCodexLogin = async () => {
  const response = await fetch('/api/neo-codex-login',{method:'POST'});
  if (!response.ok) document.getElementById('doctor-setup-msg').textContent = (await response.json()).error;
  else window.addEventListener('focus',()=>window.loadDoctor(),{once:true});
};

window.loadDoctor = async () => {
  const pill = document.getElementById('doctor-pill');
  pill.textContent = 'Checking env...';
  lastDoctorData = await fetch('/api/doctor').then((r) => r.json());
  renderDoctor();
};

window.loadDemo3D = async () => {
  const demoChar = assetCache.demo?.character ?? assetCache.glbs?.[0];
  if (!demoChar) return;
  const gSel = document.getElementById('glb-select');
  if (gSel) gSel.value = demoChar.url;
  await loadGlbUrl(demoChar.url, demoChar.name, false);
  const demoMotion = assetCache.demo?.motion;
  if (demoMotion) {
    await loadGlbUrl(demoMotion.url, demoMotion.name, true);
  }
};

async function loadAssets() {
  assetCache = await fetch('/api/assets').then((r) => r.json());
  const vsSel = document.getElementById('viewset-select');
  vsSel.replaceChildren(...assetCache.viewSets.map((view,i) => new Option(view.name,i)));
  window.renderViewSet();

  const pSel = document.getElementById('s1-prompt');
  pSel.replaceChildren(...assetCache.prompts.map(prompt => new Option(prompt,prompt)));

  const gSel = document.getElementById('glb-select');
  const displayed = window.neoModel?.url;
  gSel.replaceChildren(new Option('Select a model', ''), ...assetCache.glbs.map(model => new Option(`${model.name} (${(model.bytes / 1024).toFixed(0)} KB)`,model.url)));
  if (displayed && assetCache.glbs.some(model => model.url === displayed)) gSel.value = displayed;
  if (assetCache.glbs.length > 0 && !activeRoot) {
    const preferences = await fetch('/api/neo-viewer').then(response => response.ok ? response.json() : {});
    const startupModel = assetCache.glbs.find(asset => asset.name === preferences.startupModel);
    if (startupModel) {
      gSel.value = startupModel.url;
      await loadGlbUrl(startupModel.url, startupModel.name, false);
      if (activeRoot) {
        const distance = camera.position.distanceTo(controls.target);
        camera.position.copy(controls.target).add(new THREE.Vector3(distance, distance * 0.06, 0));
        controls.update();
      }
    }
  }
}

window.renderViewSet = () => {
  const idx = Number(document.getElementById('viewset-select').value) || 0;
  const set = assetCache.viewSets[idx];
  const gridEl = document.getElementById('view-grid');
  if (!set) { gridEl.innerHTML = '<div class="muted">No 4-view sets found.</div>'; return; }
  gridEl.innerHTML = set.views.map((v) => `
    <a class="view-cell" href="${v.url}" target="_blank" title="Open ${v.view}.png">
      <img src="${v.url}" alt="${v.view}" />
      <span class="view-badge">${v.view}</span>
    </a>
  `).join('');
};

function appendLog(text, kind = 'stdout') {
  const body = document.getElementById('console-body');
  const span = document.createElement('span');
  if (kind === 'stderr') span.className = 'log-err';
  if (kind === 'sys') span.className = 'log-sys';
  span.textContent = text;
  body.appendChild(span);
  body.scrollTop = body.scrollHeight;
}
window.clearConsole = () => { document.getElementById('console-body').textContent = ''; };

window.runAction = async (action, params) => {
  if (activeEventSource) { activeEventSource.close(); activeEventSource = null; }
  const st = document.getElementById('console-status');
  const stopBtn = document.getElementById('btn-stop');
  st.textContent = 'RUNNING';
  stopBtn.style.display = action === 'process' ? 'none' : 'inline-flex';

  const res = await fetch('/api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, params }),
  }).then((r) => r.json());

  if (res.error) {
    st.textContent = 'ERROR'; if (action === 'process') window.dispatchEvent(new CustomEvent('neo-process-ended',{detail:{ok:false}}));
    stopBtn.style.display = 'none';
    appendLog(`[error] ${res.error}\n`, 'stderr');
    return;
  }

  currentJobId = res.id; if (res.stage3) { stopBtn.style.display = 'none'; window.dispatchEvent(new Event('neo-import-refine-started')); }
  document.getElementById('console-cmd').textContent = `$ ${res.command}`;
  appendLog(`\n$ ${res.command}\n`, 'sys');

  const es = new EventSource(`/api/stream/${res.id}`);
  activeEventSource = es;
  es.addEventListener('log', (e) => {
    const d = JSON.parse(e.data);
    if (action === 'process' && d.stream === 'stdout') window.dispatchEvent(new CustomEvent('neo-process-log',{detail:d.text})); appendLog(d.text, d.stream);
  });
  es.addEventListener('done', (e) => {
    const d = JSON.parse(e.data);
    st.textContent = d.exitCode === 0 ? 'DONE (0)' : `FAIL (${d.exitCode})`;
    stopBtn.style.display = 'none';
    es.close();
    activeEventSource = null;
    loadAssets().finally(() => {
      if (action === 'demo' && d.exitCode === 0) window.loadDemo3D();
      if (res.output) {
        const model = d.exitCode === 0 && assetCache.glbs.find(item => item.name === res.output);
        if (model) {
          document.getElementById('glb-select').value = model.url;
          loadGlbUrl(model.url,model.name);
        }
        window.dispatchEvent(new CustomEvent('neo-process-ended',{detail:{ok:d.exitCode === 0}}));
      }
    });
    if (action === 'setup') loadDoctor();
  });
};

window.stopJob = async () => {
  if (!currentJobId) return;
  await fetch(`/api/kill/${currentJobId}`, { method: 'POST' });
  appendLog('\n[stopped by user]\n', 'stderr');
};

window.toggleCustomInputs = () => {
  const s1Eng = document.getElementById('s1-engine')?.value;
  const s2Run = document.getElementById('s2-runner')?.value;
  const w1 = document.getElementById('s1-agent-cmd-wrap');
  const w2 = document.getElementById('s2-runner-cmd-wrap');
  if (w1) w1.style.display = s1Eng === 'custom' ? 'flex' : 'none';
  if (w2) w2.style.display = s2Run === 'custom' ? 'flex' : 'none';
};

window.runStage1 = () => window.runAction('concept-gen', {
  engine: document.getElementById('s1-engine').value,
  agentCmd: document.getElementById('s1-agent-cmd').value.trim(),
  prompt: document.getElementById('s1-prompt').value,
  out: document.getElementById('s1-out').value,
  ref: document.getElementById('s1-ref').value.trim(),
  yes: document.getElementById('s1-yes').checked,
});
window.runStage2 = () => window.runAction('tripo-mcp', {
  runner: document.getElementById('s2-runner').value,
  runnerCmd: document.getElementById('s2-runner-cmd').value.trim(),
  name: document.getElementById('s2-name').value.trim(),
  inputDir: document.getElementById('s2-in').value.trim(),
  outDir: document.getElementById('s2-out').value.trim(),
  faceLimit: Number(document.getElementById('s2-faces').value) || 20000,
  noRig: document.getElementById('s2-norig').checked,
  yes: document.getElementById('s2-yes').checked,
});
window.runStage3 = () => window.runAction('refine-all', {
  input: document.getElementById('s3-in').value.trim(),
  output: document.getElementById('s3-out').value.trim(),
  base: document.getElementById('s3-base').value.trim(),
  texturePx: Number(document.getElementById('s3-tex').value) || 2048,
  noKtx2: document.getElementById('s3-noktx2').checked,
  pbr: document.getElementById('s3-pbr').checked,
});
window.runStage4Fbx = () => window.runAction('mixamo-to-fbx', {
  input: document.getElementById('s4-in').value.trim(),
  output: document.getElementById('s4-out').value.trim(),
});
window.runLegacyStage5 = (action) => window.runAction(action, {
  lib: document.getElementById('s5-lib').value.trim(),
  clips: document.getElementById('s5-clips').value.trim(),
  yes: document.getElementById('s5-yes').checked,
});
window.copyMixamoHelper = async () => {
  const { code } = await fetch('/api/mixamo-snippet').then((r) => r.json());
  await navigator.clipboard.writeText(code);
  const btn = document.getElementById('copy-mixamo-btn');
  btn.textContent = 'Copied! Paste into mixamo.com Console';
  setTimeout(() => { btn.textContent = 'Copy mixamo_page.js to Clipboard'; }, 2500);
};

loadDoctor();
window.addEventListener('neo-project-selected', async event => {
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
loadAssets();
