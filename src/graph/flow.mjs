import { sections } from './sections.mjs';
const active = n => !n.ownerMissing && ['running','pending','queued','starting','paused'].includes(n.state);
const received = n => !active(n) && !!(n.receivedAt || n.notified);
const millis = v => Number.isFinite(Date.parse(v)) ? Date.parse(v) : 0;
const clock = v => millis(v) ? new Date(v).toLocaleTimeString('en-GB',{hour12:false}) : '';
const model = v => v?.split('/').at(-1) || '';
const compact = new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
const ago = at => {
  if(!millis(at))return '';
  const s=Math.max(0,Math.floor((Date.now()-millis(at))/1000));
  return s<60?s+'s':s<3600?Math.floor(s/60)+'m':Math.floor(s/3600)+'h';
};

export function orderedBranches(run){
  const nodes=new Map(run.nodes.map(n=>[n.id,n]));
  const children=new Map();
  for(const n of run.nodes){
    const parent=n.parentId||n.dependsOn?.[0];
    const key=parent&&parent!==n.id&&nodes.has(parent)?parent:'';
    if(!children.has(key))children.set(key,[]);
    children.get(key).push(n);
  }
  const rows=[],seen=new Set();
  const walk=(node,ancestors,last)=>{
    if(seen.has(node.id))return;
    seen.add(node.id);
    rows.push({node,ancestors,last});
    const kids=children.get(node.id)||[];
    kids.forEach((kid,i)=>walk(kid,[...ancestors,node.id],i===kids.length-1));
  };
  for(const siblings of children.values())siblings.sort((a,b)=>millis(a.createdAt||a.dispatchedAt||a.startedAt)-millis(b.createdAt||b.dispatchedAt||b.startedAt)||a.id.localeCompare(b.id));
  for(const n of children.get('')||[])walk(n,[],false);
  for(const n of run.nodes)if(!seen.has(n.id))walk(n,[],false);
  return rows;
}

export function flowLayout(run,columns,tools,{fold=false}={}){
  const {canvas,put,write,connect,elapsed,hue,crop}=tools;
  const rows=orderedBranches(run);
  const width=Math.max(72,columns);
  const label=n=>n.label||n.id;
  const project=run.project?.replace(/-[a-f0-9]{10,16}$/i,'')||'';
  const short=n=>label(n).toLowerCase().startsWith(project.toLowerCase()+'-')?label(n).slice(project.length+1):label(n);
  const names=new Map(run.nodes.map(n=>[n.id,short(n)]));
  const handoffs=(run.transfers||[]).filter(e=>names.has(e.to)&&(!e.from||names.has(e.from)));
  const links=new Map();
  for(const e of handoffs){
    const key=e.from+'/'+e.to;
    links.set(key,{...e,count:(links.get(key)?.count||0)+1});
  }
  const transfers=[...links.values()].sort((a,b)=>millis(b.at)-millis(a.at));
  const paths=rows.flatMap(({node})=>(node.pids||[]).map(pid=>({node,pid})));
  const leadPids=run.lead?.pids||[];
  const groups=sections(rows,short);
  const step=rows.length<=4&&groups.length===1?2:1;
  const items=[];
  for(const [index,group] of groups.entries()){
    const collapsed=group.canFold&&(fold===true||fold instanceof Set&&fold.has(index));
    items.push({group,collapsed});
    if(!collapsed)items.push(...group.rows);
  }
  const top=2;
  const bottom=top+Math.max(0,items.length-1)*step;
  const tail=Math.max(bottom+2,rows.length?7:3);
  const c=canvas(width,tail+transfers.length+paths.length+leadPids.length+(transfers.length+paths.length+leadPids.length?1:0));
  let connectedEdges=0;
  const segments=(points,color)=>{
    for(let j=1;j<points.length;j++){
      const [x,y]=points[j-1],[u,v]=points[j],dx=Math.sign(u-x),dy=Math.sign(v-y);
      for(let i=0;i<Math.max(Math.abs(u-x),Math.abs(v-y));i++)connect(c,[x+i*dx,y+i*dy],[x+(i+1)*dx,y+(i+1)*dy],color);
    }
  };
  const line=(x,y,end,color)=>{if(end>x)segments([[x,y],[end,y]],color);};
  const leadW=width>=114?18:width>=88?14:10;
  const origin=leadW+4;
  const resultW=width>=108?19:width>=90?14:10;
  const sink=width-resultW-3;
  const region=sink-origin;
  const infoW=region>=90?24:region>=65?18:region>=50?14:10;
  const roleW=region>=104?31:region>=78?16:region>=68?12:0;
  const statusW=region>=65?19:region>=48?15:10;
  const agentW=Math.max(12,region-infoW-roleW-statusW-4);
  const statusX=origin+agentW;
  const infoX=statusX+statusW+roleW;
  const colTitle=(x,s,max)=>write(c,x,0,s,'muted',max);
  colTitle(0,'Lead',leadW);
  colTitle(origin+1,'Agent',agentW-1);
  colTitle(statusX,'Status',statusW);
  if(roleW)colTitle(statusX+statusW,roleW>=27?'Role / model':'Role',roleW);
  colTitle(infoX,infoW>=18?'Last tool / usage':'Activity',infoW);
  colTitle(sink+3,'Return',resultW);
  const rootRows=[],returnRows=[],position=new Map();
  const returned=rows.filter(r=>received(r.node)&&!r.ancestors.length).length;
  const lead=run.lead||{};
  const center=Math.max(top+1,Math.floor((bottom+top)/2));
  const hub=(x,y,w,lines,color,input)=>{
    const h=lines.length+2,y0=y-Math.floor(h/2);
    for(let i=0;i<h;i++){
      const edge=i===0||i===h-1;
      put(c,x,y0+i,i===0?'╭':i===h-1?'╰':input&&y0+i===y?'┤':'│',color);
      put(c,x+w-1,y0+i,i===0?'╮':i===h-1?'╯':!input&&y0+i===y?'├':'│',color);
      if(edge)for(let k=1;k<w-1;k++)put(c,x+k,y0+i,'─',color);
      else write(c,x+(w>10?2:1),y0+i,lines[i-1],i===1?'text':color,w-(w>10?3:2));
    }
  };
  if(!rows.length){
    write(c,0,2,['Lead',lead.pid?'PID '+lead.pid:'',lead.model,lead.latest?'last '+lead.latest:'','No workers dispatched'].filter(Boolean).join('  ·  '),'text');
  }else{
    items.forEach(({node:n,ancestors,group,collapsed},i)=>{
      const y=top+i*step;
      if(group){
        const color=group.failed?'amber':group.live?'cyan':'muted';
        const when=group.at?clock(new Date(group.at).toISOString()):'';
        const title=[when,group.title,group.done+'/'+group.rows.length+' done',group.live?group.live+' active':'',group.failed?group.failed+' failed':''].filter(Boolean).join('  ·  ');
        const text=(collapsed?'▸ ':'▾ ')+title;
        const limit=sink-origin-2;
        write(c,origin,y,text,color,limit);
        if(text.length+4<limit)line(origin+text.length+1,y,sink-2,'dim');
        if(collapsed){
          rootRows.push({y,color:'green'});
          if(group.returned){line(sink-2,y,sink,'green');returnRows.push(y);}
        }
        return;
      }
      const offset=Math.min(ancestors.length*4,Math.max(0,agentW-10)),x=origin+offset;
      const color=n.ownerMissing?'dim':n.activity?.warning?'amber':hue(n.state);
      position.set(n.id,{x,y});
      const parent=position.get(ancestors.at(-1));
      if(parent){
        segments([[parent.x+1,parent.y+1],[parent.x+1,y],[x-1,y]],color);
        if(y===parent.y+1)put(c,parent.x+1,y,'╰',color);
        connectedEdges++;
      }else rootRows.push({y,color});
      put(c,x-1,y,'▶',color);
      const symbol=n.ownerMissing?'?':n.state==='running'?'◉':n.state==='completed'?'●':n.state==='failed'?'×':'○';
      put(c,x+1,y,symbol,color);
      write(c,x+3,y,short(n),active(n)?'cyan':'text',Math.max(1,agentW-offset-4));
      const state=n.ownerMissing?'owner gone':n.activity?.warning||n.state;
      const duration=elapsed(n);
      const full=statusW>=15&&duration?state+' '+duration:state;
      const timing=full.length<statusW?full:duration&&statusW>=15?state+' '+duration.split(' ')[0]:state;
      write(c,statusX,y,timing,color,statusW-1);
      if(roleW){
        const modelId=roleW>=27?model(n.model):'';
        const role=modelId?crop(n.category,Math.max(1,roleW-modelId.length-5)):n.category;
        write(c,statusX+statusW,y,[role,modelId].filter(Boolean).join(' · '),'muted',roleW-1);
      }
      let info='';
      if(active(n)){
        const a=n.activity;
        const age=ago(a?.at);
        info=[a?.warning?'':a?.action,age?age+' ago':''].filter(Boolean).join(' ');
        if(!info)info=n.execution==='in-process'?'in process':n.execution==='process'?'process':duration;
      }else if(Number.isFinite(n.tokens))info=compact.format(n.tokens)+' tok';
      else if(n.completedAt)info=clock(n.completedAt);
      write(c,infoX,y,info,'muted',infoW-1);
      if(received(n)){
        if(ancestors.length)write(c,sink+1,y,'→ '+names.get(ancestors.at(-1)),'green',resultW+1);
        else{
          const begin=Math.min(sink-2,infoX+Math.min(info.length,infoW-1)+1);
          line(begin,y,sink,'green');
          returnRows.push(y);
        }
      }else if(n.pids?.length)write(c,sink+1,y,'→ '+n.pids.length+' proc','cyan',resultW+1);
      else if(n.activity?.warning)write(c,sink+1,y,'last error','amber',resultW+1);
      else if(n.state==='completed')write(c,sink+1,y,'finished','muted',resultW+1);
    });
    const trunk=leadW+1;
    segments([[trunk,Math.min(center,rootRows[0].y)],[trunk,Math.max(center,rootRows.at(-1).y)]],'muted');
    line(leadW-1,center,trunk,'cyan');
    for(const {y,color} of rootRows){
      line(trunk,y,origin-2,color);
      connectedEdges++;
    }
    const leadLines=['Lead'];
    if(lead.pid)leadLines.push(leadW>=14?'PID '+lead.pid:String(lead.pid));
    if(lead.model&&leadW>=14)leadLines.push(lead.model);
    hub(0,center,leadW,leadLines,lead.open||rows.some(r=>active(r.node))?'cyan':'muted',false);
    if(returnRows.length){
      const target=Math.max(top+1,Math.min(tail-3,Math.round((returnRows[0]+returnRows.at(-1))/2)));
      segments([[sink,Math.min(target,returnRows[0])],[sink,Math.max(target,returnRows.at(-1))]],'green');
      line(sink,target,sink+2,'green');
      put(c,sink+2,target,'▶','green');
      hub(sink+3,target,resultW,['Lead',resultW>=14?returned+' received':returned+' back'],'green',true);
    }
  }
  let lineY=tail;
  if(transfers.length||paths.length||leadPids.length){
    for(let x=0;x<width;x++)put(c,x,lineY,'─','dim');
    lineY++;
  }
  for(const {node,pid} of [...paths,...leadPids.map(pid=>({node:null,pid}))]){
    const parent=node?short(node):'Lead';
    write(c,0,lineY,'Process','muted',9);
    write(c,10,lineY++,parent+' ──→ PID '+pid,'cyan');
  }
  for(const e of transfers){
    const from=e.from?names.get(e.from):'Lead';
    const to=names.get(e.to);
    const limit=Math.floor((width-38)/2);
    write(c,0,lineY,clock(e.at),'muted',9);
    write(c,10,lineY++,crop(from,limit)+' ──message'+(e.count>1?' ×'+e.count:'')+'──→ '+crop(to,limit),'text');
  }
  const foldable=groups.flatMap((g,index)=>g.canFold?[{index,at:g.at,lines:g.rows.length*step,init:g.title==='Init'}]:[]);
  return {...c,connectedEdges,returnEdges:returnRows.length,groups:groups.length,foldable};
}
