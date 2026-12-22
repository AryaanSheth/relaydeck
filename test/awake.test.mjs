import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { permittedPower, register, sleepGuard } from '../src/awake.mjs';

const ac="Now drawing from 'AC Power'\n -InternalBattery-0 88%; charging;";
const battery=p=>"Now drawing from 'Battery Power'\n -InternalBattery-0 "+p+"%; discharging;";
test('power policy respects discharging adapters, threshold and disabled mode',()=>{
  assert.equal(permittedPower(ac,'off'),false);
  assert.equal(permittedPower(ac,'ac'),true);
  assert.equal(permittedPower(ac.replace('charging','discharging'),'ac'),false);
  assert.equal(permittedPower(battery(91),'ac'),false);
  assert.equal(permittedPower(battery(31),'balanced'),true);
  assert.equal(permittedPower(battery(30),'balanced'),false);
  assert.equal(permittedPower(battery(15),'balanced'),false);
  assert.equal(permittedPower('','balanced'),false);
  assert.equal(permittedPower(ac,'unknown'),false);
});

test('unavailable macOS helpers leave model work alone',()=>{
  const unavailable=()=>{throw new Error('unavailable');};
  for(const guard of [sleepGuard({power:unavailable}),sleepGuard({policy:'balanced',power:()=>ac,launch:unavailable})]){
    guard.refresh(true);
    assert.equal(guard.pid(),undefined);
  }
});

test('only short idle assertions are renewed, then released on low charge or completion',()=>{
  let stamp=1,source=ac;
  const children=[];
  const launch=(file,args)=>{
    assert.equal(file,'/usr/bin/caffeinate');
    assert.deepEqual(args,['-i','-t','90']);
    const c=Object.assign(new EventEmitter(),{exitCode:null,pid:children.length+1,unref(){},kill(){this.killed=true;}});
    children.push(c);
    return c;
  };
  const g=sleepGuard({policy:'balanced',power:()=>source,now:()=>stamp,launch});
  g.refresh(false);
  assert.equal(children.length,0);
  g.refresh(true);
  stamp+=35000;
  g.refresh(true);
  assert.equal(children.length,1);
  stamp+=30000;
  g.refresh(true);
  assert.equal(children.length,2);
  assert.equal(children[0].killed,undefined);
  children[0].emit('exit');
  assert.equal(g.pid(),2);
  source=battery(29);
  g.refresh(true);
  assert.equal(children[1].killed,true);
  assert.equal(g.pid(),undefined);
  source=ac;
  g.refresh(true);
  children[2].emit('error',new Error('unavailable'));
  g.refresh(true);
  stamp+=65000;
  g.refresh(true);
  g.release();
  assert.equal(children[3].killed,true);
  assert.equal(children[4].killed,true);
});

test('automatic retries stay awake and idle sessions release their claim',()=>{
  const bus=new EventEmitter();
  let calls=[];
  register(bus,{refresh:v=>calls.push(v),release:()=>calls.push(false)});
  bus.emit('agent_start');
  bus.emit('agent_end');
  bus.emit('turn_start');
  assert.deepEqual(calls,[true]);
  bus.emit('agent_settled');
  assert.deepEqual(calls,[true,false]);
  bus.emit('tool_execution_start');
  bus.emit('session_shutdown');
  assert.deepEqual(calls,[true,false,true,false]);
});
