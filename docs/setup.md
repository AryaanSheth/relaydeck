# Setup and optional integrations

## Keep the commands on PATH

From the checkout, `source ./activate` adds the local command directory to the current Bash or Zsh session. To keep it across terminals, add the following line to your shell profile, adjusting the path to where you cloned the repo.

```sh
export PATH="$HOME/Code/relaydeck/bin:$PATH"
```

Run `type -a ai` to check for an existing alias or function. The longer command `relaydeck` works with the same arguments. To uninstall, remove the PATH line and the checkout. Your vault and sessions remain under `~/.relaydeck`. Review and back them up separately.

## Configuration

Export the same settings in both terminal splits. Use absolute paths outside the checkout for persistent data.

| Variable | Default | Purpose |
| --- | --- | --- |
| `RELAYDECK_HOME` | `~/.relaydeck` | Base directory for sessions, skills and data |
| `RELAYDECK_VAULT` | `$RELAYDECK_HOME/vault` | Dedicated Markdown vault |
| `RELAYDECK_MODEL` | Runtime selection | Optional explicit `provider/model` available to your account |
| `RELAYDECK_RECALL` | Off | Set to `1` to ask the lead to use local semantic recall in briefs |
| `RELAYDECK_MEMORY_DIR` | `$RELAYDECK_HOME/supermemory` | Local server data and generated key |
| `RELAYDECK_SERVER` | `supermemory-server` on PATH | Path to an installed local server binary |
| `RELAYDECK_LOCAL_MODEL` | `qwen3.5:4b` | Ollama model for local memory extraction |

The launcher passes through the current shell environment. Check provider settings and credentials before starting an agent. `ai --native` passes arguments directly to the underlying runtime and skips the project prompt and memory initialization.

## Project memory

Start `ai` once to create your project page. For a manual example, use an isolated project slug.

```sh
ai memory project init --project example --title "Example"
ai memory handoff --project example --title "Export checks"
ai memory project resume --project example
ai memory search "export" --project example
ai memory lint
ai memory index
```

The handoff command prints a path relative to the vault. Fill in what changed, what passed and what to do next. Search reads local notes. A brief draws on eligible, reviewed summaries by default. To add a shareable example, put this file in the vault at `40 Knowledge/CSV.md` and review it first.

```markdown
---
type: knowledge
project: example
sensitivity: public
memory: shared
status: reviewed
---
# CSV export

## Summary

CSV fields containing commas or newlines must be quoted. The export test checks embedded quotes too.
```

```sh
ai memory brief "CSV export" --project example
ai memory publish "40 Knowledge/CSV.md" --project example
```

Publication previews the exact payload. Add `--apply` only after verifying the destination and content. The local namespace for this example is `relaydeck_example_public`. Notes without a project can appear in project briefs. Never put project-specific material in an unscoped shared note.

## Optional local semantic memory

The default Markdown search uses SQLite FTS5 inside Node. For semantic recall, install [Ollama](https://ollama.com/) and the [Supermemory server](https://supermemory.ai/docs/self-hosting/quickstart) separately. The npm package is the client, not the standalone server. The integration targets server v0.0.9 with its [loopback and data directory settings](https://supermemory.ai/docs/self-hosting/configuration).

Start Ollama. In a separate terminal, download the model and start the server.

```sh
ollama pull qwen3.5:4b
ai server
```

The server uses port 6767 on loopback and Ollama on port 11434. The local embedding model can require a download on first run. In the project terminal run the following to check connectivity, store one synthetic test fact in a separate namespace, and enable local recall for new sessions.

```sh
ai memory health
ai memory selftest --apply
export RELAYDECK_RECALL=1
```

A recall-enabled brief sends the short search query to the local service if a key is available. Eligible results can enter model context. If the service is offline, local Markdown search remains available.

## Optional skills

Relaydeck includes guidance for backend work, game development and documents. The extra catalog is an explicit install. It uses Python 3 and curl to fetch selected archives at pinned commits, verifies file digests before shortening discovery descriptions, and preserves upstream license files listed in [the lock](../extras/skills.lock.json). Review the upstream terms and skills before enabling them.

```sh
npm run skills -- --list
npm run skills -- tdd systematic-debugging verification-before-completion
```

Use `npm run skills` without names for all 23. Restart the agent to discover new skills. The catalog draws from [OpenAI](https://github.com/openai/skills), [Anthropic](https://github.com/anthropics/skills), [Vercel](https://github.com/vercel-labs/agent-skills), [Trail of Bits](https://github.com/trailofbits/skills), [Matt Pocock](https://github.com/mattpocock/skills) and [Superpowers](https://github.com/obra/superpowers).

## Optional MCP and document tools

From the Relaydeck checkout, run the following.

```sh
npm run tools
node scripts/check-tools.mjs
./bin/ai doctor
```

This installs browser QA and performance tools, AST-grep, JavaScript document libraries and XcodeBuildMCP. Browser operations require Chrome. Apple workflows require macOS and Xcode. The MCP check lists the tools exposed by each server without launching a browser or building a project. The `relaydeck-doc-node` helper resolves docx and pptxgenjs.

For Python document tools, create a dedicated environment in the checkout. Python package availability depends on your platform and version.

```sh
python3 -m venv extras/tools/.venv
extras/tools/.venv/bin/python -m pip install -r extras/tools/document-requirements.txt
```

Use `relaydeck-doc-python` from an activated shell. Existing project environments are left alone.

## Troubleshooting

- **Missing runtime** — Close active sessions before running `npm run setup` again. This rebuilds dependencies in the checkout and retains the user profile.
- **Startup error mentioning uv_uptime** — The runtime reads system uptime during startup. Some sandboxed shells disable that OS API. Use a supported terminal environment and check `ai doctor`.
- **Empty graph** — Check `ai doctor` in both splits. Use the same profile and press **r**. A single-agent turn may have no workers.
- **Inbox read-only** — Reply in the original terminal. The panel cannot verify the local connection or request. Keep normal file permissions intact.
- **Unavailable model** — Use `/model` to select an available model and remove any obsolete `RELAYDECK_MODEL` override.
