import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { trackQuestion } from './requests.mjs';

const list = folder => {
  try { return fs.readdirSync(folder,{withFileTypes:true}); } catch { return []; }
};
const safeId = id => typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const timestamp = v => Number.isFinite(Date.parse(v)) ? Date.parse(v) : 0;
const tool = s => typeof s==='string' && /^[\w.:-]{1,64}$/.test(s) ? s : '';
const livePid = pid => {
  if(!Number.isSafeInteger(pid)||pid<1)return false;
  try { process.kill(pid,0); return true; } catch (e) { return e.code==='EPERM'; }
};
const cache = new Map();
function read(file,limit,decode){
  let fd;
  try {
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const stat=fs.fstatSync(fd);
    if(!stat.isFile())return;
    const last=cache.get(file);
    if(last?.size===stat.size&&last.mtime===stat.mtimeMs&&last.ino===stat.ino)return last.value;
    const buf=Buffer.alloc(Math.min(stat.size,limit));
    const got=fs.readSync(fd,buf,0,buf.length,stat.size-buf.length);
    const s=buf.subarray(0,got).toString('utf8');
    const value=decode(stat.size>limit?s.slice(s.indexOf('\n')+1):s,stat.mtimeMs);
    if(cache.size>=768)cache.delete(cache.keys().next().value);
    cache.set(file,{value,size:stat.size,mtime:stat.mtimeMs,ino:stat.ino});
    return value;
  }catch{return;}finally{if(fd!==undefined)fs.closeSync(fd);}
}
function projectKey(cwd){
  if(typeof cwd!=='string'||!path.isAbsolute(cwd))return '';
  const slug=path.basename(cwd).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,36)||'project';
  return slug+'-'+crypto.createHash('sha256').update(cwd).digest('hex').slice(0,12);
}
export function registry(root,scope=''){
  const sessions=new Map(), processes=new Map(), files=new Map();
  const base=path.join(root,'agent','sessions');
  for(const entry of list(base).filter(e=>e.isDirectory())){
    const folder=path.join(base,entry.name);
    for(const f of list(folder)){
      const m=f.name.match(/_([\da-f-]{36})\.jsonl$/i);
      if(f.isFile()&&m)files.set(m[1],path.join(folder,f.name));
    }
    const holders=path.join(folder,'session-holders');
    for(const session of list(holders).filter(e=>e.isDirectory()&&safeId(e.name))){
      const h=path.join(holders,session.name);
      for(const entry of list(h).filter(e=>e.isFile()&&/^\d+\.json$/.test(e.name))){
        const info=read(path.join(h,entry.name),8192,text=>{
          const data=JSON.parse(text);
          return {pid:data.pid,project:projectKey(data.cwd)};
        });
        if(!info?.project||!info.project.startsWith(scope)||!livePid(info.pid))continue;
        sessions.set(session.name,info);
      }
    }
  }
  const spawns=path.join(root,'agent','session-spawns');
  for(const file of list(spawns).filter(e=>e.isFile()&&/^\d+\.json$/.test(e.name))){
    const proc=read(path.join(spawns,file.name),8192,text=>{
      const {pid,sessionId}=JSON.parse(text);
      return {pid,sessionId};
    });
    if(!proc||!safeId(proc.sessionId)||!livePid(proc.pid))continue;
    if(!processes.has(proc.sessionId))processes.set(proc.sessionId,[]);
    processes.get(proc.sessionId).push(proc.pid);
  }
  return {sessions,processes,files};
}

const leadStates=new Map([['running','working'],['waiting_children','waiting on agents'],['waiting_background','waiting on a process'],['waiting_human','waiting for you'],['idle','idle']]);

export function sessionEvents(text){
  const events=[],calls=new Map(),opened=new Map();
  let plan,phase;
  let model='',latest='',at='',problem='',consecutive=0;
  for(const line of text.split('\n')){
    if(!line.includes('session-lifecycle')&&!line.includes('ask-user:')&&!line.includes('senpi.todo-state')&&!line.includes('"toolResult"')&&!line.includes('"omo-senpi:wake"')&&!line.includes('"model_change"')&&!line.includes('"assistant"'))continue;
    let x;
    try { x=JSON.parse(line); } catch { continue; }
    if(!x||!timestamp(x.timestamp))continue;
    if(x.customType==='session-lifecycle'){
      const label=x.data?.runPaused?'paused':leadStates.get(x.data?.state);
      phase=label?{label,at:x.timestamp}:undefined;
    }
    trackQuestion(x,calls,opened);
    if(x.customType==='senpi.todo-state'&&Array.isArray(x.data?.phases)){
      const phases=x.data.phases.filter(p=>Array.isArray(p?.tasks));
      const current=phases.find(p=>p.tasks.some(t=>t?.status==='in_progress'));
      const tasks=phases.flatMap(p=>p.tasks);
      plan={name:typeof current?.name==='string'?current.name.slice(0,90):'',done:tasks.filter(t=>t?.status==='completed').length,total:tasks.length};
    }
    if(x.type==='model_change')model=tool(x.modelId)||model;
    const m=x.message;
    if(m?.role==='assistant'){
      if(['aborted','stop','error'].includes(m.stopReason))phase=undefined;
      model=tool(m.model)||model;
      const call=Array.isArray(m.content)?m.content.findLast(c=>c?.type==='toolCall'):null;
      const error=m.stopReason==='error'?String(m.errorMessage||''):'';
      const kind=/invalid_grant|OAuth refresh requires reauthorization/i.test(error)?'auth':/transport went silent|sent no bytes at all/i.test(error)?'silent':'';
      consecutive=kind?(problem===kind?consecutive+1:1):0;
      problem=kind;
      latest=error?'provider error':tool(call?.name)||'reply';
      at=x.timestamp;
    }
    if(m?.role==='toolResult'){
      latest=tool(m.toolName)||'tool';
      at=x.timestamp;
      const d=m.details;
      if(m.toolName==='task_send'&&safeId(d?.task_id)&&!m.isError&&d.delivered&&d.delivered!=='failed'){
        events.push({type:'message',task:d.task_id,at});
      }
      if(m.toolName==='task'&&d&&!m.isError){
        const items=Array.isArray(d.items)?d.items:[d];
        for(const item of items)if(safeId(item?.task_id))events.push({type:'dispatch',task:item.task_id,at});
      }
    }
    if(x.customType==='omo-senpi:wake'&&Array.isArray(x.details?.producerDetails)){
      for(const event of x.details.producerDetails){
        for(const d of Array.isArray(event?.details)?event.details:[event?.details]){
          if(safeId(d?.task_id)&&['completed','failed','error','cancelled','stopped'].includes(d.status)){
            events.push({type:'return',task:d.task_id,at:x.timestamp});
          }
        }
      }
    }
  }
  return {events:events.slice(-512),model,latest,at,plan,phase,problem,consecutive,requests:[...opened.values()]};
}

function workerEvent(text,mtime){
  let action='',warning='';
  for(const line of text.trimEnd().split('\n').reverse()){
    let x;
    try{x=JSON.parse(line);}catch{continue;}
    const p=x?.payload;
    if(x?.type==='tool_execution'){
      action=tool(p?.tool)||'tool';
      if(p?.is_error)warning='tool error';
    }else if(x?.type==='child_error'){
      warning=/time[ -]?out|timed out/i.test(p?.message||'')?'timeout':'worker error';
    }else if(x?.type==='assistant_message')action='reply';
    else if(x?.type==='steered'&&p?.delivered)action='message received';
    else if(x?.type==='transition_applied')action=tool(p?.status);
    if(action||warning)break;
  }
  return {action,warning,at:new Date(mtime).toISOString()};
}

export function enrich(root,run,reg){
  const sid=run.sessionId;
  const holder=reg.sessions.get(sid);
  const lead=reg.files.get(sid);
  const index=lead?read(lead,4*1024*1024,sessionEvents):null;
  run.lead={pid:holder?.pid||null,open:!!holder,model:index?.model||'',latest:index?.latest||'',at:index?.at||'',pids:reg.processes.get(sid)||[]};
  if(index?.plan)run.lead.plan=index.plan;
  if(holder&&index?.phase&&Date.now()-Math.max(timestamp(index.phase.at),timestamp(index.at))<900000)run.lead.phase=index.phase.label;
  if(holder&&index?.problem)run.lead.problem={kind:index.problem,count:index.consecutive};
  Object.defineProperty(run.lead,'requests',{value:holder?index?.requests||[]:[],enumerable:false});
  const byTask=new Map();
  const byChild=new Map();
  for(const n of run.nodes){
    if(safeId(n.taskId))byTask.set(n.taskId,n);
    if(n.childId)byChild.set(n.childId,n);
  }
  const transfers=[];
  const addEvents=(data,source)=>{
    for(const e of data?.events||[]){
      const n=byTask.get(e.task);
      if(!n||timestamp(e.at)<timestamp(n.createdAt)-1000)continue;
      if(e.type==='return'){
        if((!n.parentId||n.parentId===source)&&(!n.startedAt||timestamp(e.at)>=timestamp(n.startedAt))&&!['running','pending','paused'].includes(n.state))n.receivedAt=e.at;
      }else if(e.type==='dispatch'){
        n.dispatchedAt=e.at;
      }else if(e.type==='message'){
        transfers.push({from:source,to:n.id,at:e.at});
      }
    }
  };
  addEvents(index,'');
  const taskBase=path.join(root,'agent','projects',run.project,'senpi-task');
  for(const n of run.nodes){
    if(!safeId(n.taskId))continue;
    if(n.parentSession&&byChild.has(n.parentSession))n.parentId=byChild.get(n.parentSession).id;
    n.pids=reg.processes.get(n.childId)||[];
    if(!run.lead.pid&&n.hostPid&&!n.ownerMissing&&n.state==='running')run.lead.pid=n.hostPid;
    if(['running','pending','paused'].includes(n.state)){
      const log=read(path.join(taskBase,'logs',n.taskId+'.jsonl'),32768,workerEvent);
      if(log)n.activity=log;
    }
    if(n.childId&&safeId(n.childId)){
      const dir=path.join(taskBase,'children',n.taskId,'sessions',n.taskId);
      const child=list(dir).find(f=>f.isFile()&&f.name.endsWith('_'+n.childId+'.jsonl'));
      if(child)addEvents(read(path.join(dir,child.name),262144,sessionEvents),n.id);
    }
  }
  run.transfers=transfers.sort((a,b)=>timestamp(a.at)-timestamp(b.at));
  run.lastEvent=Math.max(timestamp(run.updatedAt),timestamp(run.lead.at),...run.nodes.map(n=>timestamp(n.activity?.at)),...run.transfers.map(t=>timestamp(t.at)));
  return run;
}
