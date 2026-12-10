const {existsSync} = require('node:fs');
const {delimiter, dirname, join, resolve} = require('node:path');

const runtime = resolve(__dirname,'../../runtime');
const blender = join(runtime,'blender-5.2.5','blender.exe');
const git = join(runtime,'mingit-2.56.1.2','cmd','git.exe');
const managedPython = join(runtime,'pipeline-python','Scripts','python.exe');
const bundledPython = join(runtime,'python-embedded','python.exe');
const bundledPythonReady = existsSync(bundledPython) && existsSync(join(dirname(bundledPython),'neo-ready'));
const python = bundledPythonReady ? bundledPython : managedPython;

function activate() {
  const agentPrefix = join(runtime,'agents');
  const npm = join(runtime,'npm','bin','npm-cli.js');
  if (existsSync(npm)) {
    process.env.N30_PORTABLE_NPM = npm;
    process.env.N30_PORTABLE_AGENT_PREFIX = agentPrefix;
  }
  const local = [git,python,blender].filter(file=>existsSync(file)).map(file=>dirname(file));
  process.env.PATH = [...new Set([...local,agentPrefix,...(process.env.PATH ?? '').split(delimiter)])].join(delimiter);
  if (existsSync(blender)) {
    process.env.BLENDER_BIN = blender;
    process.env.BLENDER_USER_RESOURCES = join(runtime,'blender-user');
  }
  if (existsSync(python)) process.env.CHARPIPE_PYTHON = python;
}

module.exports = {runtime,blender,git,python,bundledPythonReady,activate};
