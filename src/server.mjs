import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { memory } from './paths.mjs';

fs.mkdirSync(memory,{recursive:true,mode:0o700});
process.umask(0o077);
const model=process.env.RELAYDECK_LOCAL_MODEL||'qwen3.5:4b';
const env={
  PATH:process.env.PATH, HOME:process.env.HOME, LANG:process.env.LANG, TMPDIR:process.env.TMPDIR,
  DO_NOT_TRACK:'1', SUPERMEMORY_TELEMETRY:'off', SUPERMEMORY_DISABLE_TELEMETRY:'1',
  SUPERMEMORY_NO_UPDATE_CHECK:'1', SUPERMEMORY_NO_OPEN:'1', SUPERMEMORY_HIDE_API_KEY_IN_LOGS:'1',
  SUPERMEMORY_HOST:'127.0.0.1',PORT:'6767',SUPERMEMORY_DATA_DIR:memory,
  OPENAI_BASE_URL:'http://127.0.0.1:11434/v1', OPENAI_API_KEY:'ollama',
  OPENAI_MODEL:model,OPENAI_FAST_MODEL:model,OPENAI_TEXT_MODEL:model,
  SUPERMEMORY_EMBEDDING_PROVIDER:'local',SUPERMEMORY_EMBEDDING_MODEL:'Xenova/bge-base-en-v1.5',
  SUPERMEMORY_EMBEDDING_DIMENSIONS:'768'
};
const child=spawnSync(process.env.RELAYDECK_SERVER||'supermemory-server',[],{env,stdio:'inherit'});
if(child.error)console.error('Install the local Supermemory server or set RELAYDECK_SERVER to its executable.');
process.exitCode=child.status??1;
