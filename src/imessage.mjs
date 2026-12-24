import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import { spawn, execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const execute=promisify(execFile);

export function address(args){
  const [id,handle,mode,...other]=args.trim().split(/\s+/);
  if(!/^[1-9]\d*$/.test(id)||!Number.isSafeInteger(Number(id))||
    !/^(?:\+[1-9]\d{6,14}|[^@\s;]+@[^@\s;]+\.[^@\s;]+)$/.test(handle||'')||
    (mode&&mode!=='self')||other.length)throw new Error('Usage: /phone CHAT_ID +COUNTRYNUMBER [self] or /phone off');
  return {spaceId:Number(id),senderId:handle,self:mode==='self'};
}

export function readMessage(event,link){
  if(event?.chat_guid!=='iMessage;-;'+link.senderId||(event.service!==undefined&&event.service!=='iMessage')||event.chat_id!==link.spaceId||event.is_group!==false||
    event.is_from_me!==link.self||event.sender!==link.senderId||
    event.chat_identifier!==link.senderId||!Array.isArray(event.participants)||
    event.participants.length!==1||event.participants[0]!==link.senderId||
    !Number.isSafeInteger(event.id)||event.id<=0||typeof event.guid!=='string'||!event.guid||
    typeof event.text!=='string'||event.text.length>2400||event.type||event.edited_at||
    event.unsent_at||event.is_reaction||event.poll||event.attachments?.length!==0||
    typeof event.created_at!=='string'||!Number.isFinite(Date.parse(event.created_at)))return null;
  return {channel:'imessage',externalId:event.sender,address:link,text:event.text.trim(),
    row:event.id,id:event.guid,at:Date.parse(event.created_at)};
}

export function imessageChannel(link,send=execute){
  const binary=[process.env.RELAYDECK_IMSG,fileURLToPath(new URL('./runtime/imsg/imsg',import.meta.url)),'/opt/homebrew/bin/imsg','/usr/local/bin/imsg'].find(f=>f&&fs.existsSync(f));
  if(!binary&&send===execute)throw new Error('Install imsg with brew install steipete/tap/imsg in Ghostty first.');
  return {
    id:'imessage',
    parse:event=>readMessage(event,link),
    async send(text){
      await send(binary||'imsg',['send','--chat-id',String(link.spaceId),'--service','imessage','--text','Relaydeck · '+text.slice(0,500)],{timeout:15000,maxBuffer:65536});
    },
    watch(receive,ended){
      const child=spawn(binary,['watch','--chat-id',String(link.spaceId),'--json'],{stdio:['ignore','pipe','ignore']});
      const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
      let closed=false;
      function stop(){
        if(closed)return;
        closed=true;
        lines.close();
        if(child.exitCode===null)child.kill();
      }
      function fail(){
        if(closed)return;
        stop();
        ended();
      }
      lines.on('line',line=>{
        if(closed||line.length>65536)return;
        let event;
        try{event=JSON.parse(line);}catch{return;}
        const message=readMessage(event,link);
        if(message)receive(message);
      });
      child.once('error',fail);
      child.once('close',fail);
      return stop;
    }
  };
}

