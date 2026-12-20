const time = n => Date.parse(n.createdAt || n.dispatchedAt || n.startedAt) || 0;
const active = n => !n.ownerMissing && ['running','pending','queued','starting','paused'].includes(n.state);
const pretty = value => value.replace(/[-_]/g,' ').replace(/^./,c=>c.toUpperCase());
function phase(label){
  const text=label.toLowerCase().trim();
  if(/(^|[-_ ])(verify|verification|validate|validation|qa)([-_ ]|$)/.test(text))return 'Verification';
  if(/^(init|initialize|initialization)([-_ ]|$)/.test(text))return 'Init';
  const wave=text.match(/^wave[-_ ]?(\d+)\b/);
  if(wave)return 'Wave '+wave[1];
  const prefix=text.match(/^(baseline|setup|build|implementation|research|review|tests?|audit|integration|release|deploy|design|plan|planning|discovery)(?:[-_ ]|$)/);
  return prefix&&text!==prefix[1]?pretty(prefix[1]):'';
}
export function sections(rows,short){
  const groups=[];
  for(const row of rows){
    const n=row.node;
    const prev=groups.at(-1);
    if(row.ancestors.length&&prev){prev.rows.push(row);continue;}
    const ms=time(n);
    const tag=phase(short(n));
    const exact=n.dispatchedAt&&prev?.dispatch===n.dispatchedAt;
    const elapsed=ms-(prev?.last||0);
    const adjacent=prev&&tag===prev.tag&&elapsed<=(tag?240000:90000);
    if(!prev||(!exact&&!adjacent)){
      groups.push({tag,at:ms,last:ms,dispatch:n.dispatchedAt,rows:[row]});
    }else{
      prev.rows.push(row);
      prev.last=ms;
      prev.dispatch=n.dispatchedAt;
    }
  }
  for(const [i,g] of groups.entries()){
    const root=g.rows.filter(r=>!r.ancestors.length);
    const names=root.map(r=>short(r.node));
    const common=names[0]?.split(/[-_ ]/)[0];
    const shared=common&&root.length>1&&names.every(n=>n.split(/[-_ ]/)[0]===common);
    g.title=g.tag||(shared?pretty(common):i===0?'First dispatch':'Dispatch '+(i+1));
    g.done=g.rows.filter(r=>r.node.state==='completed').length;
    g.live=g.rows.filter(r=>active(r.node)).length;
    g.failed=g.rows.filter(r=>['failed','cancelled','stopped'].includes(r.node.state)||r.node.ownerMissing).length;
    g.returned=g.rows.filter(r=>!r.ancestors.length&&(r.node.receivedAt||r.node.notified)).length;
    g.canFold=g.done===g.rows.length&&!g.rows.some(r=>r.node.pids?.length);
  }
  return groups;
}
