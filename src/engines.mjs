import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {home,engine,profile,root} from './paths.mjs';
import {track} from './tracker.mjs';

export const names=['codex','claude','opencode','omo'];
const file=path.join(home,'routing.json');
const win=process.platform==='win32';
export function program(name){
  if(!names.includes(name))throw Error('Unknown engine');
  if(name==='omo')return fs.existsSync(engine)?win?[process.execPath,engine]:[engine]:null;
  const dirs=[...process.env.PATH.split(path.delimiter).filter(d=>path.isAbsolute(d)),path.join(root,'extras','windows')];
  for(const dir of dirs){
    const exe=path.join(dir,name+(win?'.exe':''));
    try{fs.accessSync(exe,fs.constants.X_OK);if(fs.statSync(exe).isFile())return [exe];}catch{}
    const entry={codex:'@openai/codex/bin/codex.js',claude:'@anthropic-ai/claude-code/cli.js',opencode:'opencode-ai/bin/opencode'}[name];
    const js=path.join(dir,'node_modules',entry);
    if(fs.existsSync(js))return [process.execPath,js];
  }
  return null;
}
export function settings(){
  const config=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{engine:win?'codex':'omo',models:{}};
  if(!names.includes(config.engine))throw Error('Invalid engine in '+file);
  return config;
}
export function configure(command,args){
  const cfg=settings();
  if(command==='engines'){
    for(const name of names)console.log(cfg.engine===name?'*':' ',name,program(name)?'installed':'missing');
    return;
  }
  if(command==='use'){
    if(args.length!==1||!program(args[0]))throw Error('Select an installed engine with ai use NAME');
    cfg.engine=args[0];
  }else if(args.length){
    const [name,tier,model]=args;
    if(args.length!==3||!names.includes(name)||!['fast','standard','deep'].includes(tier)||!/^[\w][\w./:+-]{0,159}$/.test(model))throw Error('Usage: ai routes ENGINE fast|standard|deep MODEL|default');
    const set=cfg.models[name]??={};
    if(model==='default')delete set[tier];else set[tier]=model;
  }else return console.log(JSON.stringify(cfg,null,2));
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  fs.writeFileSync(file+'.'+process.pid,JSON.stringify(cfg,null,2),{mode:0o600});
  fs.renameSync(file+'.'+process.pid,file);
  console.log('Default:',cfg.engine,'·',file);
}
export function tierFor(goal){
  if(/\b(architecture|security|migration|concurrency|race condition|audit|review|redesign|refactor|swarm|autonomous-run)\b/i.test(goal)||goal.length>800)return 'deep';
  if(/^(list|summarize|explain|find|locate|describe)\b/i.test(goal)&&goal.length<180&&!/\b(edit|fix|change|build|implement|delete)\b/i.test(goal))return 'fast';
  return 'standard';
}
export function cachedModel(tier){
  try{
    const file=path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'models_cache.json');
    if(Date.now()-fs.statSync(file).mtimeMs>7*86400000)return '';
    const models=JSON.parse(fs.readFileSync(file,'utf8')).models.filter(m=>m.visibility==='list'&&/^gpt-[0-9.]+-(luna|sol|astra)$/.test(m.slug));
    const suffix={fast:'-luna',standard:'-sol',deep:'-astra'}[tier];
    return models.filter(m=>m.slug.endsWith(suffix)).sort((a,b)=>a.priority-b.priority)[0]?.slug||'';
  }catch{return '';}
}
export function route(name,tier,cfg=settings()){
  const model=cfg.models[name]?.[tier]||cfg.models[name]?.standard||(name==='omo'?process.env.RELAYDECK_MODEL:name==='codex'?cachedModel(tier):'');
  const args=model?['--model',model]:[];
  if(name==='codex')args.push('-c','model_reasoning_effort="'+({fast:'low',standard:'medium',deep:'high'})[tier]+'"');
  return {model:model||'default',args,tier};
}
export function context(id,prompt){
  const dir=path.join(home,'contexts',id);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const dest=path.join(dir,'AGENTS.md');
  fs.writeFileSync(dest+'.'+process.pid,prompt+'\n',{mode:0o600});
  fs.renameSync(dest+'.'+process.pid,dest);
  return dest;
}
export function invocation(name,prompt,id,env){
  const cmd=program(name);
  if(!cmd)throw Error(name+' is missing. Run ai engines');
  const [exe,...args]=cmd;
  env.RELAYDECK_CONTEXT=context(id,prompt);
  if(name!=='omo')delete env.OMO_HOME;
  if(name==='codex')args.push('-c','developer_instructions='+JSON.stringify(prompt));
  if(name==='claude')args.push('--append-system-prompt',prompt);
  if(name==='opencode'){
    const cfg=JSON.parse(env.OPENCODE_CONFIG_CONTENT||'{}');
    if(cfg.instructions&&!Array.isArray(cfg.instructions))throw Error('Invalid OpenCode instructions');
    cfg.instructions=[...new Set([...(cfg.instructions||[]),env.RELAYDECK_CONTEXT])];
    env.OPENCODE_CONFIG_CONTENT=JSON.stringify(cfg);
  }
  if(name==='omo')args.push('--omo-home',profile,'--append-system-prompt',prompt,'--no-model-fallback');
  return {exe,args};
}
export async function interactive({name,prompt,id,env,cwd,goal,resume}){
  const {exe,args}=invocation(name,prompt,id,env);
  const mode=route(name,tierFor(goal));
  if(!resume)args.push(...mode.args);
  if(resume){
    const last=['-c','--continue'].includes(resume[0]),session=resume[1];
    if(name==='codex')args.push('resume',...(last?['--last']:session?[session]:[]));
    if(name==='claude')args.push(last?'--continue':'--resume',...(session?[session]:[]));
    if(name==='opencode'){
      if(!last&&!session)throw Error('Use -c or --session ID for OpenCode');
      args.push(...(last?['--continue']:['--session',session]));
    }
  }else if(goal)args.push(...(name==='opencode'?['--prompt='+goal]:['--',goal]));
  const run=track(id,name+' terminal',[['Interactive']]);
  const child=spawn(exe,args,{cwd,env,stdio:'inherit'});
  const update=run.start('Interactive',name,resume?'resume':mode.model,child.pid);
  let ok=false;
  try{
    const code=await new Promise((resolve,reject)=>child.once('error',reject).once('close',resolve));
    ok=code===0;
    process.exitCode=code??130;
  }finally{
    update(ok?'completed':'failed');
    run.finish(ok);
  }
}
