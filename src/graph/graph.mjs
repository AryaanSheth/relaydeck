import {tracked} from '../tracker.mjs';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshot, isActive, profile } from './journal.mjs';
import { pollTerminals, collectRequests } from './requests.mjs';
import { Inbox } from './inbox.mjs';
import { flowLayout } from './flow.mjs';

const palette = { dim: [105,115,133], text: [215,222,233], muted: [143,156,174], green: [109,211,144], cyan: [108,214,231], red: [240,125,137], amber: [230,191,113], purple: [187,168,238] };
const colors = Object.keys(palette);
const ink = Object.fromEntries(colors.map((k,i)=>[k,i]));
const ansi = k => '\x1b[38;2;' + palette[colors[k]].join(';') + 'm';
const reset = '\x1b[0m';
const arrows = [' ','│','─','└','│','│','┌','├','─','┘','─','┴','┐','┤','┬','┼'];
const NO_COLOR = Object.hasOwn(process.env, 'NO_COLOR');
const format = new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
const display = v => String(v ?? '').normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g,' ').replace(/\p{M}/gu,'').replace(/[\p{Extended_Pictographic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu,'?');
const crop = (v,w) => {const a=Array.from(display(v));return a.length<=w?a.join(''):a.slice(0,Math.max(0,w-1)).join('')+'…';};
const paint = (s,k,enabled) => enabled ? ansi(ink[k])+s+reset : s;
const hue = state => state==='completed'?'green':state==='running'?'cyan':['failed','cancelled','stopped'].includes(state)?'red':['paused','skipped'].includes(state)?'amber':'dim';
const stateLabel = state => String(state||'unknown').replaceAll('_',' ');
const elapsed = n => {
  if(!n.startedAt)return '';
  const ms=(n.completedAt?Date.parse(n.completedAt):Date.now())-Date.parse(n.startedAt);
  if(!Number.isFinite(ms)||ms<0)return '';
  const sec=Math.floor(ms/1000);
  return sec<60?sec+'s':sec<3600?Math.floor(sec/60)+'m '+sec%60+'s':Math.floor(sec/3600)+'h '+Math.floor(sec%3600/60)+'m';
};
const runKey = r => r.project+'/'+r.id;
const projectLabel = p => p.replace(/-[a-f0-9]{10,16}$/i,'');
const timestamp = v => Number.isNaN(Date.parse(v))?'—':new Date(v).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});

function canvas(width,height){
  const size=width*height;
  const chars=Array(size).fill(' '), shades=new Uint8Array(size), blocked=new Uint8Array(size), lines=new Uint8Array(size);
  return {width,height,chars,shades,blocked,lines,at:(x,y)=>y*width+x};
}
function put(c,x,y,char,color='text'){
  if(x<0||y<0||x>=c.width||y>=c.height)return;
  const index=c.at(x,y);c.chars[index]=char;c.shades[index]=ink[color];
}
function write(c,x,y,value,color='text',limit=c.width-x){
  for(const [i,ch] of Array.from(crop(value,limit)).entries())put(c,x+i,y,ch,color);
}
function markRect(c,r){for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++)c.blocked[c.at(x,y)]=1;}
function connect(c,a,b,color){
  const from=c.at(a[0],a[1]),to=c.at(b[0],b[1]);
  let m,n;
  if(b[0]>a[0]){m=2;n=8;}else if(b[0]<a[0]){m=8;n=2;}else if(b[1]>a[1]){m=4;n=1;}else{m=1;n=4;}
  for(const [index,mask] of [[from,m],[to,n]]){
    if(c.lines[index] && c.shades[index]!==ink[color])c.shades[index]=ink.dim;
    else c.shades[index]=ink[color];
    c.lines[index]|=mask;
    c.chars[index]=arrows[c.lines[index]];
  }
}
function route(c,a,b){
  const start=c.at(...a),end=c.at(...b);
  const prev=new Int32Array(c.width*c.height);prev.fill(-1);prev[start]=start;
  const queue=[start];
  for(let i=0;i<queue.length;i++){
    const p=queue[i];if(p===end)break;const x=p%c.width,y=Math.floor(p/c.width);
    const next=[[x+1,y],[x,y+(b[1]>=y?1:-1)],[x,y+(b[1]>=y?-1:1)],[x-1,y]];
    for(const [nx,ny] of next){
      if(nx<0||nx>=c.width||ny<2||ny>=c.height||nx<a[0]-1||nx>b[0]+1)continue;
      const ni=c.at(nx,ny);if(prev[ni]!==-1||c.blocked[ni])continue;
      prev[ni]=p;queue.push(ni);
    }
  }
  if(prev[end]===-1)return [];
  const result=[];let p=end;
  while(p!==start){result.push([p%c.width,Math.floor(p/c.width)]);p=prev[p];}
  result.push(a);return result.reverse();
}
function drawCard(c,r,node,inbound,outbound){
  const color=node.ownerMissing?'dim':hue(node.state), border=node.state==='unknown'?'dim':color;
  for(let y=r.y+1;y<r.y+r.h-1;y++){
    put(c,r.x,y,'│',border);put(c,r.x+r.w-1,y,'│',border);
    for(let x=r.x+1;x<r.x+r.w-1;x++)put(c,x,y,' ');
  }
  put(c,r.x,r.y,'╭',border);put(c,r.x+r.w-1,r.y,'╮',border);
  put(c,r.x,r.y+r.h-1,'╰',border);put(c,r.x+r.w-1,r.y+r.h-1,'╯',border);
  for(let x=r.x+1;x<r.x+r.w-1;x++){put(c,x,r.y,'─',border);put(c,x,r.y+r.h-1,'─',border);}
  if(inbound)put(c,r.x,r.y+2,'┤',border);
  if(outbound)put(c,r.x+r.w-1,r.y+2,'├',border);
  const textWidth=r.w-4;
  write(c,r.x+2,r.y+1,(node.state==='running'?'◉':node.state==='completed'?'●':node.state==='failed'?'×':'○')+' '+(node.label||node.id),node.state==='running'?'cyan':'text',textWidth);
  const end=terminalTime(node);
  write(c,r.x+2,r.y+2,stateLabel(node.state)+(node.ownerMissing?' · owner gone':end?' · '+end:''),color,textWidth);
  write(c,r.x+2,r.y+3,[node.category,node.model?.split('/').at(-1)].filter(Boolean).join(' · ')||'worker','muted',textWidth);
  const stats=[node.pids?.[0]?'#'+node.pids[0]:'',node.tool,node.tokens!==null?format.format(node.tokens)+' tok':'',node.attempt>1?'retry '+(node.attempt-1):''].filter(Boolean).join(' · ');
  if(stats)write(c,r.x+2,r.y+4,stats,'muted',textWidth);
}
function terminalTime(node){return node.state==='running'||node.completedAt?elapsed(node):'';}
export function layout(run,columns=120,options={}){
  if(run.kind==='tasks')return flowLayout(run,columns,{canvas,put,write,connect,elapsed:terminalTime,hue,crop},options);
  const waves=run.waves.filter(w=>w.nodeIds.length),count=Math.max(1,waves.length),gap=7,cardH=6,rowGap=2;
  const cardW=Math.min(34,Math.max(22,Math.floor((Math.max(20,columns)-4-(count-1)*gap)/count)));
  const width=4+count*cardW+(count-1)*gap,height=5+Math.max(1,...waves.map(w=>w.nodeIds.length))*(cardH+rowGap);
  const c=canvas(width,height), placements=new Map(), nodes=new Map(run.nodes.map(n=>[n.id,n]));
  for(const [i,wave] of waves.entries()){
    const x=2+i*(cardW+gap),items=wave.nodeIds.map(id=>nodes.get(id)).filter(Boolean);
    const done=items.filter(n=>n.state==='completed').length,running=items.filter(n=>n.state==='running').length;
    write(c,x,0,(run.kind==='tasks'?'Depth ':'Wave ')+String(i+1).padStart(2,'0')+'  '+done+'/'+items.length+(running?' · '+running+' live':''),'muted',cardW);
    for(let j=0;j<cardW;j++)put(c,x+j,1,'─',running?'cyan':'dim');
    items.forEach((node,j)=>{const r={x,y:3+j*(cardH+rowGap),w:cardW,h:cardH,node};placements.set(node.id,r);markRect(c,r);});
  }
  const connectedIn=new Set(),connectedOut=new Set();let connectedEdges=0;
  for(const edge of run.edges){
    const s=placements.get(edge.from),t=placements.get(edge.to);
    if(!s||!t||s.x>=t.x)continue;
    const a=[s.x+s.w,s.y+2],b=[t.x-1,t.y+2],color=hue(s.node.state);
    let points=[];
    if(t.x-s.x===cardW+gap){
      const lane=Math.min(b[0],a[0]+2);
      for(let x=a[0];x<=lane;x++)points.push([x,a[1]]);
      const step=b[1]>=a[1]?1:-1;
      for(let y=a[1]+step;y!==b[1]+step;y+=step)points.push([lane,y]);
      for(let x=lane+1;x<=b[0];x++)points.push([x,b[1]]);
    }else points=route(c,a,b);
    if(!points.length)continue;
    points.unshift([a[0]-1,a[1]]);points.push([b[0]+1,b[1]]);
    for(let j=1;j<points.length;j++)connect(c,points[j-1],points[j],color);
    connectedOut.add(edge.from);connectedIn.add(edge.to);connectedEdges++;
  }
  for(const [id,r] of placements)drawCard(c,r,r.node,connectedIn.has(id),connectedOut.has(id));
  return {...c,connectedEdges};
}
export function renderRows(c,{x=0,y=0,width=c.width,height=c.height,color=false}={}){
  const result=[];
  for(let row=y;row<Math.min(c.height,y+height);row++){
    let line='',last=-1;
    for(let col=x;col<Math.min(c.width,x+width);col++){
      const index=c.at(col,row),shade=c.shades[index];
      if(color && shade!==last){line+=ansi(shade);last=shade;}
      line+=c.chars[index];
    }
    result.push(line+(color?reset:''));
  }
  return result;
}

export function choose(runs,project){
  return project?runs.filter(r=>r.project.startsWith(project)):runs;
}
export function latestRun(runs){
  return runs.find(isActive)||runs[0];
}
const openRun=r=>isActive(r)||r.lead?.open||r.lead?.pids?.length||r.nodes?.some(n=>n.pids?.length);
export function liveViews(runs,preferred=''){
  const active=runs.filter(openRun);
  return active.filter(r=>r.nodes.length||!active.some(d=>d.sessionId===r.sessionId&&d.kind==='dag'))
    .sort((a,b)=>Number(isActive(b))-Number(isActive(a))||Number(b.project.startsWith(preferred))-Number(a.project.startsWith(preferred))||Number(b.kind==='dag')-Number(a.kind==='dag'));
}

function sectionTitle(run,width){
  const live=run.nodes.filter(n=>n.state==='running'&&!n.ownerMissing).length;
  const waiting=run.nodes.filter(n=>['pending','queued','starting'].includes(n.state)).length;
  const failed=run.nodes.filter(n=>n.state==='failed').length;
  const done=run.nodes.filter(n=>n.state==='completed').length;
  const session=run.sessionId?.slice(0,8);
  const label=run.kind==='dag'?run.name:run.nodes.length?'Agent flow':'Lead session';
  const state=run.ownerMissing?'owner gone':live?live+' running':run.state==='paused'?'paused':run.lead?.open?'session open':stateLabel(run.state);
  const counts=[state,waiting?waiting+' queued':'',done?done+' done':'',failed?failed+' failed':''].filter(Boolean).join('  ·  ');
  const prefix=projectLabel(run.project)+'  /  ';
  return crop(prefix+crop(label,Math.max(10,width-prefix.length-counts.length-18))+(session&&width>88?'  '+session:'')+'    '+counts,width);
}

function activityLine(r,width){
  const snapshot=r.control;
  const plan=r.lead?.plan;
  const parts=[];
  const issue=r.lead?.problem;
  if(issue?.kind==='auth')parts.push('Sign-in failed · check ai auth status');
  if(issue?.kind==='silent')parts.push('Provider silent ×'+issue.count+' · check sleep or connection');
  const state=snapshot?.status||r.lead?.phase;
  if(state&&!issue)parts.push('Lead '+state);
  if(plan?.total)parts.push([plan.name,plan.done+'/'+plan.total+' tasks done'].filter(Boolean).join('  ·  '));
  if(snapshot){
    if(snapshot.effort)parts.push(snapshot.effort+' effort');
    if(snapshot.context!==null)parts.push(snapshot.context+'% context');
    if(snapshot.queue)parts.push(snapshot.queue+' queued');
  }else if(r.lead?.open&&r.lead.latest)parts.push('Last action '+r.lead.latest);
  return crop(parts.join('  ·  '),width);
}

export function dashboard(views,{width=119,height=Infinity,color=false,checked='',manual=false,x=0,y=0,project='',fold=null,notice='',offline=false}={}){
  const total=views.reduce((s,r)=>s+r.nodes.filter(n=>n.state==='running'&&!n.ownerMissing).length,0);
  const pids=new Set(views.flatMap(r=>[r.lead?.pid,...(r.lead?.pids||[]),...r.nodes.flatMap(n=>n.pids||[])]).filter(Boolean));
  const label=manual?'HISTORY   r to follow':'LIVE';
  const summary=[label,total+' worker'+(total===1?'':'s')+' running',offline?'Inbox read-only':'',pids.size?pids.size+' tracked PID'+(pids.size===1?'':'s'):'',checked?timestamp(checked):''].filter(Boolean).join('  ·  ');
  const title=crop('RELAYDECK   '+summary,width);
  const panels=views.map(run=>({run,c:layout(run,width),info:activityLine(run,width)}));
  const panelHeight=p=>p.c.height+2+Number(!!p.info);
  const available=height-4-Number(!!notice);
  let overflow=panels.reduce((sum,p)=>sum+panelHeight(p),0)-available;
  const compact=fold??(overflow>0);
  if(compact){
    const candidates=panels.flatMap(panel=>(panel.c.foldable||[]).map(g=>({...g,panel})));
    candidates.sort((a,b)=>Number(a.init)-Number(b.init)||a.at-b.at);
    for(const {panel,index,lines} of candidates){
      if(fold!==true&&overflow<=0)break;
      (panel.hidden??=new Set()).add(index);
      overflow-=lines;
    }
    for(const p of panels)if(p.hidden)p.c=layout(p.run,width,{fold:p.hidden});
  }
  const content=panels.reduce((n,p)=>n+panelHeight(p),0);
  const maxWidth=Math.max(width,...panels.map(p=>p.c.width));
  const visible=Number.isFinite(height)?Math.max(1,available):Infinity;
  const maxY=Math.max(0,content-visible),maxX=Math.max(0,maxWidth-width);
  const left=Math.max(0,Math.min(x,maxX)),top=Math.max(0,Math.min(y,maxY));
  const lines=[paint(title,manual?'amber':'cyan',color),paint('─'.repeat(width),'dim',color)];
  if(notice)lines.push(paint(crop(notice,width),'amber',color));
  if(!panels.length){
    lines.push('',crop('Waiting for agent activity'+(project?' in '+projectLabel(project):'')+'.',width));
  }
  let pos=0;
  for(const {run,c,info} of panels){
    if(pos>=top&&pos<top+visible)lines.push(paint(sectionTitle(run,width),'text',color));
    pos++;
    if(info){
      if(pos>=top&&pos<top+visible)lines.push(paint(info,run.lead?.problem?'amber':'muted',color));
      pos++;
    }
    const start=Math.max(0,top-pos),end=Math.min(c.height,top+visible-pos);
    if(end>start)lines.push(...renderRows(c,{x:Math.min(left,Math.max(0,c.width-width)),y:start,width:Number.isFinite(height)?width:c.width,height:end-start,color}));
    pos+=c.height;
    if(pos>=top&&pos<top+visible)lines.push('');
    pos++;
  }
  if(Number.isFinite(height)){
    while(lines.length<height-2)lines.push('');
    const position=maxY?'   '+(top+1)+'–'+Math.min(top+visible,content)+'/'+content:'';
    const help=(maxY?'↑↓ scroll   ':'')+(maxX?'←→ pan   ':'')+(compact?'g expand':'g fold')+'   i inbox   [ ] history   r live   q quit'+position;
    lines.push(paint(crop(help,width),'muted',color));
  }
  return {lines,x:left,y:top,maxY,maxX,compact};
}

function main(){
  const args=process.argv.slice(2);
  if(args.some(x=>!['--once','--all'].includes(x)&&!x.startsWith('--project=')&&!x.startsWith('--prefer=')))throw new Error('Usage: ai graph [--once] [--all] [--project=ID]');
  const project=args.includes('--all')?'':args.find(x=>x.startsWith('--project='))?.slice(10)||'';
  const preferred=args.find(x=>x.startsWith('--prefer='))?.slice(9)||project;
  const interactive=process.stdin.isTTY&&process.stdout.isTTY&&!args.includes('--once'),color=process.stdout.isTTY&&!NO_COLOR;
  let runs=[],selected='',manual=false,offsetX=0,offsetY=0,closed=false,timer,fetchedAt='',fold=null,compact=false;
  let offline=false,refreshing=false;
  const inbox=new Inbox(()=>render());
  const load=async()=>{
    if(refreshing||closed)return;
    refreshing=true;
    try{
      const data=snapshot(undefined,project);
      const next=choose([...tracked(),...data.runs],project);
      const leads=new Map();
      for(const r of next)if(r.lead?.open)leads.set(r.sessionId,{requests:r.lead.requests||[],project:r.project});
      const controls=leads.size?await pollTerminals(profile,leads):new Map();
      if(closed)return;
      offline=controls.size<leads.size;
      for(const run of next)run.control=controls.get(run.sessionId);
      runs=next;
      fetchedAt=data.fetchedAt;
      inbox.update(collectRequests(leads,controls));
      if(manual&&!runs.some(r=>runKey(r)===selected))manual=false;
    }finally{refreshing=false;}
  };
  const render=()=>{
    if(closed)return;
    const width=Math.max(20,(process.stdout.columns||120)-1),height=interactive?Math.max(8,process.stdout.rows||24):Infinity;
    if(inbox.current){
      const rows=inbox.screen(width,height);
      process.stdout.write('\x1b[H'+rows.map((l,i)=>(i===0?paint(l,'cyan',color):l)+'\x1b[K').join('\r\n')+'\x1b[J');
      return;
    }
    const views=manual?runs.filter(r=>runKey(r)===selected):liveViews(runs,preferred);
    const panel=dashboard(views,{width,height,color,checked:fetchedAt,manual,x:offsetX,y:offsetY,project,fold,notice:inbox.summary(),offline});
    compact=panel.compact;
    offsetX=panel.x;offsetY=panel.y;
    if(!interactive){process.stdout.write(panel.lines.map(l=>l.trimEnd()).join('\n')+'\n');return;}
    process.stdout.write('\x1b[H'+panel.lines.slice(0,height-1).map(l=>l+'\x1b[K').join('\r\n')+'\x1b[J');
  };
  if(!interactive){return load().then(render);}
  const exit=()=>{if(closed)return;closed=true;clearInterval(timer);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write(reset+'\x1b[?2004l\x1b[?25h\x1b[?1049l');};
  const fail=e=>{exit();console.error('ai graph: '+e.message);process.exitCode=1;};
  process.once('SIGINT',exit);process.once('SIGTERM',exit);process.once('SIGHUP',exit);process.once('exit',exit);
  readline.emitKeypressEvents(process.stdin);process.stdin.setRawMode(true);process.stdin.resume();
  process.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?2004h');
  process.stdin.on('keypress',(str,key={})=>{
    if(key.ctrl&&key.name==='c')return exit();
    if(inbox.key(str,key)){render();return;}
    if(key.name==='q'||key.name==='escape')return exit();
    const idx=runs.findIndex(r=>runKey(r)===selected);
    if(str==='['||str===']'){
      if(runs.length){
        const next=manual?(idx+(str===']'?1:-1)+runs.length)%runs.length:Math.max(0,runs.findIndex(r=>!openRun(r)));
        manual=true;selected=runKey(runs[next]);offsetX=0;offsetY=0;
      }
    }else if(key.name==='left')offsetX-=8;
    else if(key.name==='right')offsetX+=8;
    else if(key.name==='up')offsetY-=2;
    else if(key.name==='down')offsetY+=2;
    else if(key.name==='pageup')offsetY-=12;
    else if(key.name==='pagedown')offsetY+=12;
    else if(key.name==='g'){fold=!compact;offsetY=0;}
    else if(key.name==='r'){manual=false;fold=null;offsetX=0;offsetY=0;load().then(render).catch(fail);}
    render();
  });
  process.stdout.on('resize',render);
  const refresh=()=>load().then(render).catch(fail);
  refresh();timer=setInterval(refresh,2000);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))Promise.resolve(main()).catch(e=>{console.error('ai graph: '+e.message);process.exitCode=1;});
