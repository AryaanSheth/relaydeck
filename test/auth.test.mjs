import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const cli=fileURLToPath(new URL('../src/ai.mjs',import.meta.url));
const provider='chatgpt-subscription';

function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'relaydeck-login-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const dir=path.join(home,'runtime','agent');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'auth.json');
  const account=(name,offset)=>({name,source:'login',access:'TEST_ACCESS_'+name,refresh:'TEST_REFRESH_'+name,clientId:name,subject:'sample-subject',route:'siwc',issuer:'sample',email:'user@example.invalid',expires:Date.now()+offset,scopes:['test'],refreshContinuity:'TEST_CONTINUITY_'+name});
  const accounts=[account('first',-7200000),account('second',3600000),account('third',7200000)];
  const {name,source,...first}=accounts[0];
  const current={type:'oauth',...first,accounts};
  const save=()=>fs.writeFileSync(file,JSON.stringify({[provider]:current,other:{type:'api_key',key:'TEST_OTHER'}}),{mode:0o600});
  const run=mode=>{
    const r=spawnSync(process.execPath,[cli,'auth',mode],{encoding:'utf8',env:{...process.env,RELAYDECK_HOME:home}});
    assert.doesNotMatch(r.stdout+r.stderr,/TEST_|example.invalid/);
    return r;
  };
  const read=()=>JSON.parse(fs.readFileSync(file,'utf8'));
  return {current,save,run,read,file};
}

test('repair changes the default as a unit, preserving all accounts and other providers',t=>{
  const {current,save,run,read,file}=fixture(t);
  save();
  const before=read();
  assert.match(run('status').stdout,/expired/);
  assert.deepEqual(read(),before);
  const output=run('repair');
  assert.equal(output.status,0,output.stderr);
  assert.match(output.stdout,/Updated/);
  const after=read();
  assert.deepEqual(after[provider].accounts,current.accounts);
  assert.deepEqual(after.other,before.other);
  for(const k of ['access','refresh','clientId','subject','refreshContinuity','expires'])assert.equal(after[provider][k],current.accounts[2][k]);
  assert.equal(fs.statSync(file).mode&0o077,0);
  assert.match(run('repair').stdout,/No change/);
  assert.deepEqual(read(),after);
});

test('refuse other identities, disallowed slots and pinned defaults',t=>{
  const {current,save,run,read}=fixture(t);
  current.accounts[1].email='other@example.invalid';
  current.accounts[2].subject='other-subject';
  save();
  assert.equal(run('repair').status,1);
  assert.deepEqual(read()[provider],current);
  current.accounts[2].subject=current.subject;
  current.accounts[2].signedOut=true;
  save();
  assert.equal(run('repair').status,1);
  assert.deepEqual(read()[provider],current);
  current.accounts[2].signedOut=false;
  current.pinned='first';
  save();
  assert.equal(run('repair').status,1);
  assert.deepEqual(read()[provider],current);
});
