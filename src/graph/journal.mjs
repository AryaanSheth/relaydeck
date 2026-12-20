import fs from 'node:fs';
import path from 'node:path';
import { profile } from '../paths.mjs';
import { registry, enrich } from './activity.mjs';

export { profile };
const string = (v, max = 220) => typeof v === 'string' ? v.slice(0, max) : '';
const number = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const arr = v => Array.isArray(v) ? v : [];
const time = v => Number.isFinite(Date.parse(v)) ? Date.parse(v) : 0;
const activeStates = new Set(['running', 'pending', 'queued', 'starting', 'paused']);
export const isActive = run => activeStates.has(run.state) && !run.ownerMissing;
const workerState = v => ({ error:'failed', queued:'pending', starting:'pending', canceled:'cancelled' }[v] || string(v) || 'unknown');
function ownerGone(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}
const dir = p => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };

export function summarizeRun(x, project, events = []) {
  const definitions = new Map(arr(x.definition?.nodes).map(n => [n.id, n]));
  const nodes = arr(x.nodes).slice(0, 256).map(n => {
    const d = definitions.get(n.id) || {};
    const stats = n.runStats || {};
    return {
      id: string(n.id), taskId:string(n.taskId), createdAt:string(n.createdAt), label: string(d.label || n.id), category: string(n.route?.category || d.category || n.route?.kind),
      model: string(n.route?.model || stats.model), state: string(n.state) || 'unknown',
      dependsOn: arr(n.dependsOn ?? d.dependsOn).map(v => string(v)),
      attempt: number(n.attempt), startedAt: string(n.startedAt), completedAt: string(n.completedAt),
      tokens: number(stats.total_tokens), inputTokens: number(stats.input_tokens), outputTokens: number(stats.output_tokens),
      cachedTokens: number(stats.cache_read_tokens), toolCalls: number(stats.tool_calls), runtimeMs: number(stats.runtime_ms)
    };
  });
  const ids = new Set(nodes.map(n => n.id));
  const waves = arr(x.waves).map(w => ({ index: number(w.index), nodeIds: arr(w.nodeIds).filter(id => ids.has(id)) })).filter(w => w.nodeIds.length);
  const seen = new Set(waves.flatMap(w => w.nodeIds));
  const missing = nodes.filter(n => !seen.has(n.id)).map(n => n.id);
  if (missing.length) waves.push({ index: waves.length, nodeIds: missing });
  const edges = arr(x.edges).filter(e => ids.has(e.from) && ids.has(e.to)).map(e => ({ from: e.from, to: e.to }));
  if (!edges.length) for (const n of nodes) for (const from of n.dependsOn) if (ids.has(from)) edges.push({ from, to: n.id });
  const activity = events.slice(-35).reverse().map(e => ({
    type: string(e.type, 100), nodeId: string(e.nodeId), from: string(e.from, 40), to: string(e.to, 40), at: string(e.at, 60),
    seq: number(e.seq)
  }));
  let ownerMissing = false;
  if (x.status === 'running' && Number.isInteger(x.leaseHolderPid) && x.leaseHolderPid > 0) {
    ownerMissing = ownerGone(x.leaseHolderPid);
  }
  return { kind:'dag', sessionId:string(x.rootSessionId || x.parentSessionId), project, id: string(x.runId), name: string(x.name || x.definition?.name || x.runId), state: string(x.status) || 'unknown',
    createdAt: string(x.createdAt), updatedAt: string(x.updatedAt), ownerMissing, nodes, waves, edges, activity,
    criticalPath: arr(x.criticalPath).filter(id => ids.has(id)) };
}

function tailEvents(file) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return [];
    const len = Math.min(stat.size, 131072);
    const buf = Buffer.alloc(len);
    const got = fs.readSync(fd, buf, 0, len, stat.size - len);
    const lines = buf.subarray(0, got).toString('utf8').split('\n');
    if (stat.size > len) lines.shift();
    return lines.flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
  } catch { return []; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

export function summarizeWorkers(records, project) {
  const group = records.filter(t => typeof t.task_id === 'string' && (t.root_session_id || t.parent_session_id));
  const groups = new Map();
  for (const t of group) {
    const root = string(t.root_session_id || t.parent_session_id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(t);
  }
  const result = [];
  for (const [root, workers] of groups) {
    const byChild = new Map(workers.filter(t=>t.child_session_id).map(t=>[t.child_session_id,t.task_id]));
    const nodes = workers.map(t => {
      const stats=t.run_stats || {};
      const state=workerState(t.status);
      const parent=byChild.get(t.parent_session_id);
      const notice=t.notification;
      const notified=Number.isInteger(notice?.run_epoch)&&notice.run_epoch>=0&&notice.notified_epoch===notice.run_epoch&&!activeStates.has(state);
      return { id:string(t.task_id), taskId:string(t.task_id), parentId:string(parent), childId:string(t.child_session_id), parentSession:string(t.parent_session_id), hostPid:number(t.host_pid), execution:string(t.execution_mode), notified, label:string(t.name || t.category || t.agent_type || t.task_id), category:string(t.category || t.agent_type), model:string(t.model || t.effective_model?.id),
        state, ownerMissing:activeStates.has(state) && ownerGone(t.host_pid), dependsOn:parent && parent!==t.task_id?[parent]:[],
        depth:Math.max(1,number(t.depth) || 1), attempt:number(t.attempt), createdAt:string(t.created_at), updatedAt:string(t.updated_at),
        startedAt:string(t.started_at), completedAt:string(t.terminal_at), tokens:number(stats.total_tokens), inputTokens:number(stats.input_tokens), outputTokens:number(stats.output_tokens), cachedTokens:number(stats.cache_read_tokens), toolCalls:number(stats.tool_calls), runtimeMs:number(stats.runtime_ms) };
    });
    nodes.sort((a,b)=>Number(activeStates.has(b.state)&&!b.ownerMissing)-Number(activeStates.has(a.state)&&!a.ownerMissing)||time(b.updatedAt)-time(a.updatedAt));
    const visible=nodes;
    const ids=new Map(visible.map(n=>[n.id,n]));
    const edges=visible.flatMap(n=>n.dependsOn.filter(p=>ids.has(p)&&ids.get(p).depth<n.depth).map(from=>({from,to:n.id})));
    const depths=[...new Set(visible.map(n=>n.depth))].sort((a,b)=>a-b);
    const waves=depths.map((depth,index)=>({index,nodeIds:visible.filter(n=>n.depth===depth).map(n=>n.id)}));
    const open=nodes.filter(n=>activeStates.has(n.state));
    const running=open.some(n=>n.state==='running'&&!n.ownerMissing);
    const queued=open.some(n=>!n.ownerMissing);
    const ownerMissing=open.length>0&&!queued;
    const state=running?'running':queued?'pending':ownerMissing?'running':nodes.some(n=>n.state==='failed')?'failed':nodes.every(n=>n.state==='completed')?'completed':'stopped';
    result.push({kind:'tasks',sessionId:root,project,id:'workers_'+root,name:'Agent flow',state,ownerMissing,nodes:visible,waves,edges,activity:[],criticalPath:[],
      createdAt:nodes.map(n=>n.createdAt).filter(Boolean).sort()[0]||'',updatedAt:nodes.map(n=>n.updatedAt).filter(Boolean).sort().at(-1)||''});
  }
  return result;
}

export function snapshot(root = profile, projectPrefix = '') {
  const projects = path.join(root, 'agent', 'projects');
  const candidates = [], tasks = [];
  const reg=registry(root,projectPrefix);
  let unreadable = 0;
  function collect(folder,pattern,into,project,base) {
    for (const item of dir(folder).filter(d=>d.isFile()&&pattern.test(d.name))) {
      const file=path.join(folder,item.name);
      try {
        const stat=fs.statSync(file);
        if(stat.size>32*1024*1024){unreadable++;continue;}
        into.push({project,base,file,name:item.name,mtime:stat.mtimeMs});
      } catch { unreadable++; }
    }
  }
  for (const project of dir(projects).filter(d=>d.isDirectory()&&(!projectPrefix||d.name.startsWith(projectPrefix)))) {
    const taskBase=path.join(projects,project.name,'senpi-task');
    const base=path.join(taskBase,'dag');
    collect(path.join(base,'runs'),/^dag_[a-zA-Z0-9_-]+\.json$/,candidates,project.name,base);
    collect(path.join(taskBase,'tasks'),/^st_[a-zA-Z0-9_-]+\.json$/,tasks,project.name,taskBase);
  }
  const runs=[],dagTasks=new Map(),taskIndex=new Map();
  for (const c of candidates.sort((a,b)=>b.mtime-a.mtime).slice(0,80)) {
    try {
      const data=JSON.parse(fs.readFileSync(c.file,'utf8'));
      if(!data.runId||!Array.isArray(data.nodes)){unreadable++;continue;}
      if(!dagTasks.has(c.project))dagTasks.set(c.project,new Set());
      for(const n of data.nodes)if(typeof n.taskId==='string')dagTasks.get(c.project).add(n.taskId);
      runs.push(summarizeRun(data,c.project,tailEvents(path.join(c.base,'events',c.name+'l'))));
    } catch { unreadable++; }
  }
  const byProject=new Map();
  for(const c of tasks.sort((a,b)=>b.mtime-a.mtime).slice(0,512)){
    try{
      const t=JSON.parse(fs.readFileSync(c.file,'utf8'));
      if(typeof t.task_id!=='string'||!(t.root_session_id||t.parent_session_id)){unreadable++;continue;}
      if(dagTasks.get(c.project)?.has(t.task_id)){
        taskIndex.set(c.project+'/'+t.task_id,{childId:string(t.child_session_id),parentSession:string(t.parent_session_id),execution:string(t.execution_mode),hostPid:number(t.host_pid)});
        continue;
      }
      if(!t.updated_at)t.updated_at=new Date(c.mtime).toISOString();
      if(!byProject.has(c.project))byProject.set(c.project,[]);
      byProject.get(c.project).push(t);
    }catch{unreadable++;}
  }
  for(const [project,records] of byProject)runs.push(...summarizeWorkers(records,project));
  for(const run of runs){
    if(run.kind==='dag')for(const n of run.nodes)Object.assign(n,taskIndex.get(run.project+'/'+n.taskId));
    if(run.kind==='tasks'||isActive(run))enrich(root,run,reg);
  }
  for(const [id,holder] of reg.sessions){
    if(runs.some(r=>r.sessionId===id&&(r.kind==='tasks'||isActive(r))))continue;
    runs.push(enrich(root,{kind:'tasks',project:holder.project,id:'workers_'+id,sessionId:id,name:'Agent flow',state:'open',ownerMissing:false,nodes:[],waves:[],edges:[],activity:[],criticalPath:[],createdAt:'',updatedAt:''},reg));
  }
  runs.sort((a,b)=>(b.lastEvent||time(b.updatedAt))-(a.lastEvent||time(a.updatedAt)));
  return {fetchedAt:new Date().toISOString(),runs,totalRuns:runs.length,unreadable};
}
