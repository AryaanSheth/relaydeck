import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {home} from './paths.mjs';

const folder=path.join(home,'runs');
const now=()=>new Date().toISOString();
export function track(project,name,stages){
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const id=randomUUID(),file=path.join(folder,id+'.json');
  const nodes=stages.flat().map(label=>({id:label,label,state:'pending',tokens:null,pids:[]}));
  const subagents=new Map();
  const data={kind:'dag',id,sessionId:id,owner:process.pid,name,project,state:'running',createdAt:now(),nodes,
    waves:stages.map(nodeIds=>({nodeIds})),edges:[],activity:[],criticalPath:[]};
  function save(){
    data.updatedAt=now();
    fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  save();
  const timer=setInterval(save,5000);
  timer.unref();
  return {
    observe(parent,item){
      if(item?.type!=='collab_tool_call')return;
      for(const [key,value] of Object.entries(item.agents_states||{})){
        if(!/^[a-zA-Z0-9_-]{4,128}$/.test(key))continue;
        const ref=parent+'/'+key;
        let node=subagents.get(ref);
        if(!node){
          if(item.tool!=='spawn_agent'||subagents.size>=64)continue;
          const index=data.waves.findIndex(w=>w.nodeIds.includes(parent))+1;
          const wave=data.waves[index]??={nodeIds:[]};
          node={id:ref,label:'Agent '+key.slice(0,8),category:'codex',startedAt:now(),tokens:null,pids:[],state:'running'};
          nodes.push(node);
          subagents.set(ref,node);
          wave.nodeIds.push(ref);
          data.edges.push({from:parent,to:ref});
        }
        const status=typeof value==='string'?value:value?.status;
        node.state=({completed:'completed',failed:'failed',errored:'failed',running:'running',pending_init:'pending',shutdown:'stopped'})[status]||node.state;
        if(!['pending','running'].includes(node.state))node.completedAt=now();
        save();
      }
    },
    start(label,category,model,pid,parents=[]){
      const n=nodes.find(x=>x.id===label);
      Object.assign(n,{state:'running',category,model,pids:pid?[pid]:[],startedAt:now()});
      for(const from of parents)data.edges.push({from,to:label});
      save();
      return (state,tokens=null,tool='')=>{
        Object.assign(n,{state,tokens,tool});
        if(state!=='running')Object.assign(n,{completedAt:now(),pids:[]});
        save();
      };
    },
    finish(success){
      clearInterval(timer);
      data.state=success?'completed':'failed';
      for(const n of nodes)if(['pending','running'].includes(n.state)){
        n.state=subagents.has(n.id)?'unknown':n.state==='running'?'failed':'skipped';
        n.pids=[];
      }
      save();
    }
  };
}

export function tracked(){
  if(!fs.existsSync(folder))return [];
  const results=[];
  for(const file of fs.readdirSync(folder).filter(f=>/^[a-f0-9-]{36}\.json$/.test(f))){
    try{
      const run=JSON.parse(fs.readFileSync(path.join(folder,file),'utf8'));
      if(run.state==='running'){
        let dead=Date.now()-Date.parse(run.updatedAt)>30000;
        try{process.kill(run.owner,0);}catch(e){if(e.code==='ESRCH')dead=true;}
        if(dead){
          run.state='stopped';
          for(const node of run.nodes){
            node.pids=[];
            if(['running','pending'].includes(node.state))node.state='stopped';
          }
        }
      }
      results.push(run);
    }catch{}
  }
  return results.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
