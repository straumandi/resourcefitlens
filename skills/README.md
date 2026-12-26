# ResourceFitLens for coding agents

Your agent can help answer "does the new release of this service still fit the memory and CPU limits the old one ran in?"

- **Tools (MCP server `resourcefitlens`)**: `check_plan` checks an experiment plan while the agent writes it. `compare_releases` reads the evidence of a finished run and gives the verdict for each limit.
- **Skill `resourcefitlens`**: the workflow from plan to verdict, and what the result does not prove.

## Install in Claude Code

```text
/plugin install resourcefitlens --marketplace straumandi/resourcefitlens
```

## Use it

Ask, for example: "Write a plan that compares myapp:1.4 and myapp:1.5 with 128 and 256 MiB."

You need Node.js 22 or newer with npm, on macOS with Apple Silicon or Linux x64 (glibc 2.34 or newer). Windows is not supported yet.

## What runs, and what it can see

The plugin has no hooks and needs no account. At the start of a session, your agent runs `npx` with the npm package [`@straumandi/resourcefitlens`](https://www.npmjs.com/package/@straumandi/resourcefitlens), in exactly the version of this plugin. The first start downloads it from the npm registry. The package has no install scripts, and files in your project cannot change which program starts. The server runs on your computer, talks to the agent over stdin and stdout, and stops with the session.

- **Reads:** plan and evidence files inside the open project. Links that lead outside are refused.
- **Never:** contacts Docker, starts a container or another program, writes a file, or opens a network connection.
- **Reaches your agent, and so its model provider:** names, image references, limits, measurements, host descriptions and error messages in these files.

There is no telemetry. The experiment itself is a separate command, `resourcefitlens run`. It starts containers from your images on your computer and needs `--trust`, which states that you reviewed the plan. The skill tells the agent to show you the plan first.

## More

[Guide to the tools](https://github.com/straumandi/resourcefitlens/blob/main/docs/MCP.md) · [Source code, MIT license](https://github.com/straumandi/resourcefitlens) · [Report a problem](https://github.com/straumandi/resourcefitlens/issues) · [Report a vulnerability](https://github.com/straumandi/resourcefitlens/blob/main/SECURITY.md)
