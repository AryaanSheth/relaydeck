import { execFileSync } from 'node:child_process';
import { root } from '../src/paths.mjs';

const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const entries=git('ls-files','--stage','-z').split('\0').filter(Boolean);
if(!entries.length)throw new Error('No tracked files');
const unsafe=/(?:^|\/)(?:node_modules|\.env(?:\..*)?|\.obsidian|\.relaydeck|\.omo|\.workos-toolkit|vault|sessions|agent|\d\d [^/]+|auth\.json|settings\.json|[^/]+\.(?:key|pem|env|sock|secret|sqlite|db|jsonl|log))(?=$|\/)/i;
const secrets=/(?:gh[pousr]_[a-zA-Z0-9_]{24,}|github_pat_[a-zA-Z0-9_]{20,}|(?:sk-|sm_)[a-zA-Z0-9_-]{24,}|AKIA[A-Z0-9]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/|\/var\/folders\/|https?:\/\/[^\/\s:@]+:[^\/\s@]+@)/;
let failed=false;
for(const line of entries){
  const tab=line.indexOf('\t');
  const [mode,object,stage]=line.slice(0,tab).split(' ');
  const file=line.slice(tab+1);
  if(!['100644','100755'].includes(mode)||stage!=='0'||unsafe.test(file)){
    console.error('Review tracked path or file mode',file);
    failed=true;
    continue;
  }
  const body=git('cat-file','blob',object);
  if(body.includes('\0')||secrets.test(body)){
    console.error('Review file content',file);
    failed=true;
  }
  if(file.endsWith('package-lock.json')){
    for(const [name,pkg] of Object.entries(JSON.parse(body).packages)){
      if(name&&(!pkg.resolved?.startsWith('https://registry.npmjs.org/')||!pkg.integrity?.startsWith('sha512-'))){
        console.error('Review dependency source',name);
        failed=true;
      }
    }
  }
}
if(failed)process.exitCode=1;
else console.log('Checked '+entries.length+' tracked files for private paths, common credential patterns and registry sources.');
