const topbar = document.querySelector('.topbar');
const tabs = document.querySelector('.tabs');
if (topbar && tabs) topbar.prepend(tabs);

const logs = document.getElementById('console-body');
const chat = document.getElementById('neo-chat');
const buttons = document.querySelectorAll('[data-dock]');
let history = [];
let busy = false;
let reference = null;

function selectDock(name) {
  chat.hidden = name !== 'chat';
  logs.hidden = name !== 'jobs';
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.dock === name));
}
for (const button of buttons) button.addEventListener('click', () => selectDock(button.dataset.dock));
const stop = document.getElementById('btn-stop');
new MutationObserver(() => {
  if (stop.style.display !== 'none') selectDock('jobs');
}).observe(stop, { attributes: true, attributeFilter: ['style'] });
selectDock('chat');

const referenceFile = document.getElementById('neo-reference-file');
const referencePreview = document.getElementById('neo-reference-preview');
const referenceStatus = document.getElementById('neo-reference-status');
const referenceButtons = document.querySelectorAll('[data-reference-picker]');
const referenceEndpoint = '/api/neo-reference';
window.switchTab('s0');

function showReference(ref) {
  reference = ref;
  document.body.classList.toggle('neo-has-reference',Boolean(ref));
  if (!ref) return;
  referencePreview.src = '/files/' + ref.path;
  referencePreview.hidden = false;
  referenceStatus.textContent = ref.name;
  document.getElementById('s1-ref').value = ref.path;
  chat.querySelector('[data-reference-picker]').title = 'Aktive Referenz: ' + ref.name;
}

for (const button of referenceButtons) button.addEventListener('click', () => referenceFile.click());
fetch(referenceEndpoint).then(response => response.json()).then(ref => {
  if (ref?.path && !reference) showReference(ref);
}).catch(() => {});
referenceFile.addEventListener('change', async () => {
  const file = referenceFile.files[0];
  if (!file) return;
  referenceFile.value = '';
  for (const button of referenceButtons) button.disabled = true;
  window.switchTab('s0');
  referenceStatus.textContent = 'Speichere Referenz …';
  try {
    const response = await fetch(referenceEndpoint+'?name='+encodeURIComponent(file.name), { method:'POST', body:file });
    const ref = await response.json();
    if (!response.ok) throw new Error(ref.error);
    showReference(ref);
  } catch (error) {
    referenceStatus.textContent = error.message;
  } finally {
    for (const button of referenceButtons) button.disabled = false;
  }
});

const exportMenu = document.querySelector('.neo-export');
const formats = exportMenu.querySelectorAll('[data-format]');
const exportStatus = document.getElementById('neo-export-status');
let exporting = false;
function updateExportButtons() {
  const enabled = /\.glb$/i.test(window.neoModel?.label ?? '') && !exporting;
  for (const button of formats) button.disabled = !enabled;
}
window.addEventListener('neo-model-loaded', updateExportButtons);
updateExportButtons();

for (const button of formats) button.addEventListener('click', async () => {
  const model = window.neoModel;
  exporting = true;
  updateExportButtons();
  exportStatus.textContent = 'Export wird erstellt …';
  try {
    const format = button.dataset.format;
    const params = new URLSearchParams({ format });
    const options = {};
    if (model.url.startsWith('blob:')) {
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
    link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'model.'+format;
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

function append(role, text) {
  const log = document.getElementById('neo-chat-log');
  const message = document.createElement('p');
  const label = document.createElement('strong');
  label.textContent = role;
  message.append(label, document.createTextNode(text));
  log.append(message);
  log.scrollTop = log.scrollHeight;
}
const form = chat.querySelector('form');
const input = form.querySelector('textarea');
const submit = form.querySelector('button');
const status = chat.querySelector('[role="status"]');
input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  const question = input.value.trim();
  if (busy || !question) return;
  busy = true;
  submit.disabled = true;
  input.value = '';
  status.textContent = 'Codex arbeitet …';
  append('Du', question);
  try {
    const response = await fetch('/api/neo-chat', {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ question, history:history.slice(-6), model:document.getElementById('st-name')?.textContent, reference:Boolean(reference) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    append('Codex', data.answer);
    history.push({ question, answer:data.answer });
    status.textContent = '';
  } catch (error) {
    append('Fehler', error.message);
    input.value = question;
    status.textContent = '';
  } finally {
    busy = false;
    submit.disabled = false;
    input.focus();
  }
});
