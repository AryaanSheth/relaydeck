import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import { sessionEvents } from '../src/graph/activity.mjs';
import { questionRecord, pollTerminals, terminal, collectRequests, answerRequest, reconcile } from '../src/graph/requests.mjs';
import { Inbox } from '../src/graph/inbox.mjs';
import { dashboard } from '../src/graph/graph.mjs';

const questions=[{id:'platform',header:'Platform',question:'Which platform?',options:[{label:'macOS',description:'Mac first'},{label:'iOS',description:'Phone first'}]}];
const item={...questionRecord('call1',{questions}),sessionId:'abc',file:'demo',project:'sample'};
const answers={platform:{selected:['macOS']}};
const stamp=x=>JSON.stringify({...x,timestamp:'2026-12-20T05:03:00Z'});
test('lead activity remains visible when no workers are running',()=>{
  const state=stamp({type:'custom',customType:'session-lifecycle',data:{state:'running'}});
  const phase=sessionEvents(state).phase.label;
  const view={kind:'tasks',project:'demo',sessionId:'test',state:'open',nodes:[],lead:{open:true,phase}};
  const output=dashboard([view]).lines.join('\n');
  assert.match(output,/0 workers running/);
  assert.match(output,/Lead working/);
  assert.equal(sessionEvents(state.replace('running','waiting_human')).phase.label,'waiting for you');
  assert.equal(sessionEvents(state+'\n'+stamp({type:'message',message:{role:'assistant',stopReason:'stop'}})).phase,undefined);
});
test('lead transport and login warnings clear on recovery and never show the raw error',()=>{
  const error=errorMessage=>stamp({type:'message',message:{role:'assistant',stopReason:'error',errorMessage}});
  const failure=error('Provider transport went silent and timed out after 60000ms PRIVATE_DETAIL');
  const s=sessionEvents([failure,failure].join('\n'));
  assert.equal(s.problem,'silent');
  assert.equal(s.consecutive,2);
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE_DETAIL/);
  const auth=error('OAuth refresh requires reauthorization (invalid_grant)');
  assert.equal(sessionEvents(auth).problem,'auth');
  const recovery=stamp({type:'message',message:{role:'assistant',stopReason:'toolUse'}});
  assert.equal(sessionEvents([failure,auth,recovery].join('\n')).problem,'');
  const view={kind:'tasks',project:'demo',sessionId:'test',state:'open',nodes:[],lead:{open:true,problem:{kind:'silent',count:2}}};
  assert.match(dashboard([view]).lines.join('\n'),/Provider silent ×2/);
  view.lead.problem.kind='auth';
  assert.match(dashboard([view]).lines.join('\n'),/ai auth status/);
});
const open=[
  {type:'message',message:{role:'assistant',content:[{type:'toolCall',id:'call1',name:'request_user_input',arguments:{questions}}]}},
  {type:'custom',customType:'ask-user:question',data:{requestId:'call1'}},
  {type:'message',message:{role:'toolResult',toolCallId:'call1',toolName:'request_user_input',details:{accepted:true,status:'pending'}}},
  {type:'custom',customType:'senpi.todo-state',data:{phases:[{name:'Foundation',tasks:[{status:'completed'},{status:'in_progress',content:'PRIVATE_TODO'}]}]}}
];

test('pending structured questions and the current plan appear without unrelated transcript material',()=>{
  const s=sessionEvents(open.map(stamp).join('\n'));
  assert.equal(s.requests.length,1);
  assert.equal(s.requests[0].questions[0].question,'Which platform?');
  assert.deepEqual(s.plan,{name:'Foundation',done:1,total:2});
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE_TODO/);
  const closed=sessionEvents([...open,{type:'custom',customType:'ask-user:settlement',data:{requestId:'call1'}}].map(stamp).join('\n'));
  assert.equal(closed.requests.length,0);
  const secret=questionRecord('private',{questions:[{id:'abc',question:'Enter the API key PRIVATE_DETAIL'}]});
  assert.equal(secret.private,true);
  assert.doesNotMatch(JSON.stringify(secret),/PRIVATE_DETAIL/);
  const d=reconcile({pendingDialogs:[{method:'input',secret:true,title:'PRIVATE_TITLE'}]},[],[]);
  assert.equal(d[0].private,true);
  assert.doesNotMatch(JSON.stringify(d),/PRIVATE_TITLE/);
});

test('session and pending ID must still match and a missing active connection never sends',async()=>{
  const sent=[];
  const fake=(sid,ids)=>async(file,fn)=>fn({
    send:async(type,payload)=>{
      if(type==='get_state')return {sessionId:sid,blocking_question:true};
      if(type==='subscribe')return {};
      sent.push({type,payload});
    },
    questions:()=>ids
  });
  for(const transport of [fake('different',['call1']),fake('abc',[]),fake('abc',['other']),fake('abc',undefined)]){
    await assert.rejects(answerRequest(item,answers,transport));
  }
  await assert.rejects(answerRequest({...item,readOnly:true},answers,fake('abc',['call1'])));
  await assert.rejects(answerRequest(item,{platform:{selected:['wrong']}},fake('abc',['call1'])));
  assert.equal(sent.length,0);
  await answerRequest(item,answers,fake('abc',['call1']));
  assert.equal(sent.length,1);
  assert.equal(sent[0].type,'extension_ui_response');
  assert.equal(sent[0].payload.uiRequestId,'call1');
  assert.equal(sent[0].payload.sessionId,'abc');
  assert.deepEqual(sent[0].payload.answers.platform,answers.platform);
});

test('mocked local transport observes fragmented state and pending events, then submits exactly one confirmed answer',async t=>{
  const sent=[];
  t.mock.method(fs,'lstatSync',()=>({uid:process.getuid(),mode:0o700,isDirectory:()=>true,isSocket:()=>true}));
  t.mock.method(fs,'openSync',()=>79);
  t.mock.method(fs,'fstatSync',()=>({uid:process.getuid(),mode:0o600,isFile:()=>true,size:32,nlink:1}));
  t.mock.method(fs,'readFileSync',()=>Buffer.alloc(32,21));
  t.mock.method(fs,'closeSync',()=>{});
  t.mock.method(net,'createConnection',()=>{
    const socket=new EventEmitter();
    socket.setEncoding=()=>{};
    socket.destroy=()=>{};
    socket.write=(frame,cb)=>{
      if(Buffer.isBuffer(frame)){assert.equal(frame.length,32);cb();return;}
      const command=JSON.parse(frame);
      sent.push(command);
      const data=command.type==='get_state'?{sessionId:'abc',blocking_question:true,contextUsage:{percent:27.4},pendingMessageCount:2,thinkingLevel:'medium'}:{};
      const delivery=JSON.stringify({id:command.id,type:'response',command:command.type,success:true,data})+'\n';
      queueMicrotask(()=>{
        if(command.type==='subscribe')socket.emit('data',JSON.stringify({type:'session_control_event',kind:'question',data:{pending:['call1']}})+'\n');
        socket.emit('data',delivery.slice(0,10));socket.emit('data',delivery.slice(10));
      });
    };
    queueMicrotask(()=>socket.emit('connect'));
    return socket;
  });
  const leads=new Map([['abc',{project:'sample',requests:[item]}]]);
  const controls=await pollTerminals('unused',leads,terminal,['/test/socket']);
  assert.equal(controls.get('abc').context,27);
  assert.equal(controls.get('abc').queue,2);
  const [pending]=collectRequests(leads,controls);
  assert.equal(pending.readOnly,false);
  assert.equal(sent.filter(c=>c.type==='extension_ui_response').length,0);
  await answerRequest(pending,answers);
  assert.equal(sent.filter(c=>c.type==='extension_ui_response').length,1);
  assert.ok(sent.every(c=>['get_state','subscribe','extension_ui_response'].includes(c.type)));
});

test('the inbox requires an explicit review and send, supports text and multiple selections, and ignores pasted shortcuts',async()=>{
  const submitted=[];
  const inbox=new Inbox(()=>{},async(item,replies)=>submitted.push({item,replies}));
  const request={...item,questions:[{...item.questions[0],multi:true},{id:'custom',header:'Label',question:'What label?',options:[]}]};
  inbox.update([request]);
  const key=(name,s=name)=>inbox.key(s,{name});
  key('i');key('return');
  assert.equal(inbox.mode,'select');
  key('1');key('2');key('return');key('t');
  for(const ch of 'Quick')key(ch);
  key('return');key('return');
  assert.equal(inbox.mode,'review');
  key('paste-start');key('s');key('paste-end');
  assert.equal(submitted.length,0);
  key('s');key('s');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(submitted.length,1);
  assert.deepEqual(submitted[0].replies.platform.selected,['macOS','iOS']);
  assert.equal(submitted[0].replies.custom.text,'Quick');
  assert.equal(inbox.current,null);
  assert.match(inbox.summary(),/delivered/);
});

test('read-only, changed, and private prompts cannot be answered by the inbox',()=>{
  const inbox=new Inbox(()=>{});
  const [readOnly]=collectRequests(new Map([['abc',{project:'sample',requests:[item]}]]),new Map());
  assert.ok(readOnly.readOnly);
  inbox.update([readOnly]);inbox.open();
  inbox.key('1',{name:'1'});inbox.key('\r',{name:'return'});
  assert.equal(inbox.mode,'select');
  assert.match(inbox.screen(88,24).join('\n'),/main terminal/);
  inbox.update([item]);
  assert.equal(inbox.current,null);
  inbox.update([{...item,readOnly:true,private:true,questions:[]}]);inbox.open();
  assert.match(inbox.screen(88,24).join('\n'),/main terminal/);
  const screen=dashboard([],{notice:inbox.summary(),width:80,height:18,offline:true});
  assert.ok(screen.lines.some(l=>l.includes('waiting')));
  assert.ok(screen.lines.every(l=>l.length<=80));
});
