# Relaydeck on Windows 11

## Install once

Use PowerShell with [Node.js 24 LTS](https://nodejs.org/) or newer and [Git for Windows](https://git-scm.com/downloads/win). Extract the entire archive into a permanent folder such as `$HOME\Code\relaydeck`. Open PowerShell in that folder.

```powershell
.\Install.ps1
ai login
ai engines
ai --workflow
```

Skip login if Codex is already signed in. The installer puts this folder’s bin directory on your user PATH and installs a locked Codex CLI locally if needed. No administrator access or shell profile edits are required. Keep the folder in place. If scripts are restricted, inspect the script and follow your machine’s policy. `node src/ai.mjs help` works without a PowerShell profile. OMO and the separate local Supermemory service are optional via `.\Install.ps1 -WithOmo`. The default Windows vault is `$HOME\.relaydeck\vault`. Existing Mac sessions, notes, MCPs and credentials are not imported. Point RELAYDECK_VAULT to an authorized local Relaydeck vault before starting if needed. Project IDs derive from the local Git path, so moving between machines requires an explicit handoff.

## Daily use

Open the project directory in a terminal. Use `ai` for interactive work, `ai -c` to resume and `ai graph` in another split. The `omo` and `relaydeck` launchers use the same default as `ai`. Use `ai use codex` to save a default, or `ai claude`, `ai opencode` and `ai omo` for a single session. Each CLI owns its own login and permissions. Run `ai context` to generate the local pstack instructions file for other tools.

| Command | What appears in the graph |
| --- | --- |
| `ai` | One process card per interactive Codex, Claude or OpenCode session. OMO supplies its native journal. |
| `ai run "explain the failing tests"` | A managed job showing reported tools, process, duration, usage and supported Codex child events. |
| `ai swarm "fix the failing tests and verify"` | With Codex or Claude, two parallel read-only reports feed one implementation worker. A separate read-only reviewer receives the result. OpenCode and OMO receive the pstack swarm instruction for native delegation. |

Use the arrow keys to navigate. Brackets browse history, r follows live work and q exits. The inbox depends on OMO. Jobs started independently of Relaydeck are outside the managed view. The dashboard records job metadata locally under runs. Prompts, reports and answers stay out of those records. Each CLI can retain its own logs. Token counts reflect the fields engines report and may omit cached or reasoning tokens. A completed review can still contain findings. Swarms use multiple model calls. A failed scout stops implementation. Managed steps stop after five minutes of silent stdout or thirty minutes total. Check the diff before retrying a partial run.

## Model routing

Use `ai route "review the migration"` to preview without a model request. Short lookups use fast, ordinary implementation uses standard and larger reviews or architectural changes use deep. Codex selects visible Luna, Sol and Astra models respectively when its local model catalog was updated within seven days. It otherwise retains the CLI model and requests low, medium or high reasoning. Other engines keep their configured model until you set overrides. No automatic provider switching.

```powershell
ai routes
ai routes codex fast MODEL_ID
ai routes codex fast default
```

Replace MODEL_ID with a model your account supports. Defaults are per engine. Routing runs when a job or worker starts. In an open interactive session the CLI controls subsequent turns. Resumes keep native settings.

## iMessage

[imsg](https://github.com/openclaw/imsg) needs a Mac signed into Messages. Use a trusted Mac and an existing private SSH connection from Windows. No public listener is needed. The SSH key and host fingerprint must already be configured. Do not forward an SSH port from the internet.

1. On the Mac, use `imsg chats --limit 10` to locate one trusted direct chat. macOS may request Messages permissions for the process hosting imsg. Verify access separately for the SSH session. The Mac must stay awake.
2. For a new Mac checkout with Node and imsg installed, run `sh scripts/phone-host.sh` from its root to create the optional helper under your home directory. Alternatively set `$env:RELAYDECK_MAC_HOST` in Windows to the Mac checkout’s home-relative path ending in `bin/phone-host`.
3. From the Windows project folder run `ai phone MAC_ALIAS CHAT_ID +COUNTRYNUMBER`. Substitute the trusted SSH alias, numeric chat ID and full sender address. Append `self` for a self-chat. On the Mac directly, omit MAC_ALIAS.
4. Send `rd pair CODE` in that chat within two minutes. The reply gives the session tag. Send `rd TAG your task`. Use Ctrl+C to disconnect. Pairing ends after eight hours. Reconnect after sleep or SSH disconnect.
5. A phone prompt starts a separate project job. The default requires local confirmation. To allow unattended inspection, use `ai codex phone --read-only MAC_ALIAS CHAT_ID +COUNTRYNUMBER`. This authorizes model calls for paired requests. Use only in a trusted repo with trusted CLI configuration and no sensitive tool access. Read-only limits file changes, not the ability to read data. The relay does not return source, answers or transcripts. A forwarding receipt does not imply execution or approval. Busy listeners can drop new requests. Disconnecting stops new requests, not already running jobs.

## Verify the harness

From the checkout run `node --test test/portable.test.mjs` for offline checks. Run `ai graph --once` to capture the live state. To have the installed harness inspect its own checkout, open it as a Git repository and use `ai run "Review the launcher and run the portable tests. Report failures without editing files."`. That last command uses your configured model. Some CLIs require Git trust or first-run sandbox setup in the interactive terminal.

To uninstall, remove the bin entry from your user PATH. Preserve the vault and home folder if you want to retain your notes and routing choices.
