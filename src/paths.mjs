import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const home = path.resolve(process.env.RELAYDECK_HOME || path.join(os.homedir(), '.relaydeck'));
export const vault = path.resolve(process.env.RELAYDECK_VAULT || path.join(home, 'vault'));
export const profile = path.join(home, 'runtime');
export const memory = path.resolve(process.env.RELAYDECK_MEMORY_DIR || path.join(home, 'supermemory'));
export const tools = path.join(root, 'extras', 'tools');
export const engine = path.join(root, 'node_modules', ...(process.platform==='win32'?['omo-ai','bin','omo.js']:['.bin','omo']));

export function prepareVault() {
  fs.mkdirSync(vault, {recursive:true, mode:0o700});
  for (const name of ['00 Inbox','05 Sources','10 Projects','30 Decisions','40 Knowledge','50 Handoffs','70 Experiments','_System']) {
    const folder=path.join(vault,name);
    fs.mkdirSync(folder,{recursive:true,mode:0o700});
    if(!fs.lstatSync(folder).isDirectory()) throw new Error('Expected a real directory for '+name);
  }
  for(const name of ['Home.md','_System/Agent Contract.md','_System/Workflow.md']){
    const src=path.join(root,'templates',name);
    try { fs.writeFileSync(path.join(vault,name),fs.readFileSync(src),{flag:'wx',mode:0o600}); }
    catch(e){if(e.code!=='EEXIST')throw e;}
  }
  return fs.realpathSync(vault);
}
