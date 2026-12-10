const topbar = document.querySelector('.topbar');
const tabs = document.querySelector('.tabs');
if (topbar && tabs) topbar.prepend(tabs);

const logs = document.getElementById('console-body');
const chat = document.getElementById('neo-chat');
const dockTabs = document.querySelector('.neo-dock-tabs');
const form = chat.querySelector('form');
const input = form.querySelector('textarea');
const submit = form.querySelector('button[type="submit"]');
const status = chat.querySelector('[role="status"]');
const conversations = new Map();
let providers = [];
let selected = 'jobs';
let checkedProviders = false;
let checkingProviders = false;
let reference = null;
let imported = null;
let pendingImport = null;

function selectDock(name) {
  const previous = conversations.get(selected);
  if (previous) previous.draft = input.value;
  selected = name;
  chat.hidden = name === 'jobs';
  logs.hidden = name !== 'jobs';
  for (const button of dockTabs.querySelectorAll('[data-dock]')) button.setAttribute('aria-pressed', String(button.dataset.dock === name));
  const provider = providers.find(item => item.id === name);
  if (!provider) return;
  const conversation = conversations.get(name);
  chat.setAttribute('aria-label',provider.label+'-Chat');
  input.placeholder = provider.label+' about the model or workflow';
  input.value = conversation.draft;
  renderConversation(conversation);
}
dockTabs.addEventListener('click',event => {
  const button = event.target.closest('[data-dock]');
  if (button) selectDock(button.dataset.dock);
});

async function refreshProviders() {
  if (checkingProviders) return;
  checkingProviders = true;
  try {
    const response = await fetch('/api/neo-chat/providers');
    if (!response.ok) return;
    const next = await response.json();
    if (JSON.stringify(next) === JSON.stringify(providers) && checkedProviders) return;
    providers = next;
    const jobs = dockTabs.querySelector('[data-dock="jobs"]');
    for (const button of dockTabs.querySelectorAll('[data-dock]:not([data-dock="jobs"])')) button.remove();
    for (const {id,label} of providers) {
      if (!conversations.has(id)) conversations.set(id,{ history:[], messages:[], draft:'', busy:false });
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pill-btn';
      button.dataset.dock = id;
      button.textContent = label;
      dockTabs.insertBefore(button,jobs);
    }
    if (!checkedProviders && providers[0]) selectDock(providers[0].id);
    else if (selected !== 'jobs' && !providers.some(item => item.id === selected)) selectDock('jobs');
    else selectDock(selected);
    checkedProviders = true;
  } catch { }
  finally { checkingProviders = false; }
}
const stop = document.getElementById('btn-stop');
new MutationObserver(() => {
  if (stop.style.display !== 'none') selectDock('jobs');
}).observe(stop, { attributes: true, attributeFilter: ['style'] });
selectDock('jobs');
void refreshProviders();
window.addEventListener('focus',refreshProviders);
setInterval(refreshProviders,30000);

const referenceFile = document.getElementById('neo-reference-file');
const referencePreview = document.getElementById('neo-reference-preview');
const referenceStatus = document.getElementById('neo-reference-status');
const referenceButtons = document.querySelectorAll('[data-reference-picker]');
const referenceEndpoint = '/api/neo-reference';
const projectPicker = document.getElementById('neo-project-picker');
const projectSelect = document.getElementById('neo-project-select');
const projectStatus = document.getElementById('neo-project-status');
const importStatus = document.getElementById('neo-import-status');
let project = null;
const processButton = document.getElementById('neo-start-process');
const processConfirm = document.getElementById('neo-process-confirm');
let processing = false;
let processStage = 0;
let processLog = '';
const processTabs = ['s0','s1','s2','s3'].map(id => document.querySelector('.tab[data-tab="'+id+'"]'));
window.switchTab('doctor');

function markProcessStage(index,state) {
  const tab = processTabs[index];
  if (!tab.dataset.stageLabel) tab.dataset.stageLabel = tab.textContent.trim();
  tab.dataset.processState = state;
  const labels = { running:'running', done:'complete', error:'failed' };
  tab.setAttribute('aria-label',tab.dataset.stageLabel+' '+labels[state]);
}

function resetProcessStages() {
  for (const tab of processTabs) {
    delete tab.dataset.processState;
    tab.removeAttribute('aria-label');
  }
}

window.addEventListener('neo-process-log',({detail}) => {
  if (!processing) return;
  const lines = (processLog+detail).split('\n');
  processLog = lines.pop();
  for (const line of lines) {
    const stage = /^\[neo3d-stage:s([1-3])\]\r?$/.exec(line);
    if (!stage || Number(stage[1]) !== processStage+1) continue;
    markProcessStage(processStage,'done');
    processStage++;
    markProcessStage(processStage,'running');
    window.switchTab('s'+processStage);
  }
});

function openProcess() {
  if (imported) {
    window.switchTab('s3');
    if (imported.rigged && !processing) {
      selectDock('jobs');
      window.runStage3().catch(error => { importStatus.textContent = error.message; });
    }
    return;
  }
  window.switchTab('s0');
  if (!reference) {
    referenceStatus.textContent = 'Choose a reference image first.';
  } else if (!processing && !processConfirm.open) {
    processConfirm.returnValue = 'cancel';
    processConfirm.showModal();
  }
}
processButton.addEventListener('click',openProcess);
function processEnded(ok = false) {
  if (!processing) return;
  markProcessStage(processStage,ok ? 'done' : 'error');
  window.switchTab('s'+processStage);
  processing = false;
  if (imported) importStatus.textContent = ok ? 'Game GLB exported.' : 'Stage 3 stopped. See the log.';
  updateProcessButton();
}
window.addEventListener('neo-process-ended',event => processEnded(event.detail?.ok));
window.addEventListener('neo-import-refine-started',() => {
  processing = true;
  processStage = 3;
  resetProcessStages();
  markProcessStage(3,'running');
  window.switchTab('s3');
  selectDock('jobs');
  importStatus.textContent = 'Refining the imported model…';
  updateProcessButton();
});
processConfirm.addEventListener('close',async () => {
  if (processConfirm.returnValue !== 'start' || !reference || processing) return;
  processing = true;
  processStage = 0;
  processLog = '';
  resetProcessStages();
  markProcessStage(0,'running');
  window.switchTab('s0');
  processButton.disabled = true;
  selectDock('jobs');
  try { await window.runAction('process',{ reference:reference.path, approved:true }); }
  catch (error) {
    referenceStatus.textContent = error.message;
    processEnded();
  }
});

function showReference(ref) {
  if (!processing && ref?.path !== reference?.path) resetProcessStages();
  reference = ref;
  updateProcessButton();
  document.body.classList.toggle('neo-has-reference',Boolean(ref));
  document.getElementById('s1-ref').value = ref?.file ?? '';
  referencePreview.hidden = !ref;
  if (!ref) {
    referencePreview.removeAttribute('src');
    referenceStatus.textContent = 'PNG, JPEG or WebP up to 20 MB';
    chat.querySelector('[data-reference-picker]').title = 'Attach Reference Image';
    return;
  }
  referencePreview.src = ref.url;
  referencePreview.hidden = false;
  referenceStatus.textContent = ref.name;
  chat.querySelector('[data-reference-picker]').title = 'Active reference: ' + ref.name;
}

function updateProcessButton() {
  processButton.disabled = processing || (imported ? !imported.rigged : !reference);
}

function showImport(model,moveToStage) {
  imported = model;
  updateProcessButton();
  if (!model) {
    importStatus.textContent = '';
    return;
  }
  document.getElementById('s3-in').value = model.file;
  document.getElementById('s3-out').value = model.output;
  document.getElementById('s3-noktx2').checked = true;
  document.getElementById('s3-pbr').checked = true;
  document.getElementById('s4-in').value = model.output;
  document.getElementById('s4-out').value = model.output.replace(/\.glb$/i,'.fbx');
  importStatus.textContent = model.rigged ? 'Imported '+model.name+'. Ready for Stage 3.' :
    'Imported '+model.name+'. Stage 3 requires a Mixamo-rigged GLB.';
  if (moveToStage) window.switchTab('s3');
  window.dispatchEvent(new CustomEvent('neo-glb-imported',{detail:{path:model.completed ?? model.path}}));
}

async function uploadGlb(file) {
  if (!/\.glb$/i.test(file.name)) {
    window.switchTab('s3');
    importStatus.textContent = 'Choose a .glb file to import a model.';
    return;
  }
  if (!project) {
    pendingImport = file;
    window.switchTab('s0');
    projectStatus.textContent = 'Create or select a project folder for '+file.name+'.';
    return;
  }
  const projectKey = project.id;
  window.switchTab('s3');
  importStatus.textContent = 'Importing '+file.name+'…';
  try {
    const response = await fetch('/api/neo-import-glb?'+new URLSearchParams({name:file.name,project:projectKey}),{method:'POST',body:file});
    const model = await response.json();
    if (!response.ok) throw new Error(model.error);
    if (project?.id === projectKey) showImport(model,true);
  } catch(error) {
    importStatus.textContent = error.message;
  }
}
window.addEventListener('neo-glb-import-request',({detail}) => { void uploadGlb(detail); });

function applyProjectFields(active) {
  if (!active) return;
  const paths = {
    's1-out':'manual/views/front.png',
    's2-name':'character',
    's2-in':'manual/views',
    's2-out':'manual/tripo',
    's3-in':'manual/tripo/output/character_rig.glb',
    's3-out':'manual/output/character.glb',
    's4-in':'manual/output/character.glb',
    's4-out':'manual/output/character.fbx'
  };
  for (const [id,path] of Object.entries(paths)) {
    document.getElementById(id).value = id === 's2-name' ? path : active.folder + '/' + path;
  }
}

async function updateProject(data,changed) {
  project = data.project;
  void updateRepairSources();
  updateSkinControls();
  updateAnyMoveControls();
  projectSelect.replaceChildren(new Option('Select a project',''),
    ...data.projects.map(({id,name,folder}) => {
      const duplicate = data.projects.some(item => item.id !== id && item.name === name);
      const option = new Option(duplicate ? folder : name,id);
      option.title = folder;
      return option;
    }));
  if (project) projectSelect.value = project.id;
  projectStatus.textContent = project?.folder ?? 'Create a project folder to get started.';
  for (const button of referenceButtons) button.disabled = !project;
  applyProjectFields(project);
  const projectKey = project?.id;
  const [ref,model] = project ? await Promise.all([referenceEndpoint,'/api/neo-import-glb']
    .map(endpoint=>fetch(endpoint).then(response=>response.json()))) : [null,null];
  if (project?.id !== projectKey) return;
  showReference(ref?.path ? ref : null);
  showImport(model?.path ? model : null,false);
  if (pendingImport && project) {
    const file = pendingImport;
    pendingImport = null;
    await uploadGlb(file);
  } else if (changed && project && !model?.path) {
    window.dispatchEvent(new CustomEvent('neo-project-selected',{detail:project.id}));
  }
}

async function chooseProject(selection) {
  projectPicker.disabled = projectSelect.disabled = true;
  try {
    const response = await fetch('/api/neo-project',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(selection)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (!data.canceled) await updateProject(data,true);
  } finally { projectPicker.disabled = projectSelect.disabled = false; }
}

projectPicker.addEventListener('click',async () => {
  try { await chooseProject({pick:true}); }
  catch(error) { projectStatus.textContent = error.message; }
});
projectSelect.addEventListener('change',async () => {
  if (!projectSelect.value) return;
  try { await chooseProject({id:projectSelect.value}); }
  catch(error) { projectStatus.textContent = error.message; }
});
fetch('/api/neo-project').then(response=>response.json()).then(data=>updateProject(data,Boolean(data.project)))
  .catch(error=>{projectStatus.textContent=error.message;});

for (const button of referenceButtons) button.addEventListener('click', () => {
  if (project) referenceFile.click();
  else window.switchTab('s0');
});
referenceFile.addEventListener('change', async () => {
  const file = referenceFile.files[0];
  if (!file || !project) return;
  const projectKey = project.id;
  referenceFile.value = '';
  for (const button of referenceButtons) button.disabled = true;
  window.switchTab('s0');
  referenceStatus.textContent = 'Saving reference…';
  try {
    const query = new URLSearchParams({name:file.name,project:projectKey});
    const response = await fetch(referenceEndpoint+'?'+query, { method:'POST', body:file });
    const ref = await response.json();
    if (!response.ok) throw new Error(ref.error);
    if (project?.id === projectKey) {
      applyProjectFields(project);
      showImport(null,false);
      showReference(ref);
    }
  } catch (error) {
    referenceStatus.textContent = error.message;
  } finally {
    for (const button of referenceButtons) button.disabled = !project;
  }
});

const exportMenu = document.querySelector('.neo-export');
const formats = exportMenu.querySelectorAll('[data-format]');
const exportStatus = document.getElementById('neo-export-status');
let exporting = false;
function updateExportButtons() {
  const enabled = /\.glb$/i.test(window.neoModel?.label ?? '') && !exporting;
  for (const button of formats) {
    button.disabled = !enabled || (button.dataset.format === 'glb-current' &&
      (!document.getElementById('clip-select').options.length ||
       !document.getElementById('anim-bar').classList.contains('show')));
  }
}
window.addEventListener('neo-model-loaded', updateExportButtons);
window.addEventListener('neo-clips-loaded', () => queueMicrotask(updateExportButtons));
updateExportButtons();

for (const button of formats) button.addEventListener('click', async () => {
  const model = window.neoModel;
  exporting = true;
  updateExportButtons();
  exportStatus.textContent = 'Preparing export…';
  try {
    const format = button.dataset.format;
    const params = new URLSearchParams({ format });
    const options = {};
    if (format === 'glb-current') {
      const clip = window.neoCurrentClip();
      if (!clip?.tracks.length) throw new Error('The selected clip has no tracks for this model.');
      const path = new URL(model.url,location.origin).pathname;
      params.set('model',decodeURIComponent(path.slice('/files/'.length)));
      options.method = 'POST';
      options.headers = {'Content-Type':'application/json'};
      options.body = JSON.stringify(clip);
    } else if (model.url.startsWith('blob:')) {
      params.set('name',model.label);
      options.method = 'POST';
      options.body = await fetch(model.url).then(response => response.blob());
    } else {
      const path = new URL(model.url,location.origin).pathname;
      params.set('model',decodeURIComponent(path.split('/files/')[1]));
    }
    const response = await fetch('/api/neo-export?'+params, options);
    if (!response.ok) throw new Error((await response.json()).error);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? (format === 'zip' ? 'model.zip' : 'model.glb');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),30000);
    exportStatus.textContent = '';
    exportMenu.open = false;
  } catch (error) {
    exportStatus.textContent = error.message;
  } finally {
    exporting = false;
    updateExportButtons();
  }
});

const animationInput = document.getElementById('anim-file-input');
const animationStatus = document.createElement('div');
animationStatus.id = 'neo-animation-status';
animationStatus.className = 'neo-animation-status';
animationStatus.hidden = true;
animationStatus.innerHTML = '<strong role="status"></strong><p></p><div class="neo-animation-meter" hidden><progress max="100" aria-label="Animation extraction progress"></progress><span></span></div>';
const animationTitle = animationStatus.querySelector('strong');
const animationDetail = animationStatus.querySelector('p');
const animationMeter = animationStatus.querySelector('.neo-animation-meter');
const animationProgress = animationMeter.querySelector('progress');
const animationPercent = animationMeter.querySelector('span');
document.querySelector('.vp-telemetry').before(animationStatus);

function showAnimationProgress(percent, message) {
  animationProgress.value = percent;
  animationPercent.textContent = percent+'%';
  animationDetail.textContent = message;
}

async function receiveJobResult(response, onProgress, incomplete) {
  if (!response.ok) throw new Error((await response.json()).error);
  let pending = '';
  let clip;
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    pending += chunk;
    let newline;
    while ((newline = pending.indexOf('\n')) !== -1) {
      const event = JSON.parse(pending.slice(0,newline));
      pending = pending.slice(newline+1);
      if (event.error) throw new Error(event.error);
      if (event.result) clip = event.result;
      onProgress(event);
    }
  }
  if (!clip) throw new Error(incomplete);
  return clip;
}

window.addEventListener('neo-fbx-animation-request', async ({detail:file}) => {
  if (animationInput.disabled) return;
  const target = window.neoModel;
  const path = target && new URL(target.url,location.origin).pathname;
  animationStatus.hidden = false;
  animationMeter.hidden = true;
  if (!path?.startsWith('/files/')) {
    animationTitle.textContent = 'Animation import unavailable';
    animationDetail.textContent = 'Load a rigged GLB before importing an FBX animation.';
    return;
  }
  animationInput.disabled = true;
  animationTitle.textContent = 'Animation Extraction in Progress';
  animationMeter.hidden = false;
  showAnimationProgress(0,'Opening '+file.name);
  try {
    const model = decodeURIComponent(path.slice('/files/'.length));
    const params = new URLSearchParams({model,name:file.name,progress:'1'});
    const response = await fetch('/api/neo-animation-fbx?'+params,{method:'POST',body:file});
    const result = await receiveJobResult(response, event => {
      if (Number.isFinite(event.percent)) showAnimationProgress(event.percent,event.message);
    }, 'The animation extraction ended before a clip was returned.');
    showAnimationProgress(98,'Loading animation in the viewport');
    const playing = window.neoModel === target && await window.neoPlayFbxClip(result.url,target);
    animationTitle.textContent = playing ? 'Playing '+result.name : 'Animation extracted';
    showAnimationProgress(100,playing ? 'Animation loaded in the viewport.' : 'Animation saved for the previous model.');
  } catch (error) {
    animationTitle.textContent = 'Animation extraction failed';
    animationDetail.textContent = error.message;
    animationMeter.hidden = true;
  } finally {
    animationInput.disabled = false;
  }
});

const faceForgeFile = document.getElementById('neo-faceforge-file');
const faceForgeRun = document.getElementById('neo-faceforge-run');
const faceForgeStatus = document.getElementById('neo-faceforge-status');
const faceForgeProgress = document.getElementById('neo-faceforge-progress');
const skinButton = document.getElementById('neo-skin-run');
const skinStatus = document.getElementById('neo-skin-status');
const skinInstall = document.getElementById('neo-skin-install');
const skinInstallStatus = document.getElementById('neo-skin-install-status');
const skinInstallProgress = document.getElementById('neo-skin-install-progress');
let skinReady = false;
let skinRunning = false;
let skinResult = '';

function updateSkinControls() {
  const url = window.neoModel?.url ?? '';
  const hasModel = project && url.startsWith('/files/projects/'+encodeURIComponent(project.id)+'/');
  skinButton.disabled = !skinReady || skinRunning || !hasModel;
  faceForgeFile.disabled = skinButton.disabled;
  faceForgeRun.disabled = faceForgeFile.disabled || !faceForgeFile.files.length;
  skinStatus.textContent = skinRunning ? (faceForgeProgress.hidden ? 'Recalculating skin weights locally…' : 'FaceForge workflow in progress.') :
    skinResult || (!skinReady ? 'Install SkinTokens in Settings.' :
      hasModel ? 'Uses the displayed model and saves a separate GLB in this project.' :
      'Load a rigged GLB from the active S0 project.');
}

let skinSetupPoll;
async function updateSkinSetup(install = false) {
  clearTimeout(skinSetupPoll);
  if (install) skinInstall.disabled = true;
  try {
    const response = await fetch('/api/neo-skintokens'+(install ? '/setup' : ''),{method:install ? 'POST' : 'GET'});
    const state = await response.json();
    if (!response.ok) throw new Error(state.error);
    skinReady = Boolean(state.ready);
    skinInstall.disabled = skinReady || state.installing;
    skinInstall.textContent = skinReady ? 'SkinTokens Installed' : state.error ? 'Retry Setup' : 'Install SkinTokens';
    skinInstallStatus.textContent = state.message || (skinReady ? 'Ready for S3 Skin Weights.' : 'Requires an NVIDIA GPU with CUDA.');
    skinInstallProgress.hidden = !state.installing;
    if (Number.isFinite(state.percent)) {
      skinInstallProgress.value = state.percent;
      skinInstallStatus.textContent += ' '+state.percent+'%';
    } else skinInstallProgress.removeAttribute('value');
    if (state.installing) skinSetupPoll = setTimeout(updateSkinSetup,2000);
  } catch (error) {
    skinInstall.disabled = skinReady;
    skinInstallStatus.textContent = error.message;
    skinInstallProgress.hidden = true;
  }
  updateSkinControls();
}
skinInstall.addEventListener('click',() => updateSkinSetup(true));
void updateSkinSetup();
window.addEventListener('neo-model-loaded', updateSkinControls);

skinButton.addEventListener('click', async () => {
  const target = window.neoModel;
  const path = new URL(target.url,location.origin).pathname;
  const params = new URLSearchParams({model:decodeURIComponent(path.slice('/files/'.length))});
  skinRunning = true;
  skinResult = '';
  updateSkinControls();
  try {
    const response = await fetch('/api/neo-skintokens?'+params,{method:'POST'});
    const candidate = await response.json();
    if (!response.ok) throw new Error(candidate.error);
    skinResult = 'Saved the reweighted GLB in the project output folder.';
    if (window.neoModel === target) {
      document.getElementById('s4-in').value = candidate.file;
      window.dispatchEvent(new CustomEvent('neo-glb-imported',{detail:{path:candidate.name}}));
    }
  } catch (error) {
    skinResult = error.message;
  } finally {
    skinRunning = false;
    updateSkinControls();
  }
});

faceForgeFile.addEventListener('change', updateSkinControls);
faceForgeRun.addEventListener('click', async () => {
  const target = window.neoModel;
  const path = new URL(target.url,location.origin).pathname;
  const params = new URLSearchParams({model:decodeURIComponent(path.slice('/files/'.length))});
  const poses = faceForgeFile.files[0];
  skinRunning = true;
  skinResult = '';
  faceForgeProgress.hidden = false;
  updateSkinControls();
  try {
    const response = await fetch('/api/neo-faceforge?'+params,{method:'POST',body:poses});
    const result = await receiveJobResult(response,event => {
      if (event.message) faceForgeStatus.textContent = event.message+'…';
    },'FaceForge and SkinTokens did not return a GLB.');
    faceForgeStatus.textContent = 'Saved the baked shapes and weighted GLB in the project output folder.';
    if (window.neoModel === target) {
      document.getElementById('s4-in').value = result.file;
      window.dispatchEvent(new CustomEvent('neo-glb-imported',{detail:{path:result.name}}));
    }
  } catch (error) {
    faceForgeStatus.textContent = error.message;
  } finally {
    faceForgeProgress.hidden = true;
    skinRunning = false;
    updateSkinControls();
  }
});

const faceTargets = document.getElementById('neo-face-targets');
window.addEventListener('neo-model-loaded', () => {
  const targets = new Map();
  if (window.neoModel) window.neoFaceRoot?.traverse(object => {
    if (object.userData.isWireOverlay || object.userData.isSocketGizmo) return;
    for (const [name,index] of Object.entries(object.morphTargetDictionary ?? {})) {
      if (!object.morphTargetInfluences) continue;
      if (!targets.has(name)) targets.set(name,[]);
      targets.get(name).push({object,index});
    }
  });
  faceTargets.replaceChildren();
  if (!targets.size) {
    faceTargets.textContent = 'The displayed model has no morph targets.';
    return;
  }
  const priority = name => /jaw.?open|mouth.?corner|tongue.?out/i.test(name) ? 0 : 1;
  for (const [name,bindings] of [...targets].sort(([a],[b]) => priority(a)-priority(b) || a.localeCompare(b))) {
    const label = document.createElement('label');
    label.textContent = name;
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '1';
    slider.step = '0.01';
    slider.value = bindings[0].object.morphTargetInfluences[bindings[0].index];
    slider.addEventListener('input', () => {
      for (const {object,index} of bindings) object.morphTargetInfluences[index] = Number(slider.value);
    });
    label.append(slider);
    faceTargets.append(label);
  }
});

const anyMoveSetup = document.getElementById('neo-anymove-setup');
const anyMoveSetupStatus = document.getElementById('neo-anymove-setup-status');
const anyMoveSetupProgress = document.getElementById('neo-anymove-setup-progress');
const anyMoveDemo = document.getElementById('neo-anymove-demo');
const anyMoveVideo = document.getElementById('neo-anymove-video');
const anyMoveStatus = document.getElementById('neo-anymove-status');
const anyMoveProgress = document.getElementById('neo-anymove-progress');
let anyMoveState = {};
let anyMovePoll;
let openAnyMoveResult = false;

function updateAnyMoveControls() {
  const {ready,running,message,mode,error} = anyMoveState;
  const installing = mode === 'setup' && running;
  anyMoveSetup.disabled = ready === undefined || ready || running;
  anyMoveDemo.disabled = anyMoveVideo.disabled = !ready || running || !project;
  anyMoveSetup.textContent = ready ? 'AnyMove Installed' : error && mode === 'setup' ? 'Retry AnyMove Setup' : 'Install AnyMove';
  anyMoveSetupProgress.hidden = !installing;
  anyMoveSetupStatus.textContent = (mode === 'setup' && message) ||
    (ready === undefined ? 'Checking installation…' : ready ? 'AnyMove is ready.' : 'Install the local AnyMove tools and Dragon assets.');
  anyMoveProgress.hidden = !running || installing;
  anyMoveStatus.textContent = (mode !== 'setup' && message) || (ready
    ? project ? 'Ready to capture the Dragon motion locally.' : 'Open an S0 project to save animations.'
    : 'Install AnyMove in Settings.');
}

async function updateAnyMove(mode, file) {
  clearTimeout(anyMovePoll);
  if (mode) {
    openAnyMoveResult = mode !== 'setup';
    anyMoveState = {...anyMoveState,mode,running:true,message:'Starting AnyMove…'};
    updateAnyMoveControls();
  }
  try {
    const response = await fetch('/api/neo-anymove'+(mode ? '?mode='+mode : ''),
      {method:mode ? 'POST' : 'GET',body:file});
    const state = await response.json();
    if (!response.ok) throw new Error(state.error);
    anyMoveState = state;
    if (state.result && openAnyMoveResult) {
      openAnyMoveResult = false;
      window.dispatchEvent(new CustomEvent('neo-glb-imported',{detail:{path:state.result.id}}));
    }
    if (state.running) anyMovePoll = setTimeout(updateAnyMove,1800);
  } catch(error) {
    anyMoveState = {...anyMoveState,ready:anyMoveState.ready ?? false,running:false,error:true,
      mode:mode ?? anyMoveState.mode ?? 'setup',message:error.message};
  }
  updateAnyMoveControls();
}

anyMoveSetup.addEventListener('click',()=>updateAnyMove('setup'));
anyMoveDemo.addEventListener('click',()=>updateAnyMove('demo'));
anyMoveVideo.addEventListener('change',()=>{
  const file = anyMoveVideo.files?.[0];
  if (file) void updateAnyMove('video',file);
  anyMoveVideo.value = '';
});
void updateAnyMove();

const repairSource = document.getElementById('neo-repair-source');
const repairStatus = document.getElementById('neo-repair-status');
const repairClip = document.getElementById('neo-repair-clip');
const repairButtons = [...document.querySelectorAll('#pane-s5 button[onclick*="runStage5"]')];
const clipSelector = document.getElementById('clip-select');
let repairing = false;

function updateRepairClip() {
  const selected = document.getElementById('anim-bar').classList.contains('show') &&
    clipSelector.selectedOptions[0]?.textContent;
  repairClip.textContent = selected ? 'Selected viewport clip: '+selected : 'Load an animation to begin.';
  repairButtons.forEach(button => { button.disabled = !selected || repairing; });
  repairSource.disabled = !window.neoModel || repairing;
}

async function updateRepairSources() {
  const selectedProject = project;
  try {
    const response = await fetch('/api/assets');
    const {anims} = await response.json();
    if (selectedProject !== project) return;
    const prefix = 'projects/'+project?.id+'/';
    repairSource.replaceChildren(new Option('Select a saved clip',''),...anims
      .filter(item=>item.name.startsWith(prefix))
      .map(item=>new Option(item.name.split('/').at(-1),item.url)));
  } catch (error) { repairStatus.textContent = error.message; }
}

window.addEventListener('neo-model-loaded',updateRepairClip);
window.addEventListener('neo-clips-loaded',()=>{
  queueMicrotask(updateRepairClip);
  void updateRepairSources();
});
clipSelector.addEventListener('change',updateRepairClip);
updateRepairClip();

repairSource.addEventListener('change',async () => {
  const target = window.neoModel;
  if (!target || !repairSource.value) return;
  repairing = true;
  updateRepairClip();
  try {
    const loaded = await window.neoPlayFbxClip(repairSource.value,target);
    repairStatus.textContent = loaded ? '' : 'The displayed model changed.';
  } catch(error) { repairStatus.textContent = error.message; }
  finally {
    repairing = false;
    updateRepairClip();
  }
});

window.runStage5 = async action => {
  if (repairing) return;
  const target = window.neoModel;
  const clip = window.neoCurrentClip();
  const path = target && new URL(target.url,location.origin).pathname;
  if (!clip?.tracks.length || !path?.startsWith('/files/')) {
    repairStatus.textContent = 'Load a rigged GLB and select an animation clip first.';
    return;
  }
  const operation = action === 'motion-in-place' ? 'in-place' : 'strip-fingers';
  const apply = document.getElementById('s5-yes').checked;
  repairing = true;
  updateRepairClip();
  repairStatus.textContent = apply ? 'Saving repaired GLB…' : 'Checking selected clip…';
  try {
    const model = decodeURIComponent(path.slice('/files/'.length));
    const response = await fetch('/api/neo-motion-repair',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,clip,operation,apply})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    repairStatus.textContent = result.id ? 'Saved a repaired GLB in the project output folder.' :
      result.changed ? 'Dry run: '+result.changed+' animation '+(result.changed === 1 ? 'track' : 'tracks')+' would change.' :
        'The selected clip has no matching tracks to repair.';
    if (result.id && window.neoModel === target) {
      window.dispatchEvent(new CustomEvent('neo-glb-imported',{detail:{path:result.id}}));
    }
  } catch (error) {
    repairStatus.textContent = error.message;
  } finally {
    repairing = false;
    updateRepairClip();
  }
};

function renderConversation(conversation) {
  const log = document.getElementById('neo-chat-log');
  log.replaceChildren(...conversation.messages.map(({role,text}) => {
    const message = document.createElement('p');
    const label = document.createElement('strong');
    label.textContent = role;
    message.append(label, document.createTextNode(text));
    return message;
  }));
  log.scrollTop = log.scrollHeight;
  submit.disabled = conversation.busy;
  status.textContent = conversation.busy ? 'Waiting for a reply…' : '';
}
input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  const active = providers.find(provider => provider.id === selected);
  const conversation = conversations.get(selected);
  const question = input.value.trim();
  if (/^start\s+process[.!]?$/i.test(question)) {
    input.value = '';
    openProcess();
    return;
  }
  if (!active || conversation.busy || !question) return;
  conversation.busy = true;
  conversation.draft = '';
  input.value = '';
  conversation.messages.push({role:'You',text:question});
  renderConversation(conversation);
  try {
    const response = await fetch('/api/neo-chat', {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ provider:active.id, question, history:conversation.history.slice(-6), model:document.getElementById('st-name')?.textContent, reference:Boolean(reference) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    conversation.messages.push({role:active.label,text:data.answer});
    conversation.history.push({question,answer:data.answer});
  } catch (error) {
    conversation.messages.push({role:'Error',text:error.message});
    if (selected === active.id && !input.value) input.value = question;
    else if (!conversation.draft) conversation.draft = question;
  } finally {
    conversation.busy = false;
    if (selected === active.id) {
      renderConversation(conversation);
      input.focus();
    }
  }
});

const dependencyInstall = document.getElementById('neo-dependency-install');
const dependencyStatus = document.getElementById('neo-dependency-status');
const dependencyTools = document.getElementById('neo-dependency-tools');
const dependencyProgress = document.getElementById('neo-dependency-progress');

async function updateLocalDependencies(install = false, tool, refreshDoctor = false) {
  dependencyInstall.disabled = true;
  try {
    const response = await fetch('/api/neo-local-dependencies' + (tool ? '?tool=' + encodeURIComponent(tool) : ''),{method:install ? 'POST' : 'GET'});
    const state = await response.json();
    if (!response.ok) throw new Error(state.error);
    dependencyTools.replaceChildren(...state.tools.map(({name,ready})=>{
      const item = document.createElement('li');
      item.textContent = name + (ready ? ' · Installed locally' : ' · Setup needed');
      return item;
    }));
    const ready = state.tools.every(tool=>tool.ready);
    dependencyInstall.disabled = ready || state.running;
    dependencyInstall.textContent = ready ? 'Local Dependencies Installed' :
      state.error ? 'Retry Local Setup' : 'Install Local Dependencies';
    dependencyStatus.textContent = state.message || (ready ? 'The pipeline uses the local tools.' : 'Install the tools with one click.');
    dependencyProgress.hidden = !state.running;
    if (state.percent === undefined) dependencyProgress.removeAttribute('value');
    else dependencyProgress.value = state.percent;
    if (state.running) setTimeout(()=>updateLocalDependencies(false,undefined,refreshDoctor),1200);
    else if (refreshDoctor) await window.loadDoctor();
  } catch(error) {
    dependencyProgress.hidden = true;
    dependencyStatus.textContent = error.message;
    dependencyInstall.disabled = false;
  }
}
window.neoInstallLocalTool = tool => {
  dependencyStatus.scrollIntoView({block:'nearest'});
  return updateLocalDependencies(true,tool,true);
};
dependencyInstall.addEventListener('click',()=>updateLocalDependencies(true));
void updateLocalDependencies();
