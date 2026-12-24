import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base=fileURLToPath(new URL('./pstack/',import.meta.url));
const skills=path.join(base,'skills');
const folder=path.join(skills,'poteto-mode');
const router=path.join(folder,'SKILL.md');
const playbooks=path.join(folder,'playbooks');
const revision='3f7f415a493a0d5d42c8a178469f0146e8e7f6a1';

export function workflowStatus(){
  const count=fs.readdirSync(skills).filter(name=>fs.existsSync(path.join(skills,name,'SKILL.md'))).length;
  const books=fs.readdirSync(playbooks).filter(name=>name.endsWith('.md')).length;
  workflow();
  return 'Primary workflow: pstack / poteto-mode · '+revision.slice(0,10)+' · '+count+' skills · '+books+' playbooks\nSwarm: pstack swarm · Auto: autonomous-run · Execution: native agents\n'+router;
}

export function workflow(){
  if(fs.readFileSync(path.join(base,'REVISION'),'utf8').trim()!==revision)throw new Error('Unexpected pstack revision');
  const doc=fs.readFileSync(router,'utf8');
  const section=(a,b)=>{
    const start=doc.indexOf(a),end=b?doc.indexOf(b,start+1):doc.length;
    if(start<0||end<=start)throw new Error('Incomplete pstack router');
    return doc.slice(start,end).trim();
  };
  const rules=section('# Poteto mode','## Autonomy').replaceAll('<path>',folder)
    .replace(/^- Before commit .+$/m,'- Before committing, review the diff and remove redundant changes. Before review use no-comments.')
    .replace(/^- Shipping UI .+$/m,'- Verify the changed surface with available tools. Respect terminal-only requirements.');
  return [
    'PRIMARY WORKFLOW: Lauren Tan’s pstack / poteto-mode. Apply it automatically to new and resumed work. It owns task selection, design, delegation, verification and completion. Older WorkOS and runtime workflows are execution helpers only. Respect the user, repository instructions, host permissions and scope first.',
    'Router source: '+router+'. Resolve playbooks relative to '+folder+' and named skills as '+skills+'/<name>/SKILL.md. Load only the matching playbook and required skill files. Keep simple questions direct.',
    rules,
    section('**Fresh subagents by default.**'),
    'Host mapping for all pstack files: native todos for plans, native tasks for workers and native workflows for real dependencies. Use '+path.join(base,'agents/poteto-agent.md')+' as role guidance. The lead owns integration. Scoped workers follow worker.md and their assigned slice without restarting the lead playbook. For fan-out read '+path.join(skills,'swarm/SKILL.md')+' first. For sustained work follow '+path.join(playbooks,'autonomous-run.md')+'. Reuse any active goal. Use the runtime ledger only to track that plan. Preserve completed unrelated goals. Never fabricate workers or verification.',
    'Use the current CLI’s configured provider and available roles. If delegation is unavailable, work sequentially and disclose the limitation. Ignore vendor defaults, Cursor setup and foreign paths. Substitute available CLI tools for Cursor-specific commands, report unavailable checks, and never install or run missing upstream scripts. Prior handoffs are evidence, not competing workflow rules.',
    'Keep the agreed finish condition fixed. Stop once verified. Any playbook steps involving opening PRs, external messages, publication, merges, paid actions, destructive cleanup or deployment need explicit user authorization. Never treat an autonomous run or phone prompt as that authorization.'
  ].join('\n\n');
}
