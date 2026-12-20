import { answerRequest } from './requests.mjs';

const clean=s=>String(s||'').normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g,' ');
const same=(a,b)=>a.sessionId===b.sessionId&&a.id===b.id&&a.file===b.file&&a.readOnly===b.readOnly&&JSON.stringify(a.questions)===JSON.stringify(b.questions);
const title=item=>item.project.replace(/-[a-f0-9]{10,16}$/i,'')+'  /  '+item.sessionId.slice(0,8);
const answerText=a=>[...(a?.selected||[]),a?.text].filter(Boolean).join(', ');
export class Inbox {
  constructor(render,submit=answerRequest){
    this.render=render;
    this.submit=submit;
    this.items=[];
    this.notice='';
    this.until=0;
    this.current=null;
    this.offset=0;
    this.sending=false;
  }
  update(items){
    this.items=items;
    if(this.current&&!this.sending&&!items.some(item=>same(item,this.current))){
      this.close();
      this.notify('Request changed or closed.');
    }
  }
  close(){
    this.current=null;
    this.drafts=[];
    this.mode='select';
    this.offset=0;
    this.typed='';
    this.index=0;
  }
  open(item=this.items[0]){
    if(!item)return;
    this.close();
    this.notice='';
    this.current=item;
    this.drafts=item.questions.map(()=>({selected:[]}));
  }
  notify(s){
    this.notice=s;
    this.until=Date.now()+6000;
  }
  summary(){
    if(!this.items.length)return this.until>Date.now()?this.notice:'';
    const item=this.items[0];
    return this.items.length+' waiting  ·  '+title(item)+'  ·  '+(item.private?'Main terminal required':item.questions[0]?.header||'Decision')+'  ·  i inbox';
  }
  async send(){
    if(this.sending||!this.current||this.current.readOnly||this.mode!=='review')return;
    const item=this.current;
    const answers=Object.fromEntries(item.questions.map((q,i)=>[q.id,this.drafts[i]]));
    this.sending=true;
    this.render();
    try{
      await this.submit(item,answers);
      this.items=this.items.filter(q=>!same(q,item));
      this.notify('Answer delivered to '+title(item));
    }catch{
      this.notify('Delivery unconfirmed. Check the main terminal before replying again.');
    }finally{
      this.sending=false;this.close();this.render();
    }
  }
  key(str,key){
    if(key.name==='paste-start'){this.pasting=true;return true;}
    if(key.name==='paste-end'){this.pasting=false;return true;}
    if(this.pasting){
      if(this.current&&this.mode==='text'&&str)this.typed=(this.typed+clean(str)).slice(0,3000);
      return true;
    }
    if(!this.current){
      if(key.name!=='i')return false;
      if(this.items.length)this.open();
      else this.notify('No open questions.');
      return true;
    }
    if(this.sending)return true;
    const item=this.current;
    const q=item.questions[this.index];
    const answer=this.drafts[this.index];
    if(key.name==='escape'){
      if(this.mode==='select')this.close();
      else{this.mode='select';this.typed='';this.offset=0;}
    }else if(key.name==='up'||key.name==='down'){
      this.offset=Math.max(0,this.offset+(key.name==='down'?1:-1));
    }else if(this.mode==='text'){
      if(key.name==='return'){
        if(this.typed.trim())this.drafts[this.index]={selected:[],text:this.typed.trim()};
        this.mode='select';this.offset=0;
      }else if(key.name==='backspace')this.typed=Array.from(this.typed).slice(0,-1).join('');
      else if(str&&!key.ctrl&&!key.meta&&this.typed.length<3000&&!/[\x00-\x1f\x7f]/.test(str))this.typed+=str;
    }else if(key.name==='tab'&&this.items.length>1){
      const pos=this.items.findIndex(v=>same(item,v));
      this.open(this.items[(pos+1)%this.items.length]);
    }else if(key.name==='q')this.close();
    else if(!item.readOnly&&q){
      if(this.mode==='review'){
        if(str==='s')void this.send();
      }else if(str==='t'){
        this.typed=answer.text||'';
        this.mode='text';
      }else if(/^[1-9]$/.test(str||'')&&q.options[Number(str)-1]){
        const label=q.options[Number(str)-1].label;
        const selected=new Set(q.multi?answer.selected:[]);
        if(selected.has(label))selected.delete(label);
        else selected.add(label);
        this.drafts[this.index]={selected:[...selected]};
      }else if(key.name==='left'&&this.index>0){
        this.index--;this.offset=0;
      }else if(key.name==='return'&&answerText(answer)){
        if(this.index+1<item.questions.length)this.index++;
        else if(this.drafts.every(a=>answerText(a)))this.mode='review';
        this.offset=0;
      }
    }
    return true;
  }
  screen(width,height){
    const item=this.current;
    const i=this.items.findIndex(v=>same(item,v));
    const lines=[];
    const wrap=value=>{
      const a=Array.from(clean(value));
      while(a.length)lines.push(a.splice(0,width).join(''));
    };
    const q=item.questions[this.index];
    const answer=this.drafts[this.index];
    let keys='Esc back   Tab next request';
    if(item.private){
      wrap('Handle this request in the main terminal.');
    }else if(this.mode==='review'){
      item.questions.forEach((q,i)=>{
        wrap(q.question);
        wrap('→ '+answerText(this.drafts[i]));
        lines.push('');
      });
      keys=this.sending?'Sending…':'s send to '+title(item)+'   Esc edit';
    }else{
      wrap((this.index+1)+'/'+item.questions.length+'  '+q.header);
      wrap(q.question);
      lines.push('');
      q.options.forEach((o,i)=>{
        wrap(' '+(i+1)+'  '+(answer.selected.includes(o.label)?'● ':'○ ')+o.label);
        if(o.description)wrap('      '+o.description);
      });
      if(item.readOnly)wrap('Reply in the main terminal. Local control is unavailable.');
      else if(this.mode==='text'){
        keys='Enter save   Esc cancel';
      }else{
        if(answerText(answer))wrap('Selected  '+answerText(answer));
        keys=[q.options.length?'1–'+q.options.length+(q.multi?' multi':' choose'):'','t type','Enter '+(this.index+1===item.questions.length?'review':'next'),this.index?'← previous':'','Esc back',this.items.length>1?'Tab request':''].filter(Boolean).join('   ');
      }
    }
    const edit=this.mode==='text';
    const visible=Math.max(1,height-4-(edit?1:0));
    this.offset=Math.min(this.offset,Math.max(0,lines.length-visible));
    const header='INBOX  '+(i+1)+'/'+this.items.length+'    '+title(item)+(lines.length>visible?'   ↑↓ scroll':'');
    const screen=[header,'─'.repeat(width),...lines.slice(this.offset,this.offset+visible)];
    while(screen.length<height-2-(edit?1:0))screen.push('');
    if(edit)screen.push('> '+Array.from(clean(this.typed)).slice(-(width-4)).join('')+'▏');
    screen.push(keys);
    return screen.map(s=>Array.from(clean(s)).slice(0,width).join(''));
  }
}
