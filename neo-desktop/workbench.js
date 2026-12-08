const topbar = document.querySelector('.topbar');
const tabs = document.querySelector('.tabs');
if (topbar && tabs) topbar.prepend(tabs);

const logs = document.getElementById('console-body');
const chat = document.getElementById('neo-chat');
const buttons = document.querySelectorAll('[data-dock]');
let history = [];
let busy = false;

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
      body:JSON.stringify({ question, history:history.slice(-6), model:document.getElementById('st-name')?.textContent })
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
