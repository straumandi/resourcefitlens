# MCP server for coding agents

`resourcefitlens mcp` lets a coding agent check experiment plans and read saved evidence, over the [Model Context Protocol](https://modelcontextprotocol.io) on stdin and stdout. The agent's client starts it; there is no account, network port or background process. It is available since version 0.1.1.

## Set up

Register the server, from the project folder. It needs Node 22 or newer; `npx` downloads the program at the first start:

```sh
claude mcp add resourcefitlens -- npx -y @straumandi/resourcefitlens mcp    # Claude Code
codex mcp add resourcefitlens -- npx -y @straumandi/resourcefitlens mcp     # Codex
```

Clients that use a JSON file, such as a shared `.mcp.json` for Claude Code, take the same command:

```json
{
  "mcpServers": {
    "resourcefitlens": {
      "command": "npx",
      "args": ["-y", "@straumandi/resourcefitlens", "mcp"]
    }
  }
}
```

If `resourcefitlens` is a dev dependency of the project, `npx` starts that version. If you installed the program in another way, write `resourcefitlens` in place of `npx -y @straumandi/resourcefitlens`. If the project allows only another package manager (`devEngines`), npm refuses to run there; use `pnpm dlx @straumandi/resourcefitlens` or `yarn dlx -q @straumandi/resourcefitlens` instead.

The project is, in this order: the folder in `--root`, the project that Claude Code names in `CLAUDE_PROJECT_DIR`, the folder that is open in the client if the client answers that question, or the folder in which the client starts the server. If several folders are open, or to choose another one, add `--root /path/to/project`.

### Cursor, VS Code, Gemini CLI and Antigravity

- Cursor: [install the server](https://cursor.com/install-mcp?name=resourcefitlens&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzdHJhdW1hbmRpL3Jlc291cmNlZml0bGVucyIsIm1jcCJdfQ%3D%3D) for all projects.
- VS Code: [install the server](https://vscode.dev/redirect/mcp/install?name=resourcefitlens&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40straumandi%2Fresourcefitlens%22%2C%22mcp%22%5D%7D) for all projects.
- Gemini CLI: `gemini extensions install https://github.com/straumandi/resourcefitlens`. The extension also contains the skill.
- Google Antigravity: `agy plugin install https://github.com/straumandi/resourcefitlens`. The plugin also contains the skill. It needs a version newer than 0.3.3; older ones do not find the open project there.

The others need version 0.3.3 or newer of the program, because these editors can start a server outside the project. VS Code, Gemini CLI and Antigravity's command line were tested; the Cursor button was not tested in the Cursor editor itself, only the same server in Cursor's command-line agent.

### Claude Code plugin

The plugin registers this server and adds the [ResourceFitLens skill](https://github.com/straumandi/resourcefitlens/blob/main/skills/resourcefitlens/SKILL.md) in one step. It gets the program from npm, in exactly the version of the plugin, so you only need Node 22 or newer with npm. The first start needs the internet. Files in the project, such as `.npmrc` or `node_modules`, cannot change which program starts.

```sh
claude plugin marketplace add straumandi/resourcefitlens
claude plugin install resourcefitlens@resourcefitlens
```

The server gets the folder of the open Claude Code project in `CLAUDE_PROJECT_DIR`. If you registered the server before with `claude mcp add`, remove that entry with `claude mcp remove resourcefitlens`; otherwise Claude Code may offer the same tools twice.

## Tools

| Tool               | Input                                                     | Answer                                                                                                                                                |
| ------------------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check_plan`       | `path` of a plan file, or a draft in `plan`               | Number of trials, load time, the checked workload script, and advice about settings that would make the result useless                                |
| `compare_releases` | `path` of a file from `run --output`, `budget` (optional) | The verdict and, for each memory and CPU budget, what the baseline and the candidate did: OOM kills, failed exits, latency, errors and sampled memory |

The input schema of `check_plan` describes every field of a plan, so an agent can draft one and correct it before anything is saved. With `budget`, `compare_releases` also lists each trial of that budget. Answers are structured and come with a JSON Schema.

`compare_releases` always lists every tested budget. When a budget is `stable` and every trial of both releases passed, its entry has only the limits and the median p95 of both releases (`baselineP95Ms`, `candidateP95Ms`). Every other budget, and a budget requested with `budget`, is described in full.

The same comparison is available in a terminal: `resourcefitlens compare experiment.json --brief`.

## What it cannot do

- **It cannot run a plan**, contact Docker or start any other program. `resourcefitlens run` needs `--trust`, which states that a person reviewed the plan. The agent has to show you the plan and run that command in the shell, where your client can ask you. With `--progress json` it can follow the run; see [progress for programs](RUNNER.md#progress-for-programs).
- It writes no file.
- It reads only inside the project folder. Paths and links that lead outside are refused.
- Names, image references, host descriptions and error messages in the evidence do reach the agent and therefore its model provider.

Protocol revisions: 2026-07-28 and the earlier ones that start with `initialize`. Tests: `tests/mcp.test.mjs`.
