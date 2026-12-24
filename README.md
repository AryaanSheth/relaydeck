# Relaydeck

**One terminal for the task. One for the team.**

Start `ai` in a repository and describe the outcome. In another split, `ai graph` shows which agents are working, who delegated what, and which results have made it back. The next session can pick up from a short Markdown handoff.

![Terminal demo showing an agent delegating search and export work, a nested CSV task, and two verification workers](docs/terminal.svg)

## Windows 11 and portable engines

See the [Windows and multi-engine guide](docs/windows.md) for PowerShell installation, model routing, tracked jobs and paired iMessage prompting. The launcher uses [pstack](src/pstack/THIRD_PARTY.md) across Codex, Claude Code, OpenCode and OMO. Interactive sessions expose different levels of activity. Use `ai run` or `ai swarm` for tracked work. The original OMO setup follows.

## Try the graph in 30 seconds

With Git and Node.js 24 or later, run the following in a terminal. The demo uses fictional data and the real renderer. It needs no package install, credentials or model calls.

```sh
git clone https://github.com/AryaanSheth/relaydeck.git
cd relaydeck
npm run demo
```

## Start a session

Use macOS or Linux with Bash or Zsh. The setup command installs the locked runtime in this checkout. Activation only changes the current shell's PATH.

```sh
npm run setup
source ./activate
cd /path/to/your/project
ai
```

For a ChatGPT subscription, enter `/login chatgpt-subscription` in the first session and choose a model with `/model`. Bring your own account. Model use and parallel agents count against your provider's limits.

Open a second terminal and run the graph from the clone. It can follow sessions across projects.

```sh
cd /path/to/relaydeck
./bin/ai graph
```

Already using a command named `ai`? Run `./bin/relaydeck` from the checkout or use its absolute path from any project. See [shell setup and optional tools](docs/setup.md) for permanent activation.

## Keep a long session running

The graph counts workers separately from the lead. **0 workers running** can still mean the lead is editing code. Look at its status, checklist and last action. If the connection goes silent or a login expires, the panel can show a warning without printing the raw error.

On macOS, Relaydeck prevents idle sleep during active work on AC power. For the same protection on battery above 30%, launch with `RELAYDECK_AWAKE=balanced ai`. [Power settings and sign-in recovery](docs/setup.md#long-sessions) cover the other options.

## Give it an outcome

> Add CSV export to the search results. Have one worker inspect the API contract and another check the UI. Implement the smallest compatible change, test empty results and quoted values, then leave a handoff with the commands you ran.

The lead chooses how to split the work. A quick question may need no workers. A real dependency workflow appears in waves. For ordinary workers, time and task names group related launches. Indentation follows parent IDs. A return arrow requires a recorded delivery. Two tasks starting together do not establish a dependency.

| Command | Purpose |
| --- | --- |
| `ai` or `ai "goal"` | Start in the current Git project or folder |
| `ai -c` or `ai -r` | Continue the last session or select one |
| `ai graph` | Watch live work, decisions and handoffs |
| `ai graph --once` | Print a snapshot |
| `ai auth status` | Check the local ChatGPT login without making a model call |
| `ai auth repair` | Use a matching saved login when the default has expired |
| `ai memory search "term"` | Find an earlier decision locally |
| `ai doctor` | Show the profile, vault, skills and tool availability |

In the graph, press **g** to fold completed groups, **i** for the decision inbox, **[** or **]** for history, **r** to follow live work, and **q** to close the panel. Use the arrows to scroll.

For a structured question, check the project and session. Choose a number or press **t** to type, then **Enter** to review and **s** to send. Use **Tab** to change requests. Plain chat questions, permissions, credentials and read-only requests stay in the original session. Reply routing is experimental and depends on the runtime's local terminal control connection.

## What stays on your machine

Relaydeck keeps a separate profile in `~/.relaydeck/runtime` and an Obsidian-compatible vault in `~/.relaydeck/vault`. You can read and edit the Markdown with any editor. Project IDs are derived from the Git root or current directory. Moving a project changes its ID.

The memory commands do not automatically publish your vault. Your agent still has file access and sends context to its configured model provider. Review [data boundaries](SECURITY.md) before using private repositories. [Supermemory, skills and MCPs](docs/setup.md) are optional.

## Development

After `npm run setup`, run `npm test` for the local test suite and `npm run check` to scan the Git index for private paths, credential patterns and dependency sources. Neither needs an account. Run `npm run tools` and `node scripts/check-tools.mjs` to test the optional MCP connections.

## Runtime and license

Relaydeck is an independent CLI built around [OmO Native](https://github.com/code-yeongyu/oh-my-openagent), pinned in the lockfile. It uses the runtime's journals and terminal controls. For provider setup, see the [upstream guide](https://github.com/code-yeongyu/oh-my-openagent/blob/dev/docs/guide/installation.md).

The original Relaydeck code is [MIT licensed](LICENSE). Dependencies and separately downloaded skills retain their respective upstream terms.
