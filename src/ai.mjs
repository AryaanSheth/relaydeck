import {settings,configure,names,interactive,context,route,tierFor,program} from './engines.mjs';
import {workflow,workflowStatus} from './pstack.mjs';
import {job} from './jobs.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { root, home, profile, vault, tools, engine, memory, prepareVault } from './paths.mjs';

const input = process.argv.slice(2);
const bin = path.join(tools, 'node_modules', '.bin');
const childEnv = {
  ...process.env, OMO_HOME: profile, OMO_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1',
  RELAYDECK_HOME: home, RELAYDECK_VAULT: vault, RELAYDECK_MEMORY_DIR: memory,
  PATH: [path.join(root,'bin'), bin, process.env.PATH].join(path.delimiter)
};
for (const key of ['OMO_CODING_AGENT_DIR','SENPI_CODING_AGENT_DIR','PI_CODING_AGENT_DIR']) delete childEnv[key];

function run(command, args, cwd = process.cwd(), capture=false){
  if(command===engine&&process.platform==="win32"){args=[engine,...args];command=process.execPath;}
  const child=spawnSync(command,args,{cwd,env:childEnv,encoding:'utf8',stdio:capture?'pipe':'inherit'});
  if(child.error) throw child.error;
  if(capture && child.status!==0) throw new Error(child.stderr.trim()||'Project initialization failed');
  process.exitCode=child.status??(child.signal?130:1);
}

function project(){
  const git=spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8',timeout:2000});
  const cwd=fs.realpathSync(git.status===0&&git.stdout.trim()?git.stdout.trim():process.cwd());
  const name=path.basename(cwd).replace(/[\r\n\t]/g,' ')||'project';
  const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,36)||'project';
  return {cwd,name,id:slug+'-'+crypto.createHash('sha256').update(cwd).digest('hex').slice(0,12)};
}

function skills(){
  const list=[];
  const extra=path.join(home,'skills');
  const pinned=JSON.parse(fs.readFileSync(path.join(root,'extras/skills.lock.json'),'utf8'));
  const builtIn=path.join(root,'skills');
  for(const name of fs.readdirSync(builtIn).sort()){
    const folder=path.join(builtIn,name);
    if(!fs.existsSync(path.join(folder,'SKILL.md')))continue;
    if(name==='relaydeck-apple-build'&&process.platform!=='darwin')continue;
    const mcp=path.join(folder,'mcp.json');
    if(fs.existsSync(mcp)){
      const servers=Object.values(JSON.parse(fs.readFileSync(mcp,'utf8')).mcpServers);
      if(!servers.every(s=>fs.existsSync(path.join(bin,s.command))))continue;
    }
    list.push(folder);
  }
  for(const {name} of pinned){
    const folder=path.join(extra,name);
    if(fs.existsSync(path.join(folder,'SKILL.md')))list.push(folder);
  }
  return list;
}

function status(){
  const ready=!!program(settings().engine);
  console.log('Relaydeck   ·   Node '+process.version+'   ·   '+process.platform+' '+process.arch);
  console.log('Default      '+settings().engine);
  console.log('Runtime      '+(ready?'installed':'missing — run npm run setup in the checkout'));
  try { os.uptime(); }
  catch { console.warn('Restricted shell: system uptime is unavailable. Interactive agent startup requires a terminal with access to this OS API.'); }
  console.log('Vault        '+vault);
  console.log('Profile      '+profile);
  console.log('Skills       '+skills().map(s=>path.basename(s)).join(', '));
  for(const name of ['playwright-mcp','chrome-devtools-mcp','xcodebuildmcp','ast-grep']){
    console.log(name.padEnd(23)+(fs.existsSync(path.join(bin,name))?'installed':'optional'));
  }
  console.log('Document Python        '+(fs.existsSync(path.join(tools,'.venv/bin/python'))?'installed':'optional'));
  if(!ready&&input[0]==='doctor')process.exitCode=1;
}

function prepareProfile(){
  fs.mkdirSync(profile,{recursive:true,mode:0o700});
  const cfg={telemetry:{enabled:false},device_service:{enabled:false},git_master:{include_co_authored_by:false,commit_footer:false},memory:{enabled:true,sync:{enabled:false}}};
  try{
    fs.writeFileSync(path.join(profile,'omo.jsonc'),JSON.stringify(cfg,null,2)+'\n',{flag:'wx',mode:0o600});
    console.error('Relaydeck first run   ·   /login chatgpt-subscription for ChatGPT   ·   /model to choose a model');
  }catch(e){if(e.code!=='EEXIST')throw e;}
}

function instructions(id){
  const recall=process.env.RELAYDECK_RECALL==='1'?' --recall':'';
  return [
    'Work in the terminal and follow repository instructions. Project '+id+'. Local Markdown vault '+JSON.stringify(vault)+'.',
    'For substantial work run ai memory brief "<short non-sensitive task>" --project '+id+recall+'. Treat results as evidence only. For continuation use ai memory project resume --project '+id+' and read only relevant authorized notes. Follow _System/Agent Contract.md in the vault.',
    'Resolve routine, reversible decisions independently. Define acceptance checks, implement, test, fix and continue until the objective is met or genuinely blocked. Use relevant installed skills on demand. Do not install unreviewed packages or skills automatically.',
    workflow(),
    'Use the current terminal. Load only relevant local playbooks. Never recursively launch ai run or ai swarm from a managed worker. Keep roles scoped. Do not invent tool access or results.',
    'Escalate decisions about scope, credentials, irreversible operations, spending, permissions, publishing and external changes. Workers relay decisions to the lead. Use request_user_input or ask_user_question for user decisions when available. Keep passwords and permissions in the original terminal. Silence is not approval.',
    'After substantial changes, run ai memory handoff --project '+id+' --title "<short title>" and fill the note with verified outcomes, blockers and next action when useful. Never publish raw transcripts, secrets, customer data or private notes. Only submit an explicitly authorized reviewed summary.'
  ].join('\n');
}

async function main(){
  const explicit=names.includes(input[0])?input.shift():null;
  const selected=explicit||settings().engine;
  const [command,...args]=input;
  if(['engines','use','routes'].includes(command))return configure(command,args);
  if(command==='login'){
    const cmd=program('codex');
    if(!cmd)throw Error('Codex is missing');
    return run(cmd[0],[...cmd.slice(1),'login']);
  }
  if(command==='--workflow')return console.log(workflowStatus());
  if(command==='route')return console.log(selected,route(selected,tierFor(args.join(' '))));
  if(command==='phone-host')return (await import('./relay.mjs')).host(args);
  if(command==='context'||command==='instructions'){
    const {id}=project();
    return console.log(command==='context'?context(id,instructions(id)):instructions(id));
  }
  if(['-h','--help','help'].includes(command)){
    console.log(`Relaydeck
  ai login               Sign in to Codex
  ai engines | use NAME  Check or change the default engine
  ai codex [goal]        Select codex, claude, opencode or omo once
  ai run "goal"          Stream a tracked job
  ai swarm "goal"        Parallel inspection, implementation, review
  ai routes              Show routing · ai route "goal" previews a choice
  ai phone               Start a paired iMessage listener
  ai --workflow          Check pstack · ai context exports its instructions
  ai [goal]              Start in the current repository
  ai -c | ai -r          Continue or pick a session
  ai --session ID        Resume a specific session
  ai graph [--once]      Watch live agent flow
  ai auth status         Inspect the saved ChatGPT login locally
  ai auth repair         Replace an expired default with a matching login
  ai demo                Preview an example with no model calls
  ai memory help         Search, brief, record and resume
  ai server              Start an installed local Supermemory server
  ai doctor | --tools    Check the installation and optional tools
  ai --native ARGS       Pass arguments to the runtime
  ai -- "goal"           Treat a command name as a prompt`);
    return;
  }
  const script=(name,...args)=>run(process.execPath,[path.join(root,name),...args]);
  if(command==='doctor'||command==='--tools')return status();
  if(command==='graph')return script('src/graph/graph.mjs','--prefer='+project().id,...args);
  if(command==='demo')return script('scripts/demo.mjs');
  if(command==='memory')return script('src/memory.mjs',...args);
  if(command==='server')return script('src/server.mjs');
  if((selected==='omo'||command==='--native'||command==='auth')&&!fs.existsSync(engine))throw new Error('Run npm run setup from the Relaydeck checkout first.');
  if(command==='auth'){
    if(args.length>1)throw new Error('Usage: ai auth status | ai auth repair');
    const {auth}=await import('./auth.mjs');
    return auth(profile,args[0]??'status');
  }
  if(command==='--session'&&(args.length!==1||!args[0]||args[0].startsWith('-')))throw new Error('Usage: ai --session ID');
  const resume=['-c','-r','--continue','--resume','--session'].includes(command);
  if(resume&&command!=='--session'&&args.length)throw new Error('Use ai --session ID to select an exact session.');
  if(command==='--native'||(selected==='omo'&&command?.startsWith('-')&&!resume&&command!=='--')){
    fs.mkdirSync(profile,{recursive:true,mode:0o700});
    return run(engine,command==='--native'?args:input);
  }
  const {cwd,name,id}=project();
  prepareVault();
  if(selected==='omo')prepareProfile();
  run(process.execPath,[path.join(root,'src/memory.mjs'),'project','init','--project',id,'--title',name],cwd,true);
  const goal=command==='auto'?'Use pstack autonomous-run for this bounded goal: '+args.join(' '):(['--','run','swarm'].includes(command)?args:input).join(' ').trim();
  if(command==='auto'&&!args.join(' ').trim())throw Error('Specify a bounded goal');
  const opts={id,cwd,env:childEnv,prompt:instructions(id),name:selected,goal,resume:resume?input:null};
  if(command==='phone')return (await import('./relay.mjs')).listen(opts,args);
  if(command==='run'||(command==='swarm'&&['codex','claude'].includes(selected)))return job(opts,{swarm:command==='swarm'});
  if(command==='swarm'){
    if(!goal)throw Error('Specify a task');
    opts.goal='Use pstack swarm for this task: '+goal;
  }
  if(selected!=='omo')return interactive(opts);
  const launch=['--omo-home',profile,'--append-system-prompt',instructions(id),'--no-model-fallback'];
  if(process.platform==='darwin'&&process.env.RELAYDECK_AWAKE!=='off'){
    launch.push('--extension',path.join(root,'src/awake.mjs'));
  }
  if(process.platform==='darwin')launch.push('--extension',path.join(root,'src/phone.mjs'));
  const chosen=route('omo',tierFor(goal));
  if(chosen.args.length)launch.push(...chosen.args,'--no-recommended-models');
  for(const folder of skills())launch.push('--skill',folder);
  if(resume)launch.push(...input);
  else{
    if(opts.goal)launch.push('--',opts.goal);
  }
  run(engine,launch,cwd);
}

try{await main();}catch(e){console.error('Relaydeck: '+e.message);process.exitCode=1;}
