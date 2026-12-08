import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const tool = 'tripo_multiview_to_model';
const rig = 'tripo_rig_model';
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));

export function codexTripo() {
  const entries = JSON.parse(execFileSync('codex',['mcp','list','--json'],{encoding:'utf8',windowsHide:true}));
  if (!entries.some(entry => entry.name === 'tripo' && entry.enabled && /^(o_auth|oauth)$/i.test(entry.auth_status))) {
    throw new Error('Tripo Studio MCP ist in Codex CLI nicht per OAuth angemeldet.');
  }
  return entries.filter(entry => entry.name !== 'tripo' && entry.enabled).flatMap(entry => [
    '-c','mcp_servers.'+JSON.stringify(entry.name)+(entry.transport.type === 'streamable_http'
      ? '={url="https://disabled.invalid",enabled=false}' : '={command="codex",enabled=false}')
  ]);
}

async function startMcp(disabledServers) {
  const child = spawn('codex',['app-server','--listen','stdio://','--disable','plugins',...disabledServers],
    {windowsHide:true,stdio:['pipe','pipe','ignore']});
  let id = 0;
  let thread;
  const pending = new Map();
  function fail(error) {
    for (const {timer,reject} of pending.values()) { clearTimeout(timer); reject(error); }
    pending.clear();
  }
  child.on('error',fail);
  child.stdin.on('error',fail);
  child.on('exit',code => fail(new Error('Codex MCP-Verbindung beendet ('+code+').')));
  createInterface({input:child.stdout}).on('line',line => {
    let reply;
    try { reply = JSON.parse(line); } catch { return; }
    const request = pending.get(reply.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(reply.id);
    if (reply.error) request.reject(new Error(reply.error.message));
    else request.resolve(reply.result);
  });
  const send = message => child.stdin.write(JSON.stringify(message)+'\n');
  const rpc = (method,params) => new Promise((resolve,reject) => {
    const next = ++id;
    const timer = setTimeout(() => {
      pending.delete(next);
      reject(new Error('Zeitlimit bei '+method+'. Der Auftrag kann bei Tripo weiterlaufen.'));
    },90000);
    pending.set(next,{resolve,reject,timer});
    send({id:next,method,params});
  });
  try {
    await rpc('initialize',{clientInfo:{name:'neo3d-process',version:'1.0'},capabilities:{experimentalApi:true}});
    send({method:'initialized'});
    thread = (await rpc('thread/start',{cwd:process.cwd(),ephemeral:true})).thread.id;
  } catch (error) {
    child.stdin.end();
    throw error;
  }
  return {
    close:() => child.stdin.end(),
    async call(name,args) {
      const result = await rpc('mcpServer/tool/call',{threadId:thread,server:'tripo',tool:name,arguments:args});
      const plain = result.content?.find(item => item.type === 'text')?.text ?? '';
      let value = result.structuredContent;
      if (!value) {
        try { value = JSON.parse(plain); } catch { value = { message:plain }; }
      }
      if (result.isError) throw new Error(name+': '+(value.message || value.code || 'Tripo hat den Aufruf abgelehnt.'));
      return value;
    }
  };
}

function taskId(result) {
  return result.task_id ?? result.task?.task_id ?? result.task?.id;
}

export async function makeTripoModel(project,views,output,record,save,disabledServers) {
  const mcp = await startMcp(disabledServers);
  const call = mcp.call;
  try {
    record.objectKeys ??= {};
    for (const view of ['front','left','back','right']) {
      if (record.objectKeys[view]) continue;
      const image = await readFile(join(views,view+'.png'));
      const {upload_grant:grant} = await call('tripo_create_image_upload_grant',{content_type:'image/png',size_bytes:image.length});
      if (!grant?.upload_url || !grant.object_key) throw new Error('Tripo hat keinen Upload-Link geliefert.');
      const reply = await fetch(grant.upload_url,{method:'PUT',headers:grant.required_headers,body:image,signal:AbortSignal.timeout(120000)});
      if (!reply.ok) throw new Error('Upload '+view+' fehlgeschlagen: HTTP '+reply.status);
      record.objectKeys[view] = grant.object_key;
      await save();
      console.log('Tripo: '+view+' hochgeladen.');
    }
    async function runStage(field,name,args) {
      if (!record[field]) {
        const key = 'neo3d-'+project+'-'+field;
        const existing = await call('tripo_get_model_task_by_idempotency_key',{creation_tool:name,idempotency_key:key});
        record[field] = taskId(existing);
        if (!record[field] && existing.found === false) record[field] = taskId(await call(name,{...args,idempotency_key:key}));
        if (!record[field]) throw new Error('Tripo lieferte keine Auftrags-ID. Kein automatischer Neuversuch.');
        await save();
        console.log('Tripo-Auftrag: '+record[field]);
      }
      for (let attempt=0; attempt<70; attempt++) {
        const result = await call('tripo_get_model_task',{task_id:record[field]});
        const task = result.task ?? result;
        if (['success','succeeded','completed'].includes(task.status)) {
          const model = task.model_id ?? task.model_ids?.[0];
          const id = typeof model === 'string' ? model : model?.model_id ?? model?.id;
          if (!id) throw new Error('Tripo lieferte keine Modell-ID.');
          return id;
        }
        if (['failed','cancelled','canceled','error'].includes(task.status)) {
          throw new Error('Tripo-Auftrag '+record[field]+' endete mit '+task.status+'.');
        }
        if (attempt%3===0) console.log('Tripo: '+(task.status ?? 'wartet'));
        await wait(10000);
      }
      throw new Error('Tripo arbeitet noch. Erneut starten setzt denselben Auftrag fort.');
    }

    console.log('S2 · Tripo HD aus vier Ansichten');
    const model = record.modelId ?? await runStage('genTask',tool,{...record.objectKeys,
      family:'hd',model_version:'v3.1-20260211',texture:true,texture_quality:'standard',quad:false});
    record.modelId = model;
    await save();
    console.log('S2 · Mixamo-Autorig');
    const rigged = record.rigModelId ?? await runStage('rigTask',rig,{source_model_id:model,topology:'biped',spec:'mixamo'});
    record.rigModelId = rigged;
    await save();
    const result = await call('tripo_get_model_asset',{model_id:rigged});
    const asset = result.model_asset ?? result.model ?? result.asset ?? result;
    const link = asset.model_url ?? asset.download_url ?? asset.glb_url ?? asset.urls?.glb;
    if (!link || new URL(link).protocol !== 'https:') throw new Error('Tripo lieferte keinen GLB-Download.');
    const reply = await fetch(link,{signal:AbortSignal.timeout(180000)});
    if (!reply.ok) throw new Error('GLB-Download fehlgeschlagen: HTTP '+reply.status);
    const bytes = Buffer.from(await reply.arrayBuffer());
    if (bytes.toString('ascii',0,4) !== 'glTF') throw new Error('Die Tripo-Datei war kein GLB.');
    await writeFile(output,bytes,{flag:'wx'});
  } finally { mcp.close(); }
}
