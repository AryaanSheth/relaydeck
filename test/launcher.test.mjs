import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'relaydeck test '));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const base=path.join(dir,'copy');
  for(const file of ['src','bin','templates','skills','extras/skills.lock.json','scripts/demo.mjs','activate']){
    fs.cpSync(path.join(root,file),path.join(base,file),{recursive:true});
  }
  const home=path.join(dir,'profile');
  const env={PATH:process.env.PATH,HOME:dir,RELAYDECK_HOME:home,NO_COLOR:'1',OMO_HOME:'/does-not-exist',PI_CODING_AGENT_DIR:'inherited'};
  const cmd=(args,opts={})=>spawnSync(path.join(base,'bin/ai'),args,{env,encoding:'utf8',cwd:dir,...opts});
  const fake=()=>{
    const engine=path.join(base,'node_modules/.bin/omo');
    fs.mkdirSync(path.dirname(engine),{recursive:true});
    fs.writeFileSync(engine,`#!/usr/bin/env node
console.log(JSON.stringify({args:process.argv.slice(2),cwd:process.cwd(),home:process.env.OMO_HOME,existing:process.env.PI_CODING_AGENT_DIR}));`,{mode:0o755});
  };
  return {dir,base,env,home,cmd,fake};
}

test('demo, help and idle graph run without runtime, login or state writes',t=>{
  const {home,cmd}=fixture(t);
  for(const [args,pattern] of [[['demo'],/DEMO.*2 workers running/],[['help'],/ai graph/],[['graph','--once'],/Waiting for agent/]]){
    const result=cmd(args);
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,pattern);
  }
  assert.match(cmd([]).stderr,/npm run setup/);
  assert.ok(!fs.existsSync(home));
});

test('activate is scoped to the shell and both public commands resolve from a path with spaces',t=>{
  const {base,env,dir}=fixture(t);
  const result=spawnSync('bash',['-c','source ./activate && source ./activate && cd .. && ai help && relaydeck demo'],{cwd:base,env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/ai graph/);
  assert.match(result.stdout,/DEMO/);
  assert.equal(fs.existsSync(path.join(dir,'.bashrc')),false);
});

test('a clean launch creates one isolated project per Git root and preserves prior notes and user settings',t=>{
  const {dir,home,cmd,env,fake}=fixture(t);
  fake();
  const repo=path.join(dir,'Sample App');
  const sub=path.join(repo,'src');
  fs.mkdirSync(sub,{recursive:true});
  assert.equal(spawnSync('git',['init','-q',repo]).status,0);
  const call=(args,opts={})=>{
    const result=cmd(args,{cwd:sub,...opts});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const launch=call(['add search']);
  assert.equal(launch.args.includes('--extension'),process.platform==='darwin');
  if(process.platform==='darwin')assert.equal(path.basename(launch.args[launch.args.indexOf('--extension')+1]),'awake.mjs');
  const disabled=call([],{env:{...env,RELAYDECK_AWAKE:'off'}});
  assert.ok(!disabled.args.some(x=>x.endsWith('awake.mjs')));
  assert.equal(disabled.args.some(x=>x.endsWith('phone.mjs')),process.platform==='darwin');
  assert.equal(fs.realpathSync(launch.cwd),fs.realpathSync(repo));
  assert.equal(launch.home,path.join(home,'runtime'));
  assert.equal(launch.existing,undefined);
  assert.deepEqual(launch.args.slice(-2),['--','add search']);
  const prompt=launch.args[launch.args.indexOf('--append-system-prompt')+1];
  assert.match(prompt,/PRIMARY WORKFLOW/);
  assert.match(prompt,/request_user_input/);
  assert.doesNotMatch(prompt,/--recall/);
  assert.ok(!launch.args.includes('--model'));
  const projects=path.join(home,'vault/10 Projects');
  const [note]=fs.readdirSync(projects);
  assert.match(note,/^sample-app-[a-f0-9]{12}\.md$/);
  const cfg=path.join(home,'runtime/omo.jsonc');
  fs.writeFileSync(cfg,'{}');
  fs.appendFileSync(path.join(projects,note),'Saved note');
  const resumed=call(['--session','example'],{cwd:repo,env:{...env,RELAYDECK_MODEL:'provider/example',RELAYDECK_RECALL:'1'}});
  assert.deepEqual(resumed.args.slice(-2),['--session','example']);
  assert.ok(resumed.args.includes('provider/example'));
  assert.match(resumed.args.join(' '),/--recall/);
  assert.deepEqual(fs.readdirSync(projects),[note]);
  assert.equal(fs.readFileSync(cfg,'utf8'),'{}');
  assert.match(fs.readFileSync(path.join(projects,note),'utf8'),/Saved note/);
  assert.equal(fs.existsSync(path.join(repo,'.relaydeck')),false);
  assert.equal(cmd(['--session']).status,1);
  const lint=cmd(['memory','lint']);
  assert.equal(lint.status,0);
  assert.match(lint.stdout,/0 errors; 0 warnings/);
  assert.equal(cmd(['memory','index']).status,0);
});

test('private notes and redirected file paths cannot be published',t=>{
  const {cmd,home,dir}=fixture(t);
  const result=cmd(['memory','project','init','--project','demo']);
  assert.equal(result.status,0,result.stderr);
  assert.equal(cmd(['memory','publish','10 Projects/demo.md']).status,1);
  assert.equal(cmd(['memory','publish','../outside.md']).status,1);
  fs.symlinkSync(path.join(dir,'private'),path.join(home,'vault/10 Projects/link.md'));
  assert.equal(cmd(['memory','publish','10 Projects/link.md']).status,1);
});
