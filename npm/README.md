# ResourceFitLens

Does the new version still fit the memory and CPU limits the old one ran in?

ResourceFitLens runs two Docker images under the same load and the same limits, and tells you whether the new one runs out of memory, fails or gets too slow. It works on your computer, without an account.

## Try it

```sh
npx @straumandi/resourcefitlens demo
```

`pnpm dlx`, `yarn dlx` and `bunx` work too. The demo opens an example result in your browser and needs no Docker.

## Use it in your project

```sh
npm install --save-dev @straumandi/resourcefitlens

npx resourcefitlens plan my.plan.json       # check a plan; starts nothing
npx resourcefitlens run my.plan.json --output experiment.json --trust
npx resourcefitlens compare experiment.json --open
```

[How to write a plan](https://github.com/straumandi/resourcefitlens/blob/main/docs/RUNNER.md). `run` starts containers and is still experimental: trust out-of-memory stops and clear failures, not small speed differences.

## Use it with a coding agent

```sh
claude mcp add resourcefitlens -- npx -y @straumandi/resourcefitlens mcp
codex mcp add resourcefitlens -- npx -y @straumandi/resourcefitlens mcp
```

Then ask, for example, "Does the new image still fit into 256 MB?". The tools only check plans and read results; they never start containers.

## Requirements

- macOS on Apple Silicon, or Linux x64 with glibc 2.34 or newer (not Alpine). Before glibc 2.39, for example on Debian 12, Linux prints a harmless "weak version" warning.
- Node.js 22 or newer
- for `run`: a local Docker engine

The program itself is in a separate package for each system. Your package manager installs only the matching one. There are no install scripts. Don't leave out optional dependencies, for example with `--omit=optional`.

[Documentation](https://github.com/straumandi/resourcefitlens#readme) · [MCP guide](https://github.com/straumandi/resourcefitlens/blob/main/docs/MCP.md) · [Changes](https://github.com/straumandi/resourcefitlens/blob/main/CHANGELOG.md) · [Report a problem](https://github.com/straumandi/resourcefitlens/issues)
