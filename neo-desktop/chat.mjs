import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { resolveGeminiEntry } from '../lib/config.mjs';

export const chatJobs = new Set();

const labels = { codex:'Codex', claude:'Claude', gemini:'Gemini' };
const npmEntries = {
  codex:['@openai','codex','bin','codex.js'],
  claude:['@anthropic-ai','claude-code','cli.js']
};
const where = join(process.env.SystemRoot,'System32','where.exe');
const credentials = /^(OPENAI_API_KEY|AZURE_OPENAI_API_KEY|CODEX_API_KEY|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_GENAI_USE_VERTEXAI)$/i;
const subscriptionEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !credentials.test(key)));

function check(binary, args, env, cwd) {
  return new Promise(resolve => execFile(binary,args,{env,cwd,timeout:5000,windowsHide:true},
    (error,stdout,stderr) => resolve({ ok:!error, stdout, stderr })));
}

function config(path) {
  try { return JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')); }
  catch { return {}; }
}

async function locate(id,env,cwd) {
  if (id === 'gemini') {
    const script = resolveGeminiEntry();
    if (script) return { binary:process.execPath, prefix:[script] };
  }
  const { stdout } = await check(where,[id],env,cwd);
  for (const file of stdout.trim().split(/\r?\n/)) {
    if (/\.exe$/i.test(file) && existsSync(file)) return { binary:file, prefix:[] };
    if (!/\.cmd$/i.test(file) || !npmEntries[id]) continue;
    const script = join(dirname(file),'node_modules',...npmEntries[id]);
    if (existsSync(script)) return { binary:process.execPath, prefix:[script] };
  }
  return null;
}

async function provider(id,cwd) {
  const env = subscriptionEnv();
  const executable = await locate(id,env,cwd);
  if (!executable) return null;
  let connected;
  if (id === 'gemini') {
    const home = join(env.GEMINI_CLI_HOME || homedir(),'.gemini');
    const settings = config(join(home,'settings.json'));
    const method = settings.security?.auth?.selectedType ?? settings.selectedAuthType;
    const account = config(join(home,'google_accounts.json'));
    connected = /^oauth-(personal|workspace)$/.test(method ?? '') &&
      (existsSync(join(home,'oauth_creds.json')) || Boolean(account.active));
    if (connected) env.GEMINI_DEFAULT_AUTH_TYPE = method;
  } else {
    const args = id === 'codex' ? ['login','status'] : ['auth','status','--json'];
    const { ok, stdout, stderr } = await check(executable.binary,[...executable.prefix,...args],env,cwd);
    if (id === 'codex') connected = ok && (stdout+'\n'+stderr).includes('Logged in using ChatGPT');
    else {
      try {
        const auth = JSON.parse(stdout);
        connected = ok && auth.loggedIn === true && auth.apiProvider === 'firstParty' &&
          !/api.?key/i.test(auth.authMethod ?? '');
      } catch { connected = false; }
    }
  }
  return connected ? { ...executable, env, id, label:labels[id] } : null;
}

export async function chatProviders(cwd) {
  const available = await Promise.all(Object.keys(labels).map(id => provider(id,cwd)));
  return available.filter(Boolean).map(({id,label}) => ({id,label}));
}

function command(id,prompt,reference,cwd) {
  if (id === 'codex') return {
    args:['--ask-for-approval','never','exec','--ignore-user-config','--disable','plugins','--sandbox','read-only',
      '--skip-git-repo-check','--ephemeral','--json', ...(reference ? ['--image',reference,'--'] : []),'-'],
    input:prompt
  };
  if (id === 'claude') {
    const ext = reference?.split('.').pop();
    const mime = ext === 'jpg' ? 'image/jpeg' : 'image/'+ext;
    const content = [{type:'text',text:prompt}];
    if (reference) content.push({type:'image',source:{type:'base64',media_type:mime,data:readFileSync(reference).toString('base64')}});
    return {
      args:['--print','--tools','','--strict-mcp-config','--mcp-config','{"mcpServers":{}}',
        '--setting-sources','','--disable-slash-commands','--no-session-persistence','--input-format','stream-json','--output-format','json'],
      input:JSON.stringify({type:'user',message:{role:'user',content}})+'\n'
    };
  }
  const include = reference ? ['--include-directories',dirname(reference)] : [];
  const attachment = reference ? '\nReference: @'+relative(cwd,reference).replace(/\\/g,'/').replace(/ /g,'\\ ') : '';
  return {
    args:['--output-format','json','--approval-mode','plan','--extensions','none',
      '--allowed-mcp-server-names','neo3d-no-mcp',...include],
    input:prompt+attachment
  };
}

function answer(id,output) {
  if (id === 'codex') {
    let result;
    for (const line of output.split('\n')) {
      try {
        const event = JSON.parse(line);
        if (event.type === 'item.completed' && event.item?.type === 'agent_message') result = event.item.text;
      } catch { }
    }
    return result;
  }
  const result = JSON.parse(output.trim());
  return id === 'claude' ? (!result.is_error && result.result) : result.response;
}

export function askChat(body,cwd,reference) {
  const id = body?.provider ?? 'codex';
  if (!Object.hasOwn(labels,id)) throw new Error('Unknown chat provider.');
  const question = String(body?.question ?? '').trim();
  if (!question || question.length > 4000) throw new Error('Enter a question of up to 4,000 characters.');
  const context = Array.isArray(body.history) ? body.history.slice(-6).map(item =>
    [String(item?.question ?? '').slice(0,4000), String(item?.answer ?? '').slice(0,4000)]) : [];
  const prompt = [
    'You are the N30BUILD3R chat assistant. Reply in the language the user writes in.',
    'This is a read-only advisory chat. Do not use tools or perform file, terminal, network, or generation actions.',
    'Current model: '+String(body.model ?? '').slice(0,300),
    'Conversation history (question, answer): '+JSON.stringify(context),
    'New question: '+question
  ].join('\n');
  const job = (async () => {
    const target = await provider(id,cwd);
    if (!target && id === 'gemini') {
      throw new Error('Gemini CLI requires a supported organization login. Personal Google accounts use Antigravity CLI.');
    }
    if (!target) throw new Error('Sign in to '+labels[id]+' in its CLI.');
    const { args,input } = command(id,prompt,reference,cwd);
    return new Promise((resolve,reject) => {
      const child = spawn(target.binary,[...target.prefix,...args], {
        cwd,env:target.env,windowsHide:true,stdio:['pipe','pipe','ignore']
      });
      let output = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk => { output += chunk; });
      child.once('error',reject);
      child.stdin.on('error',() => {});
      child.stdin.end(input);
      child.once('close',code => {
        if (code === 0) {
          try {
            const text = answer(id,output);
            if (typeof text === 'string' && text.trim()) return resolve(text);
          } catch { }
        }
        reject(new Error(labels[id]+' did not return a reply. Check your sign-in, connection, and usage allowance.'));
      });
    });
  })();
  chatJobs.add(job);
  job.then(() => chatJobs.delete(job), () => chatJobs.delete(job));
  return job;
}
