import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { snapshot, summarizeWorkers } from '../src/graph/journal.mjs';
import { layout, renderRows, choose, latestRun, liveViews, dashboard } from '../src/graph/graph.mjs';

test('workflow telemetry preserves native dependencies and recorded usage without prompts, output, or event reasons', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relaydeck-graph-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const base=path.join(root,'agent/projects/test-123456789abc/senpi-task/dag');
  fs.mkdirSync(path.join(base,'runs'),{recursive:true});
  fs.mkdirSync(path.join(base,'events'),{recursive:true});
  fs.writeFileSync(path.join(base,'runs/dag_test.json'), JSON.stringify({
    runId:'dag_test',name:'Test',status:'running',definition:{nodes:[{id:'first',prompt:'PRIVATE_PROMPT',category:'quick'},{id:'second',prompt:'PRIVATE_PROMPT',dependsOn:['first']}]},
    nodes:[{id:'first',state:'completed',prompt:'PRIVATE_PROMPT',output:'PRIVATE_OUTPUT',runStats:{total_tokens:123,cache_read_tokens:10}},{id:'second',state:'running',dependsOn:['first']}],
    waves:[{index:0,nodeIds:['first']},{index:1,nodeIds:['second']}],edges:[{from:'first',to:'second'}]}));
  fs.writeFileSync(path.join(base,'events/dag_test.jsonl'), JSON.stringify({type:'dag.node.transitioned',nodeId:'first',to:'completed',reason:'PRIVATE_REASON'})+'\n');
  const data=snapshot(root);
  assert.equal(data.runs.length,1);
  assert.deepEqual(data.runs[0].edges,[{from:'first',to:'second'}]);
  assert.equal(data.runs[0].nodes[0].tokens,123);
  assert.equal(data.runs[0].nodes[1].tokens,null);
  assert.equal(data.runs[0].activity.length,1);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE_/);
  const graph=layout(data.runs[0],100);
  assert.equal(graph.connectedEdges,1);
  const text=renderRows(graph).join('\n');
  assert.match(text,/Wave 01/);
  assert.match(text,/Wave 02/);
  assert.match(text,/first/);
  assert.match(text,/second/);
  assert.match(text,/123 tok/);
  assert.match(text,/├─+┤/);
  assert.doesNotMatch(text,/PRIVATE_/);
});

test('graph renders parallel waves, cross-wave edges and a narrow viewport', () => {
  const nodes=['a','b','c','d','e'].map((id,i)=>({id,label:id,category:'quick',state:i===0?'completed':'pending',tokens:i===0?12000:null,attempt:1}));
  nodes[4].label='unsafe\x1b[2J';
  const run={nodes,waves:[{nodeIds:['a','b']},{nodeIds:['c','d']},{nodeIds:['e']}],edges:[{from:'a',to:'c'},{from:'b',to:'d'},{from:'a',to:'e'},{from:'d',to:'e'}]};
  const graph=layout(run,80);
  assert.equal(graph.connectedEdges,4);
  assert.ok(graph.width>80);
  assert.ok(renderRows(graph,{x:8,y:0,width:70,height:10}).every(row=>Array.from(row).length<=70));
  assert.doesNotMatch(renderRows(graph).join('\n'),/\x1b/);
  assert.match(renderRows(graph).join('\n'),/Wave 03/);
});


test('ordinary native worker sessions supersede old DAGs and reflect subsequent journal updates', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'relaydeck-live-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const project='test-123456789abc';
  const base=path.join(root,'agent/projects',project,'senpi-task');
  fs.mkdirSync(path.join(base,'dag/runs'),{recursive:true});
  fs.mkdirSync(path.join(base,'tasks'),{recursive:true});
  fs.writeFileSync(path.join(base,'dag/runs/dag_old.json'),JSON.stringify({runId:'dag_old',name:'Old review',status:'completed',updatedAt:'2026-12-19T22:00:00Z',nodes:[{id:'old',taskId:'st_old',state:'completed'}]}));
  const writeTask=(id,fields)=>fs.writeFileSync(path.join(base,'tasks',id+'.json'),JSON.stringify({task_id:id,name:id,root_session_id:'new-session',parent_session_id:'new-session',depth:1,created_at:'2026-12-19T22:30:00Z',updated_at:'2026-12-19T22:31:00Z',model:'chatgpt-subscription/gpt-6-luna-fast',spawn_spec:{prompt:'PRIVATE_PROMPT'},final_response:'PRIVATE_OUTPUT',...fields}));
  writeTask('st_old',{status:'completed',root_session_id:'old-session'});
  writeTask('st_first',{status:'running',host_pid:process.pid});
  writeTask('st_second',{status:'pending'});
  let data=snapshot(root,'test-123456789a');
  assert.equal(data.runs.length,2);
  let selected=latestRun(data.runs);
  assert.equal(selected.kind,'tasks');
  assert.equal(selected.state,'running');
  assert.equal(selected.nodes.length,2);
  assert.equal(selected.edges.length,0);
  const text=renderRows(layout(selected,100)).join('\n');
  assert.match(text,/Lead/);
  assert.match(text,/running/);
  assert.match(text,/pending/);
  assert.equal(layout(selected,100).connectedEdges,2);
  assert.match(text,/st_first/);
  assert.match(text,/st_second/);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE_/);
  assert.deepEqual(choose(data.runs,'no-other-project'),[]);
  assert.equal(snapshot(root,'no-other-project').runs.length,0);
  writeTask('st_first',{status:'completed',terminal_at:'2026-12-19T22:32:00Z',updated_at:'2026-12-19T22:32:00Z',run_stats:{total_tokens:200}});
  writeTask('st_second',{status:'running',host_pid:process.pid,updated_at:'2026-12-19T22:32:00Z'});
  selected=latestRun(snapshot(root).runs);
  assert.equal(selected.nodes.find(n=>n.id==='st_first').tokens,200);
  assert.equal(selected.nodes.find(n=>n.id==='st_second').state,'running');
  assert.equal(selected.state,'running');
});

test('native nested tasks render recorded parent-child lineage only',()=>{
  const base={root_session_id:'driver',status:'running',host_pid:process.pid,updated_at:'2026-12-19T22:30:00Z'};
  const [run]=summarizeWorkers([
    {...base,task_id:'st_parent',parent_session_id:'driver',child_session_id:'child',depth:1},
    {...base,task_id:'st_nested',parent_session_id:'child',depth:2},
    {...base,task_id:'st_independent',parent_session_id:'driver',depth:1}
  ],'test');
  assert.deepEqual(run.edges,[{from:'st_parent',to:'st_nested'}]);
  assert.equal(layout(run,100).connectedEdges,3);
  const view=renderRows(layout(run,100)).join('\n');
  assert.match(view,/st_parent/);
  assert.match(view,/▶ ◉ st_nested/);
  assert.match(view,/st_independent/);
});

test('selection favors live work over a newer completed or ownerless record',()=>{
  const stale={id:'stale',state:'running',ownerMissing:true};
  const history={id:'done',state:'completed'};
  const live={id:'live',state:'pending',ownerMissing:false};
  assert.equal(latestRun([history,stale,live]),live);
  assert.equal(latestRun([history,stale]),history);
});

test('overview combines active sessions across folders and leaves closed runs in history',()=>{
  const run=(project,id,state='running')=>({kind:'tasks',project,sessionId:id,id,state,lead:{open:state==='running'},nodes:[{id:'work',state,label:'build',tokens:null}],edges:[],waves:[]});
  const a=run('native-123456789abc','one'),b=run('site-abcdef123456','two');
  const history=run('old-123456789aaa','old','completed');
  const views=liveViews([history,a,b],'site-abcdef1234');
  assert.deepEqual(views,[b,a]);
  const body=dashboard(views,{width:125}).lines.join('\n');
  assert.match(body,/2 workers running/);
  assert.match(body,/native  \/  Agent flow/);
  assert.match(body,/site  \/  Agent flow/);
  assert.doesNotMatch(body,/old  \//);
  assert.match(dashboard([],{width:80,height:24}).lines.join('\n'),/Waiting for agent/);
});

test('dispatches, processes, messages and confirmed results appear without prompt and answer bodies',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-events-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const id='00000000-1111-4222-8333-000000000001';
  const child='00000000-1111-4222-8333-000000000002';
  const at='2026-12-19T22:30:00Z';
  const write=(name,value)=>{
    const file=path.join(root,'agent',name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));
  };
  const base='projects/demo-123456789abc/senpi-task/';
  const fields={root_session_id:id,parent_session_id:id,host_pid:process.pid,created_at:at,started_at:at,updated_at:at,model:'vendor/model',name:'demo-api',task_id:'st_api',status:'running',spawn_spec:{prompt:'PRIVATE_PROMPT'}};
  write(base+'tasks/st_api.json',{...fields,child_session_id:child});
  write(base+'tasks/st_ui.json',{...fields,task_id:'st_ui',name:'demo-site',status:'completed',terminal_at:at});
  write(base+'logs/st_api.jsonl',{type:'tool_execution',payload:{tool:'read',args:'PRIVATE_ARGUMENTS'}});
  write('session-spawns/'+process.pid+'.json',{pid:process.pid,sessionId:child});
  const session='sessions/--demo--/now_'+id+'.jsonl';
  const message={type:'message',timestamp:at,message:{role:'toolResult',toolName:'task_send',content:'PRIVATE_MESSAGE',details:{task_id:'st_api',delivered:'steer'}}};
  const receipt={type:'custom_message',customType:'omo-senpi:wake',timestamp:at,details:{producerDetails:[{customType:'senpi-task.completion',details:[{task_id:'st_ui',status:'completed',final_response:'PRIVATE_RESPONSE'}]}]}};
  write(session,[message,receipt].map(e=>JSON.stringify(e)).join('\n')+'\n');
  const data=snapshot(root);
  const run=data.runs[0];
  const graph=layout(run,152);
  assert.equal(graph.connectedEdges,2);
  assert.equal(graph.returnEdges,1);
  assert.equal(run.transfers.length,1);
  assert.deepEqual(run.nodes.find(n=>n.id==='st_api').pids,[process.pid]);
  assert.equal(run.nodes.find(n=>n.id==='st_ui').receivedAt,at);
  const body=dashboard(data.runs,{width:152}).lines.join('\n');
  assert.doesNotMatch(JSON.stringify(data)+body,/PRIVATE_/);
  assert.match(body,/Lead/);
  assert.match(body,/read/);
  assert.match(body,/1 received/);
  assert.match(body,/message──→ api/);
  assert.match(body,new RegExp('api ──→ PID '+process.pid));
  assert.match(body,/▶ ◉ api/);
  write(base+'logs/st_api.jsonl',{type:'child_error',payload:{message:'PRIVATE_ERROR provider timeout'}});
  const after=snapshot(root);
  assert.equal(after.runs[0].nodes.find(n=>n.id==='st_api').activity.warning,'timeout');
  assert.doesNotMatch(JSON.stringify(after),/PRIVATE_/);
  for(const width of [72,80,95,110,119,142,180]){
    const screen=dashboard(after.runs,{width,height:24});
    assert.ok(screen.lines.every(l=>Array.from(l).length<=width));
    assert.ok(screen.lines.length<=23);
  }
});

test('the session flow groups launches chronologically and folds only successful sections',()=>{
  const base={root_session_id:'s',parent_session_id:'s',status:'completed',notification:{run_epoch:0,notified_epoch:0}};
  const records=['init-api','init-ui','init-site','wave-1-worktree','baseline-api','baseline-ui','baseline-ui-verify'].map((name,i)=>({...base,name,task_id:'st_'+i,created_at:new Date(1700000000000+i*10000).toISOString()}));
  records.at(-1).status='running';
  const [run]=summarizeWorkers(records.reverse(),'demo');
  const open=layout(run,149);
  const full=renderRows(open).join('\n');
  assert.equal(open.groups,4);
  assert.equal(open.connectedEdges,7);
  assert.equal(open.returnEdges,6);
  assert.ok(full.indexOf('Init  ·  3/3')<full.indexOf('Wave 1'));
  assert.ok(full.indexOf('init-site')<full.indexOf('Verification'));
  const compact=renderRows(layout(run,149,{fold:true})).join('\n');
  assert.match(compact,/▸ .*Init  ·  3\/3 done/);
  assert.doesNotMatch(compact,/init-site/);
  assert.match(compact,/baseline-ui-verify/);
  assert.match(compact,/1 active/);
  const limited=dashboard([run],{width:149,height:open.height+5});
  assert.equal(limited.maxY,0);
  const visible=limited.lines.join('\n');
  assert.match(visible,/init-site/);
  assert.match(visible,/baseline-ui-verify/);
  assert.match(visible,/▸ .*Wave 1/);
  assert.equal(visible.match(/▸/g)?.length,1);
});

test('a finished task has no return arrow until delivery is recorded',()=>{
  const task={root_session_id:'s',parent_session_id:'s',task_id:'st_return',status:'completed'};
  const [before]=summarizeWorkers([{...task,notification:{run_epoch:2,notified_epoch:1}}],'demo');
  const [after]=summarizeWorkers([{...task,notification:{run_epoch:2,notified_epoch:2}}],'demo');
  assert.equal(layout(before).returnEdges,0);
  assert.equal(layout(after).returnEdges,1);
});
