import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const chatJobs = new Set();

export function askCodex(body, cwd, reference) {
  const question = String(body?.question ?? '').trim();
  if (!question || question.length > 4000) throw new Error('Bitte gib eine Frage mit maximal 4.000 Zeichen ein.');
  if (chatJobs.size) throw new Error('Codex beantwortet gerade eine andere Frage.');
  const where = join(process.env.SystemRoot, 'System32', 'where.exe');
  const codex = execFileSync(where, ['codex.exe'], { encoding:'utf8', windowsHide:true }).trim().split(/\r?\n/)[0];
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(OPENAI_API_KEY|AZURE_OPENAI_API_KEY|CODEX_API_KEY)$/i.test(key)));
  const auth = spawnSync(codex, ['login','status'], { encoding:'utf8', windowsHide:true, env, cwd });
  if (auth.status !== 0 || !`${auth.stdout}\n${auth.stderr}`.includes('Logged in using ChatGPT')) {
    throw new Error('Bitte melde Codex CLI mit ChatGPT an.');
  }
  const context = Array.isArray(body.history) ? body.history.slice(-6).map(item =>
    [String(item?.question ?? '').slice(0,4000), String(item?.answer ?? '').slice(0,4000)]) : [];
  const prompt = [
    'Du bist Chat-Assistent in Neo3D Builder. Antworte in der Sprache des Benutzers.',
    'Das ist ein beratender Nur-Lese-Chat. Nutze keine Tools und führe keine Datei-, Terminal-, Netzwerk- oder Generierungsaktionen aus.',
    'Aktueller Modellname: '+String(body.model ?? '').slice(0,300),
    'Chatverlauf (Frage, Antwort): '+JSON.stringify(context),
    'Neue Anfrage: '+question
  ].join('\n');
  const job = new Promise((resolve,reject) => {
    const child = spawn(codex, [
      '--ask-for-approval','never','exec','--ignore-user-config','--disable','plugins','--sandbox','read-only',
      '--skip-git-repo-check','--ephemeral','--json', ...(reference ? ['--image',reference,'--'] : []),'-'
    ], { cwd, env, windowsHide:true, stdio:['pipe','pipe','ignore'] });
    let unfinished = '';
    let answer;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      const lines = (unfinished+chunk).split('\n');
      unfinished = lines.pop();
      for (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.type === 'item.completed' && event.item?.type === 'agent_message') answer = event.item.text;
        } catch { }
      }
    });
    child.once('error', reject);
    child.once('close', code => code === 0 && answer ? resolve(answer) :
      reject(new Error('Codex konnte keine Antwort liefern. Prüfe Anmeldung, Verbindung und Kontingent.')));
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });
  chatJobs.add(job);
  job.then(() => chatJobs.delete(job), () => chatJobs.delete(job));
  return job;
}
