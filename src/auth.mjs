import {isDeepStrictEqual} from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
const provider='chatgpt-subscription';

async function select(c){
  if(c?.type!=='oauth'||c.route!=='siwc'||!Number.isFinite(c.expires)||c.pinned||c.order||c.signedOut||!c.subject||!c.email||!c.issuer||!Array.isArray(c.accounts)||c.expires>Date.now()-3600000)return;
  const slots=c.accounts;
  if(!slots.some(v=>v.access===c.access&&v.refresh===c.refresh&&v.expires===c.expires))return;
  const matches=slots.filter(v=>v.route===c.route&&v.email===c.email&&v.subject===c.subject&&v.issuer===c.issuer&&v.source!=='env'&&v.clientId&&v.access&&v.refresh&&!v.disabled&&!v.signedOut&&Number.isFinite(v.expires)&&v.expires>Date.now()+300000&&isDeepStrictEqual(v.scopes,c.scopes));
  if(matches.some(v=>!v.email||!v.subject||!v.issuer))return;
  const best=matches.sort((a,b)=>b.expires-a.expires)[0];
  if(!best)return;
  const {AuthStorage}=await import('../node_modules/@code-yeongyu/senpi/dist/bundle/index.js');
  const projected=await AuthStorage.inMemory({[provider]:c}).readSlot(provider,best.name);
  if(!projected||['access','refresh','expires','subject','issuer','clientId','idToken','refreshContinuity','email'].some(k=>projected[k]!==best[k])||projected.loginId!==c.loginId)return;
  const next={...projected,accounts:slots};
  if(Object.keys(c).some(k=>!(k in next)))return;
  return next;
}

export async function auth(profile,mode){
  if(!['status','repair'].includes(mode))throw new Error('Usage: ai auth status | ai auth repair');
  const file=path.join(profile,'agent','auth.json');
  const login='In the main session, run /login chatgpt-subscription and retry /compact.';
  if(!fs.existsSync(file)){
    if(mode==='status')return console.log('No saved ChatGPT login. '+login);
    throw new Error(login);
  }
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)throw new Error('Expected a private, user-owned auth file. No change made.');
  try{
    const read=()=>JSON.parse(fs.readFileSync(file,'utf8'))[provider];
    const current=read();
    if(Number.isFinite(current?.expires)&&current.expires>Date.now()&&!current?.signedOut){
      console.log('Default login has not expired. No change made. If invalid_grant persists, '+login);
      return;
    }
    if(!await select(current)){
      console.error('No safe matching login to promote. No change made. '+login);
      process.exitCode=1;
      return;
    }
    if(mode==='status'){
      console.log('The default ChatGPT login expired. Another saved login for the same identity has a current access token. Run ai auth repair.');
      return;
    }
    const {AuthStorage}=await import('../node_modules/@code-yeongyu/senpi/dist/bundle/index.js');
    const store=AuthStorage.create(file);
    let changed=false;
    await store.modify(provider,async c=>{
      if(!isDeepStrictEqual(c,current))return;
      const next=await select(c);
      changed=!!next;
      return next;
    });
    if(!changed)throw new Error();
    const saved=read();
    if(!(saved?.expires>Date.now())||saved.email!==current.email||!isDeepStrictEqual(saved.accounts,current.accounts))throw new Error();
    console.log('Updated the default ChatGPT login and preserved all saved logins. Run /compact in the original session.');
  }catch{
    throw new Error('Could not verify the login update. Check ai auth status. No session history was changed.');
  }
}
