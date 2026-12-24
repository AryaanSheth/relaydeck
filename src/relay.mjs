import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createInterface as terminal} from 'node:readline/promises';
import {randomInt,randomBytes} from 'node:crypto';
import {address,imessageChannel} from './imessage.mjs';
import {bridge} from './phone.mjs';
import {job} from './jobs.mjs';

export function watch(link,announce,dispatch,ended){
  const channel=imessageChannel(link);
  const code=String(randomInt(10000000,100000000)),tag=randomBytes(3).toString('hex');
  let stop,timer,waiting=0,pending=Promise.resolve();
  const session=bridge({channel,code,tag,dispatch,close(){
    clearInterval(timer);
    stop?.();
    ended();
  }});
  timer=setInterval(()=>session.expired(),2000);
  stop=channel.watch(m=>{
    if(waiting>=4)return;
    waiting++;
    pending=pending.then(()=>session.receive(m)).catch(session.stop).finally(()=>waiting--);
  },session.stop);
  announce(code);
  return session.stop;
}

export function host(){
  if(process.platform!=='darwin'||process.stdin.isTTY)throw Error('The phone host requires a Mac and an SSH pipe');
  const reader=createInterface({input:process.stdin});
  let stop;
  const send=data=>process.stdout.write(JSON.stringify(data)+'\n');
  reader.once('line',line=>{
    try{
      const link=address(line);
      stop=watch(link,code=>send({code}),async goal=>{
        send({goal});
        return 'Forwarded to Relaydeck. Check the local terminal for status.';
      },()=>{reader.close();process.stdin.destroy();});
    }catch(e){console.error(e.message);process.exitCode=1;process.stdin.destroy();}
  });
  reader.once('close',()=>stop?.());
}

export async function listen(opts,args){
  if(!process.stdin.isTTY)throw Error('Start ai phone in a trusted terminal');
  const readOnly=args[0]==='--read-only';
  if(readOnly)args.shift();
  if(readOnly&&!['codex','claude'].includes(opts.name))throw Error('Read-only phone jobs require Codex or Claude');
  const remote=process.platform!=='darwin'||args[0]==='--ssh';
  if(args[0]==='--ssh')args.shift();
  const alias=remote?args.shift():null;
  if(remote&&!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(alias||''))throw Error('Use ai phone MAC_SSH_ALIAS CHAT_ID HANDLE [self]');
  const link=address(args.join(' '));
  let busy=false,closed=false,stop,ui;
  function close(){
    if(closed)return;
    closed=true;
    ui?.close();
    stop?.();
    process.off('SIGINT',close);
    console.error('Phone disconnected');
  }
  function announce(code){
    console.error('Within 2 minutes send rd pair '+code+' in the chosen direct iMessage chat. Ctrl+C disconnects.');
  }
  async function dispatch(goal){
    if(busy||closed)return 'Busy or disconnected. Try later.';
    busy=true;
    try{
      console.error('Phone request',JSON.stringify(goal).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,''));
      if(!readOnly){
        ui=terminal({input:process.stdin,output:process.stderr});
        const yes=await ui.question('Run in this project with '+opts.name+'? [y/N] ');
        ui.close();
        if(closed||!/^y(es)?$/i.test(yes.trim()))return 'Declined locally.';
      }
      await job({...opts,goal:'Paired phone task. Stay in the project. No permissions, secrets, external writes or destructive operations are authorized. '+goal},{readOnly});
      return 'Job completed. Results stay local.';
    }catch(e){console.error(e.message);return 'Job failed. Check the terminal.';}
    finally{busy=false;}
  }
  if(!remote)stop=watch(link,announce,dispatch,close);
  else{
    const hostPath=process.env.RELAYDECK_MAC_HOST||'.relaydeck/phone-host';
    if(!/^[a-zA-Z0-9_./ -]+$/.test(hostPath)||hostPath.includes('..')||hostPath.startsWith('/'))throw Error('Use a path relative to your Mac home folder');
    const ssh=spawn('ssh',['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3',alias,'"$HOME/'+hostPath+'"'],{stdio:['pipe','pipe','inherit']});
    stop=()=>ssh.kill();
    ssh.once('error',e=>{console.error(e.message);process.exitCode=1;close();});
    ssh.once('close',code=>{if(code&&!closed)process.exitCode=1;close();});
    ssh.stdin.on('error',close);
    ssh.stdin.write(args.join(' ')+'\n');
    const lines=createInterface({input:ssh.stdout});
    lines.on('line',line=>{
      let packet;
      try{packet=JSON.parse(line);}catch{return;}
      if(typeof packet.code==='string'&&/^\d{8}$/.test(packet.code))announce(packet.code);
      else if(typeof packet.goal==='string'&&packet.goal.length<=2400)void dispatch(packet.goal);
    });
  }
  process.once('SIGINT',close);
}
