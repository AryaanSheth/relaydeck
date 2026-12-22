import { spawn, spawnSync } from 'node:child_process';

export function permittedPower(text, policy) {
  if(!['ac','balanced'].includes(policy)||typeof text!=='string')return false;
  const source=text.split('\n')[0];
  if(source.includes("'AC Power'")&&!/\bdischarging\b/i.test(text))return true;
  if(!/'(?:AC|Battery) Power'/.test(source)||policy!=='balanced')return false;
  const charge=Number(text.match(/(\d{1,3})%/)?.[1]);
  return charge>30&&charge<=100;
}

export function readPower(){
  return spawnSync('/usr/bin/pmset',['-g','batt'],{encoding:'utf8',timeout:1500,env:{...process.env,LC_ALL:'C'}}).stdout||'';
}

export function sleepGuard({policy=process.env.RELAYDECK_AWAKE||'ac',power=readPower,launch=spawn,now=Date.now}={}){
  let child=null,started=0;
  const activeGuards=new Set();
  const release=()=>{
    child=null;
    for(const old of activeGuards){
      if(old.exitCode===null&&!old.killed)try{old.kill();}catch{}
    }
    activeGuards.clear();
  };
  const refresh=active=>{
    let next;
    try{
      if(!active||policy==='off'||!permittedPower(power(),policy)){release();return;}
      if(child&&now()-started<60000)return;
      next=launch('/usr/bin/caffeinate',['-i','-t','90'],{stdio:'ignore'});
    }catch{release();return;}
    const finished=()=>{
      activeGuards.delete(next);
      if(child===next)child=null;
    };
    next.once('error',finished);
    next.once('exit',finished);
    next.unref();
    activeGuards.add(next);
    child=next;
    started=now();
  };
  return {refresh,release,pid:()=>child?.pid};
}

export default function awake(pi){
  if(process.platform!=='darwin'||process.env.RELAYDECK_AWAKE==='off')return;
  register(pi,sleepGuard());
}

export function register(pi,guard){
  let timer,expires=0;
  const stop=()=>{
    clearInterval(timer);
    timer=undefined;
    guard.release();
  };
  const tick=()=>{
    if(Date.now()>=expires)return stop();
    guard.refresh(true);
  };
  const working=()=>{
    expires=Date.now()+15*60*1000;
    if(timer)return;
    tick();
    timer=setInterval(tick,25000);
    timer.unref();
  };
  for(const event of ['agent_start','turn_start','tool_execution_start','tool_execution_end'])pi.on(event,working);
  for(const event of ['agent_settled','session_shutdown'])pi.on(event,stop);
}
