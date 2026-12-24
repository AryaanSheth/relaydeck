import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {address,readMessage} from '../src/imessage.mjs';
import {bridge} from '../src/phone.mjs';
import {event} from '../src/jobs.mjs';
import {tierFor} from '../src/engines.mjs';

const cli=fileURLToPath(new URL('../src/ai.mjs',import.meta.url));
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rd fixture '));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const home=path.join(dir,'home');
  const env={...process.env,RELAYDECK_HOME:home,CODEX_HOME:dir,PATH:dir+path.delimiter+process.env.PATH};
  delete env.RELAYDECK_VAULT;
  const opts={env,cwd:dir,encoding:'utf8',timeout:20000};
  const stub=path.join(dir,'node_modules/@openai/codex/bin/codex.js');
  fs.mkdirSync(path.dirname(stub),{recursive:true});
  fs.writeFileSync(stub,`
    const fs=require('node:fs');
    if(!process.argv.includes('exec'))process.exit(0);
    const task=fs.readFileSync(0,'utf8');
    if(process.env.BREAK_WORKER&&task.includes('Map affected'))process.exit(4);
    if(task.includes('Implement and test')&&!task.includes('scope evidence'))process.exit(5);
    if(task.includes('Independently review')&&!task.includes('build evidence'))process.exit(6);
    const text=task.includes('Map affected')?'scope evidence':task.includes('Implement and test')?'build evidence':'ok';
    console.log(JSON.stringify({type:'item.started',item:{type:'command_execution'}}));
    setTimeout(()=>{
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}));
      console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:11,output_tokens:3}}));
    },550);
  `);
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],opts);
  assert.equal(run('use','codex').status,0);
  const records=()=>fs.readdirSync(path.join(home,'runs')).filter(f=>f.endsWith('.json')).map(f=>fs.readFileSync(path.join(home,'runs',f),'utf8'));
  return {opts,run,records,dir};
}

test('tracked swarm passes reports between real child processes and clears live view',{timeout:30000},async t=>{
  const {opts,run,records}=fixture(t);
  const child=spawn(process.execPath,[cli,'swarm','private goal'],opts);
  const result=once(child,'close');
  let log='';
  child.stderr.on('data',b=>log+=b);
  let graph='';
  for(let i=0;i<14&&!graph.includes('swarm');i++){
    await wait(100);
    graph=run('graph','--once').stdout;
  }
  assert.equal((await result)[0],0,log);
  assert.match(graph,/codex swarm/);
  const [raw]=records();
  assert.doesNotMatch(raw,/private goal|scope evidence|build evidence/);
  const data=JSON.parse(raw);
  assert.equal(data.edges.length,3);
  assert.equal(data.nodes.length,4);
  assert.ok(data.nodes.every(n=>n.tokens===14&&n.state==='completed'));
  assert.doesNotMatch(run('graph','--once').stdout,/codex swarm/);
});

test('failed scout blocks changes and review',t=>{
  const {opts,run,records}=fixture(t);
  opts.env.BREAK_WORKER='1';
  assert.equal(run('swarm','test').status,1);
  assert.deepEqual(JSON.parse(records()[0]).nodes.map(n=>n.state),['failed','completed','skipped','skipped']);
});

test('model selection uses available models, overrides and no shell evaluation',t=>{
  const {run,dir}=fixture(t);
  fs.writeFileSync(path.join(dir,'models_cache.json'),JSON.stringify({models:[{slug:'gpt-6-luna',visibility:'list'}]}));
  assert.match(run('route','explain tests').stdout,/gpt-6-luna/);
  assert.equal(run('routes','codex','fast','chosen').status,0);
  assert.match(run('route','list tasks').stdout,/chosen/);
  assert.equal(run('routes','codex','fast','bad;cmd').status,1);
  assert.equal(tierFor('security review'),'deep');
  assert.equal(tierFor('fix test'),'standard');
  assert.match(run('instructions').stdout,/PRIMARY WORKFLOW/);
  assert.equal(run('codex','hello').status,0);
});

test('extracts only reported CLI usage and results',()=>{
  assert.equal(event({type:'result',result:'ok',usage:{input_tokens:4,output_tokens:3}}).tokens,7);
  assert.equal(event({type:'text',part:{text:'ok'}}).answer,'ok');
  assert.equal(event({type:'message_end',message:{role:'assistant',content:[{type:'text',text:'ok'}]}}).answer,'ok');
  assert.equal(event({type:'unknown'}).tokens,null);
});

test('paired phone rejects incorrect chats, duplicates, command injection and expiry',async()=>{
  const link=address('42 +15555550123');
  const raw={sender:link.senderId,is_group:false,is_from_me:false,chat_guid:'iMessage;-;'+link.senderId,chat_id:42,chat_identifier:link.senderId,participants:[link.senderId],id:1,guid:'1',attachments:[],created_at:new Date().toISOString(),text:'rd pair 12345678'};
  for(const change of [{chat_id:41},{service:'SMS'},{is_group:true},{is_from_me:true},{sender:'other'},{attachments:[{}]}])assert.equal(readMessage({...raw,...change},link),null);
  let time=Date.parse(raw.created_at),closed=false;
  const tasks=[];
  const b=bridge({channel:{send:async()=>{}},code:'12345678',tag:'xyz',now:()=>time,dispatch:async goal=>tasks.push(goal),close:()=>closed=true});
  const recv=(id,text)=>b.receive(readMessage({...raw,id,guid:String(id),text},link));
  await recv(1,'rd xyz early');
  await recv(2,raw.text);
  await recv(3,'rd xyz /login');
  await recv(4,'rd xyz test');
  await recv(4,'rd xyz test');
  time+=9*3600000;
  await recv(5,'rd xyz late');
  assert.deepEqual(tasks,['test']);
  assert.ok(closed);
});
