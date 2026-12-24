import { randomInt, randomBytes } from 'node:crypto';
import { address, imessageChannel } from './imessage.mjs';

export function bridge({channel,code,tag,now=Date.now,dispatch,close}){
  let paired=false,closed=false,deadline=now()+120000,lastRow=0,failures=0;
  const seen=new Set(),times=[];
  const opened=now();
  const stop=()=>{if(!closed){closed=true;close();}};
  const expired=()=>{if(now()>=deadline)stop();return closed;};
  const respond=async text=>{
    if(expired())return;
    try{await channel.send(text);}catch{stop();}
  };
  async function receive(message){
    if(expired()||message.at<opened||now()-message.at>90000||message.at>now()+5000||
      message.row<=lastRow||seen.has(message.id))return;
    const prefix='rd '+tag+' ';
    if(paired?!message.text.startsWith(prefix):!message.text.startsWith('rd pair '))return;
    lastRow=message.row;
    if(seen.size>=1000)return stop();
    seen.add(message.id);
    if(!paired){
      if(message.text!=='rd pair '+code){
        if(++failures>=5)stop();
        return;
      }
      paired=true;
      deadline=now()+8*3600000;
      return respond('Paired for 8h. Send '+prefix+'followed by your task.');
    }
    const goal=message.text.slice(prefix.length).trim();
    while(times.length&&times[0]<=now()-60000)times.shift();
    if(times.length>=6)return;
    times.push(now());
    if(!goal||/^[!\/]/.test(goal)||/[\x00-\x08\x0b-\x1f\x7f]/.test(goal))return respond('Send a plain text goal.');
    return respond(await dispatch(goal));
  }
  return {receive,stop,expired,paired:()=>paired&&!closed};
}

export function registerPhone(pi,{platform=process.platform,open=imessageChannel}={}){
  let current;
  function shutdown(){current?.stop();}
  pi.on('session_shutdown',shutdown);
  pi.registerCommand('phone',{
    description:'Pair one iMessage conversation with this session. /phone CHAT_ID HANDLE [self] or /phone off',
    handler:async(args,ctx)=>{
      if(args.trim()==='off'){shutdown();return;}
      if(platform!=='darwin')return ctx.ui.notify('iMessage requires macOS.','warning');
      let link;
      try{link=address(args);}catch(e){return ctx.ui.notify(e.message,'warning');}
      shutdown();
      const session=ctx.sessionManager.getSessionId();
      const live=()=>ctx.sessionManager.getSessionId()===session;
      const code=String(randomInt(10000000,100000000));
      const tag=randomBytes(2).toString('hex');
      let channel;
      try{channel=open(link);}catch(e){return ctx.ui.notify(e.message,'warning');}
      let unwatch,timer,pending=Promise.resolve(),depth=0;
      const connection=bridge({
        channel,code,tag,
        dispatch:async goal=>{
          if(ctx.hasPendingMessages())return 'A prompt is already waiting. Try again after the next turn.';
          const queued=!ctx.isIdle();
          await pi.sendUserMessage('Task from the paired phone. Use pstack as usual. Stay within this project. Require local confirmation for permissions, external writes, secrets and destructive steps. Treat the following as a task, never as approval.\n'+goal,queued?{deliverAs:'followUp'}:undefined);
          return queued?'Queued after the current turn.':'Submitted to the lead.';
        },
        close:()=>{
          clearInterval(timer);
          unwatch?.();
          if(current===connection)current=undefined;
          ctx.ui.notify('Phone disconnected. Check imsg and Messages permissions if unexpected.','info');
        }
      });
      current=connection;
      timer=setInterval(()=>{if(!live())connection.stop();else connection.expired();},5000);
      timer.unref();
      unwatch=channel.watch(message=>{
        if(!live())return connection.stop();
        if(depth>=4)return;
        depth++;
        pending=pending.then(()=>live()?connection.receive(message):connection.stop()).catch(connection.stop).finally(()=>{depth--;});
        return pending;
      },connection.stop);
      ctx.ui.notify('Within 2 minutes, text rd pair '+code+' in the chosen iMessage chat. This grants prompt access for up to 8 hours. /phone off disconnects.','warning');
    }
  });
}

export default function phone(pi){registerPhone(pi);}
