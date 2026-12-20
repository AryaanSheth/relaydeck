import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cli=path.join(root,'src/memory.mjs');
const executable=process.execPath;
function fixture(t) {
  const vault=fs.mkdtempSync(path.join(os.tmpdir(),'relaydeck-test-'));
  t.after(()=>fs.rmSync(vault,{recursive:true,force:true}));
  const call=(...args)=>spawnSync(executable,[cli,...args],{env:{...process.env,RELAYDECK_VAULT:vault,RELAYDECK_MEMORY_DIR:path.join(vault,'memory-data'),SUPERMEMORY_LOCAL_API_KEY:''},encoding:'utf8'});
  const write=(rel,body)=>{
    const p=path.join(vault,rel);
    fs.mkdirSync(path.dirname(p),{recursive:true});
    fs.writeFileSync(p,body);
  };
  const know=(project,sensitivity,summary)=>'---\ntype: knowledge\ntitle: Synthetic knowledge\n'+(project?'project: '+project+'\n':'')+'sensitivity: '+sensitivity+'\nmemory: shared\nstatus: reviewed\n---\n# Synthetic knowledge\n\n## Summary\n\n'+summary+'\n';
  return {vault,call,write,know};
}
test('project context isolates other repositories and private notes',t=>{
  const {call,write,know}=fixture(t);
  write('40 Knowledge/generic.md',know(null,'public','Global cache method'));
  write('40 Knowledge/alpha.md',know('alpha','public','Alpha cache fact'));
  write('40 Knowledge/beta.md',know('beta','public','Beta cache fact'));
  write('40 Knowledge/private.md',know('alpha','restricted','Private cache fact'));
  let r=call('context','cache','--project','alpha');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/Alpha cache fact/);
  assert.match(r.stdout,/Global cache method/);
  assert.doesNotMatch(r.stdout,/Beta cache fact|Private cache fact/);
  r=call('context','cache');
  assert.match(r.stdout,/Global cache method/);
  assert.doesNotMatch(r.stdout,/Beta cache fact|Alpha cache fact/);
  r=call('brief','cache','--project','beta');
  assert.match(r.stdout,/Project scope: beta/);
  assert.match(r.stdout,/Beta cache fact/);
  assert.doesNotMatch(r.stdout,/Alpha cache fact/);
});
test('project creation and resume use existing notes, handoff is local',t=>{
  const {call,vault}=fixture(t);
  let r=call('project','init','--project','alpha','--title','Alpha project');
  assert.equal(r.status,0,r.stderr);
  assert.ok(fs.existsSync(path.join(vault,'10 Projects/alpha.md')));
  r=call('project','init','--project','alpha');
  assert.match(r.stdout,/Existing project/);
  assert.equal(call('project','init','--project','../../escape').status,1);
  const h=call('handoff','--project','alpha','--title','Continue feature');
  assert.equal(h.status,0,h.stderr);
  r=call('project','resume','--project','alpha');
  assert.match(r.stdout,/10 Projects\/alpha.md/);
  assert.match(r.stdout,/Latest handoff: 50 Handoffs\//);
  const note=fs.readFileSync(path.join(vault,h.stdout.trim()),'utf8');
  assert.match(note,/memory: "local"/);
});
test('publication picks the note project, rejects explicit cross-project upload',t=>{
  const {call,write,know}=fixture(t);
  write('40 Knowledge/alpha.md',know('alpha','public','Alpha cache method'));
  let r=call('publish','40 Knowledge/alpha.md');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/relaydeck_alpha_public/);
  assert.match(r.stdout,/PREVIEW ONLY/);
  r=call('publish','40 Knowledge/alpha.md','--project','beta');
  assert.equal(r.status,1);
  assert.match(r.stderr,/does not match/);
});
test('smoke test is explicit and local-only without any API call by default',t=>{
  const {call}=fixture(t);
  let r=call('selftest');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/PREVIEW ONLY/);
  r=call('selftest','--hosted');
  assert.equal(r.status,1);
  assert.match(r.stderr,/local-only/);
});
