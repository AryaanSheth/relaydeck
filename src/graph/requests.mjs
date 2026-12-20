import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';

const text=v=>typeof v==='string'?v.trim():'';
const privateQuestion=q=>q?.secret===true||q?.sensitive===true||q?.isSecret===true||q?.type==='password';
const secretWords=/\b(password|passphrase|api[ _-]?key|private[ _-]?key|access[ _-]?token|one[ -]?time[ -]?(code|password)|secret key|recovery code|credentials)\b/i;
const array=x=>Array.isArray(x)?x:[];
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\x00-\x1f\x7f]/.test(x);
export function questionRecord(id,data,variant='native'){
  if(!validId(id)||!data)return null;
  const list=array(data.questions);
  const restricted={id,private:true,questions:[]};
  if(!list.length||list.length>8||privateQuestion(data))return restricted;
  const questions=[];
  for(const [i,q] of list.entries()){
    const key=variant==='ask_user_question'?'q'+(i+1):text(q?.id);
    if(!validId(key)||['__proto__','constructor','prototype'].includes(key)||questions.some(v=>v.id===key)||!text(q?.question)||privateQuestion(q))return restricted;
    const options=array(q.options).map(o=>({label:text(o?.label),description:text(o?.description)}));
    if(options.length>9||options.some(o=>!o.label))return restricted;
    const entry={id:key,question:text(q.question),header:text(q.header),multi:q.multiSelect===true,options};
    if(secretWords.test(JSON.stringify(entry)))return restricted;
    questions.push(entry);
  }
  return {id,questions};
}

export function trackQuestion(x,calls,opened){
  const m=x.message;
  if(m?.role==='assistant'){
    for(const c of array(m.content)){
      if(c?.type!=='toolCall'||!['ask_user_question','request_user_input'].includes(c.name))continue;
      const item=questionRecord(c.id,c.arguments,c.name);
      if(item)calls.set(item.id,item);
    }
  }
  if(x.customType==='ask-user:question'&&validId(x.data?.requestId)){
    const id=x.data.requestId;
    opened.set(id,calls.get(id)||{id,private:true,questions:[]});
  }
  if(x.customType==='ask-user:settlement')opened.delete(x.data?.requestId);
  if(m?.role==='toolResult'&&m.details?.status!=='pending')opened.delete(m.toolCallId);
}

function owned(s){
  return s.uid===process.getuid()&&!(s.mode&0o077);
}
export function endpoints(root){
  const agent=path.resolve(root,'agent');
  const name='senpi-rpc-'+crypto.createHash('sha256').update(agent).digest('hex').slice(0,8);
  const dirs=new Set([path.join(agent,'rpc','tui'),path.join(process.env.TMPDIR||'/tmp',name),path.join('/tmp',name)]);
  const files=new Set();
  for(const folder of dirs){
    try{
      const stat=fs.lstatSync(folder);
      if(!stat.isDirectory()||!owned(stat))continue;
      for(const file of fs.readdirSync(folder)){
        if(/^t-[a-f0-9]{16}\.sock$/.test(file))files.add(path.join(fs.realpathSync(folder),file));
      }
    }catch{}
  }
  return [...files];
}

export async function terminal(socketPath,operation){
  const dir=fs.lstatSync(path.dirname(socketPath)),sock=fs.lstatSync(socketPath);
  if(!owned(dir)||!dir.isDirectory()||!owned(sock)||!sock.isSocket())throw new Error('Untrusted OMO terminal');
  const socket=net.createConnection(socketPath);
  const pending=new Map();
  let buffer='',questionIds,ended=false;
  const fail=()=>{
    ended=true;
    for(const {reject} of pending.values())reject(new Error('OMO connection closed'));
    pending.clear();
    socket.destroy();
  };
  const timeout=setTimeout(fail,2300);
  socket.on('error',fail).on('close',fail);
  socket.setEncoding('utf8');
  socket.on('data',chunk=>{
    buffer+=chunk;
    if(buffer.length>4*1024*1024)return fail();
    let i;
    while((i=buffer.indexOf('\n'))!==-1){
      const line=buffer.slice(0,i);
      buffer=buffer.slice(i+1);
      let frame;
      try{frame=JSON.parse(line);}catch{return fail();}
      if(frame?.type==='session_control_event'&&frame.kind==='question')questionIds=array(frame.data?.pending).filter(validId);
      if(frame?.type!=='response')continue;
      const p=pending.get(frame.id);
      if(!p||p.type!==frame.command)continue;
      pending.delete(frame.id);
      if(frame.success===true)p.resolve(frame.data||{});
      else p.reject(new Error('OMO declined the request'));
    }
  });
  const send=(type,fields={})=>new Promise((resolve,reject)=>{
    if(ended)return reject(new Error('Connection ended'));
    const id=crypto.randomUUID();
    pending.set(id,{type,resolve,reject});
    socket.write(JSON.stringify({...fields,id,type})+'\n');
  });
  try{
    await new Promise((resolve,reject)=>{
      socket.once('connect',resolve);
      socket.once('close',()=>reject(new Error('OMO terminal unavailable')));
    });
    const fd=fs.openSync(socketPath+'.secret',fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try{
      const stat=fs.fstatSync(fd);
      if(!stat.isFile()||!owned(stat)||stat.size!==32||stat.nlink!==1)throw new Error('Unsafe terminal key');
      const key=fs.readFileSync(fd);
      socket.write(key,()=>key.fill(0));
    }finally{fs.closeSync(fd);}
    return await operation({send,questions:()=>questionIds});
  }finally{clearTimeout(timeout);fail();}
}

export function reconcile(state,records,ids){
  const entries=new Map();
  const frames=array(state.pendingQuestions);
  for(const frame of frames){
    const id=frame.requestId||frame.id;
    const record=questionRecord(id,frame);
    if(record)entries.set(id,record);
  }
  const journal=new Map(records.map(r=>[r.id,r]));
  for(const id of ids??[]){
    if(!entries.has(id))entries.set(id,journal.get(id)||{id,private:true,questions:[]});
  }
  if(ids===undefined&&!entries.size){
    for(const record of records)entries.set(record.id,{...record,readOnly:true});
  }
  const dialogs=array(state.pendingDialogs).length;
  const questions=[...entries.values()];
  if(dialogs||(state.blocking_question&&!questions.length))questions.push({id:'main-only',private:true,questions:[]});
  return questions;
}

export async function observe(client,records=[],knownState){
  const state=knownState??await client.send('get_state',{observe:true});
  if(!validId(state.sessionId))throw new Error('Missing terminal identity');
  if(records.length||state.blocking_question||state.pendingQuestions?.length){
    await client.send('subscribe',{cursor:0});
  }
  const percent=state.contextUsage?.percent;
  return {sessionId:state.sessionId,questions:reconcile(state,records,client.questions()),status:state.paused?'paused':state.compacting?'compacting':state.blocking_question?'waiting':state.isStreaming?'working':'idle',queue:state.pendingMessageCount||0,context:Number.isFinite(percent)?Math.round(percent):null,effort:text(state.thinkingLevel)};
}

export async function pollTerminals(root,leads,connect=terminal,files=endpoints(root)){
  const result=new Map();
  await Promise.allSettled(files.map(file=>connect(file,async client=>{
    const state=await client.send('get_state',{observe:true});
    const record=leads.get(state.sessionId);
    if(!record)return;
    const records=record.requests||[];
    const view=await observe(client,records,state);
    result.set(view.sessionId,{...view,file});
  })));
  return result;
}

export function collectRequests(leads,controls){
  const queue=[];
  for(const [sid,lead] of leads){
    const ctl=controls.get(sid);
    for(const q of ctl?.questions||lead.requests||[]){
      queue.push({...q,sessionId:sid,file:ctl?.file,project:lead.project,readOnly:!ctl||q.private===true||q.readOnly===true});
    }
  }
  return queue;
}

export async function answerRequest(item,answers,connect=terminal){
  if(item.readOnly||item.private||!item.file||!item.questions?.length)throw new Error('Answer in the original terminal');
  const verified=Object.create(null);
  for(const q of item.questions){
    const answer=answers[q.id];
    const selected=array(answer?.selected);
    const typed=text(answer?.text);
    if((!selected.length&&!typed)||(!q.multi&&selected.length>1)||selected.some(l=>!q.options.some(o=>o.label===l)))throw new Error('Review the answers');
    verified[q.id]=typed?{selected,text:typed}:{selected};
  }
  return connect(item.file,async client=>{
    const current=await observe(client,[item]);
    if(current.sessionId!==item.sessionId)throw new Error('Session changed');
    const match=current.questions.find(q=>q.id===item.id);
    if(!match||match.private||match.readOnly||JSON.stringify(match.questions)!==JSON.stringify(item.questions))throw new Error('Question is no longer current');
    await client.send('extension_ui_response',{sessionId:item.sessionId,uiRequestId:item.id,answerId:crypto.randomUUID(),answers:verified});
  });
}
