import { dashboard } from '../src/graph/graph.mjs';

const image = process.argv.includes('--svg');
const width = image ? 116 : Math.max(72, Math.min(148, (process.stdout.columns||117)-1));
const now = Date.now();
const time = seconds => new Date(now-seconds*1000).toISOString();
const task = (id, category, start, end, tokens, parentId='') => ({
  id,label:id,category,parentId,createdAt:time(start),startedAt:time(start),
  state:end?'completed':'running',completedAt:end?time(end):'',notified:!!end,tokens,
  activity:end?null:{at:time(3),action:id==='verify-api'?'test':'read'}
});
const run={
  kind:'tasks',project:'papertrail',state:'running',sessionId:'demo',
  lead:{open:true,plan:{name:'Search and export',done:5,total:7}},
  nodes:[
    task('init-schema','explore',550,520,15400),
    task('init-api','explore',546,496,19300),
    task('build-search','backend',440,212,87200),
    task('build-export','backend',435,197,43100),
    task('csv-format','worker',420,248,17100,'build-export'),
    task('verify-api','test',106,0),
    task('verify-export','review',103,0)
  ],
  transfers:[{from:'build-export',to:'csv-format',at:time(412)}]
};
const color=image||!!(process.stdout.isTTY&&!process.env.NO_COLOR);
const {lines}=dashboard([run],{width,color});
lines[0]=lines[0].replace('LIVE','DEMO');
if(!image){
  console.log(lines.map(l=>l.trimEnd()).join('\n'));
}else{
  const W=width*9+48,H=lines.length*21+39;
  const svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'">',
    '<rect width="100%" height="100%" fill="#10151d" rx="12"/>',
    '<g xml:space="preserve" font-family="ui-monospace, SFMono-Regular, Menlo, DejaVu Sans Mono, monospace" font-size="15">'];
  for(const [y,line] of lines.entries()){
    let x=0,ink='#d7dee9';
    for(const s of line.split(/(\x1b\[[\d;]+m)/)){
      if(s.startsWith('\x1b')){
        const rgb=s.match(/38;2;(\d+);(\d+);(\d+)/);
        ink=rgb?'rgb('+rgb.slice(1).join(',')+')':'#d7dee9';
      }else{
        const text=s.trimEnd();
        if(text)svg.push('<text x="'+(24+x*9)+'" y="'+(34+y*21)+'" fill="'+ink+'" textLength="'+(Array.from(text).length*9)+'" lengthAdjust="spacingAndGlyphs">'+text.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</text>');
        x+=Array.from(s).length;
      }
    }
  }
  console.log([...svg,'</g></svg>'].join('\n'));
}
