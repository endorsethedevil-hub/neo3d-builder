const { app, BrowserWindow, dialog, shell, session } = require('electron');
const { spawn, fork, execFileSync } = require('node:child_process');
const { mkdirSync, appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync, renameSync, rmSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { title, version } = require('./version.json');

const local = require('./local-runtime.cjs');
local.activate();

const root = path.resolve(__dirname, '../..');
const repo = path.join(root, 'pipeline');
const data = path.join(root, 'data');
const node = path.join(root, 'runtime', 'node.exe');
const iconPath = path.join(root, 'desktop', 'N30.ico');
const icon = existsSync(iconPath) ? iconPath : undefined;
const log = path.join(data, 'desktop.log');
const updating = process.argv.includes('--update');
let backend;
let window;
let closing = false;
let finished = false;

mkdirSync(data, { recursive: true });
app.setName('N30BUILD3R');
app.commandLine.appendSwitch('lang','en-US');
app.setPath('userData', data);
app.setPath('sessionData', data);
app.setAppUserModelId(version.includes('-beta.') ? 'NEOCRONOMICON.N30Build.Beta' : 'NEOCRONOMICON.N30Build');

function record(message) {
  appendFileSync(log, `${new Date().toISOString()} ${message}\n`);
}

function fail(error) {
  record(error.message);
  dialog.showErrorBox('N30BUILD3R', error.message + '\n\nLog: ' + log);
  app.quit();
}

function find(command) {
  try {
    return execFileSync(path.join(process.env.SystemRoot, 'System32', 'where.exe'), [command], {
      encoding: 'utf8', windowsHide: true
    }).split(/\r?\n/).find(file => file && existsSync(file));
  } catch {
    return undefined;
  }
}

function run(binary, args, env = process.env, cwd = repo) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd, env, windowsHide: true });
    child.stdout.on('data', chunk => record(chunk.toString()));
    child.stderr.on('data', chunk => record(chunk.toString()));
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`${path.basename(binary)} exited with code ${code}`)));
  });
}

async function update() {
  const git = existsSync(local.git) ? local.git : find('git.exe');
  if (!git) throw new Error('Git for Windows was not found.');
  const gitOutput = (...args) => execFileSync(git, args, { cwd: repo, windowsHide: true });
  if (gitOutput('status', '--porcelain', '--untracked-files=no').length) {
    throw new Error('Tracked pipeline files have local changes. The update was skipped.');
  }
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const remote = gitOutput('for-each-ref', '--format=%(upstream:remotename)', 'refs/heads/' + gitOutput('branch', '--show-current').toString().trim()).toString().trim();
  if (!remote) throw new Error('No GitHub update branch is configured.');
  await run(git, ['-c', 'credential.interactive=never', '-c', 'http.lowSpeedLimit=100', '-c', 'http.lowSpeedTime=8', 'fetch', remote], env);
  const target = gitOutput('rev-parse', '@{upstream}').toString().trim();
  if (target === gitOutput('rev-parse', 'HEAD').toString().trim() && existsSync(path.join(repo,'node_modules','three'))) {
    record('GitHub: current version ' + target);
    return false;
  }
  await run(git, ['merge-base', '--is-ancestor', 'HEAD', target], env);
  const staging = mkdtempSync(path.join(root, '.update-'));
  const installed = path.join(repo, 'node_modules');
  const previous = path.join(staging, 'previous-dependencies');
  let applied = false;
  try {
    for (const file of ['package.json', 'package-lock.json']) {
      writeFileSync(path.join(staging, file), gitOutput('show', target + ':' + file));
    }
    await run(node, [path.join(root, 'runtime', 'npm', 'bin', 'npm-cli.js'), 'ci', '--cache', path.join(root, 'npm-cache')], process.env, staging);
    if (existsSync(installed)) renameSync(installed, previous);
    try {
      renameSync(path.join(staging, 'node_modules'), installed);
      await run(git, ['merge', '--ff-only', '--no-overwrite-ignore', target], env);
      applied = true;
    } catch (error) {
      if (existsSync(installed)) renameSync(installed, path.join(staging, 'node_modules'));
      if (existsSync(previous)) renameSync(previous, installed);
      throw error;
    }
  } finally {
    if (path.dirname(path.resolve(staging)) === root && (applied || !existsSync(previous))) {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  record('Pipeline update complete at ' + target);
  return true;
}

async function start() {
  const token = randomBytes(32).toString('hex');
  const env = { ...process.env, PATH: path.dirname(node) + path.delimiter + process.env.PATH, N30_SESSION_TOKEN: token };
  const git = existsSync(local.git) ? local.git : find('git.exe');
  const hostNode = find('node.exe');
  record(`Tools: Git ${git || 'unavailable'}; system Node ${hostNode || 'unavailable'}; bundled Node active.`);
  const child = fork(path.join(__dirname, 'backend.mjs'), [], {
    cwd: repo, execPath: node, env, silent: true, windowsHide: true
  });
  backend = child;
  child.stdout.resume();
  child.stderr.on('data', chunk => record(chunk.toString()));
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Studio startup timed out.')), 20000);
    child.once('message', message => { clearTimeout(timer); resolve(message.port); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => {
      clearTimeout(timer);
      backend = undefined;
      record(`Studio exited (${code}).`);
      if (closing) { finished = true; app.quit(); }
      else if (window) fail(new Error(`Studio exited (${code}).`));
      else reject(new Error(`Studio exited (${code}).`));
    });
  });
  if (closing) return;
  const origin = `http://127.0.0.1:${port}`;
  child.on('message', async message => {
    if (message?.type === 'open-codex-login') {
      if (!find('codex.cmd') && !find('codex.exe')) {
        dialog.showErrorBox(title,'Install Codex CLI before signing in.');
        return;
      }
      const command = path.join(process.env.SystemRoot,'System32','cmd.exe');
      const terminal = spawn(command,['/d','/k','codex login'],{cwd:root,detached:true,stdio:'ignore',windowsHide:false});
      terminal.once('error',error => dialog.showErrorBox(title,error.message));
      terminal.unref();
      return;
    }
    if (message?.type !== 'pick-project-folder' || !window || window.isDestroyed()) return;
    const reply = {type:'project-folder-result',id:message.id};
    try {
      const projects = path.join(root,'projects');
      mkdirSync(projects,{recursive:true});
      const {canceled,filePaths} = await dialog.showOpenDialog(window,{
        title:'Choose or create a project folder',
        defaultPath:message.defaultPath || projects,
        buttonLabel:'Use This Folder',
        properties:['openDirectory','createDirectory']
      });
      reply.folder = canceled ? null : filePaths[0];
    } catch (error) {
      reply.error = error.message;
    }
    if (child.connected) child.send(reply);
  });
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(origin + '/') && !details.url.startsWith('blob:') && !details.url.startsWith('data:') });
  });
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [origin + '/*'] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, 'X-N30-Session': token } });
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.on('will-download', (_event, item) => {
    if (!item.getURL().startsWith('blob:' + origin + '/')) return;
    let target = root;
    try {
      const saved = JSON.parse(readFileSync(path.join(data,'project.json'),'utf8'));
      const candidate = saved.folder ?? path.join(root,'projects',saved.name);
      const project = realpathSync(candidate);
      const checkout = realpathSync(repo);
      const intoCheckout = path.relative(checkout,project);
      const fromProject = path.relative(project,checkout);
      const outside = value => value === '..' || value.startsWith('..'+path.sep) || path.isAbsolute(value);
      if (outside(intoCheckout) && outside(fromProject)) target = project;
    } catch { }
    const exports = path.join(target,'exports');
    mkdirSync(exports,{recursive:true});
    item.setSaveDialogOptions({ defaultPath:path.join(exports,path.basename(item.getFilename())) });
  });
  window = new BrowserWindow({
    title, icon, width: 1440, height: 900, minWidth: 850, minHeight: 540,
    backgroundColor: '#1b1e21', show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  window.removeMenu();
  window.on('page-title-updated', event => event.preventDefault());
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(origin + '/')) event.preventDefault(); });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.on('ready-to-show', () => window.show());
  window.webContents.on('did-fail-load', (_event, code, message) => record(`Renderer load: ${code} ${message}`));
  await window.loadURL(origin + '/neo/renderer/');
  record(`Studio loaded at ${origin}; GPU features ${JSON.stringify(app.getGPUFeatureStatus())}`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (updating) return;
    if (argv.includes('--stop')) app.quit();
    else if (argv.includes('--update')) dialog.showMessageBoxSync({ message: 'Close N30BUILD3R, then run UPDATE.cmd again.' });
    else if (window) { window.restore(); window.focus(); }
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    if (!backend || finished) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    if (window && !window.isDestroyed()) window.hide();
    if (backend.connected) backend.send('shutdown');
  });

  app.whenReady().then(async () => {
    if (process.argv.includes('--stop')) return app.quit();
    if (updating) {
      const changed = await update();
      dialog.showMessageBoxSync({ type:'info', title:'N30BUILD3R', message:changed ? 'Update installed.' : 'The app is up to date.' });
      return app.quit();
    }
    if (!process.argv.includes('--skip-update')) {
      try {
        if (await update()) {
          app.relaunch({ args:[...process.argv.slice(1), '--skip-update'] });
          return app.quit();
        }
      } catch (error) {
        record('Automatic update skipped: ' + error.message);
      }
    }
    return start();
  }).catch(fail);
}
