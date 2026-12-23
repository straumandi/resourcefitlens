# MCP server and short answers for agents

Acceptance: a coding agent can write a valid plan without trial and error and can answer "does the new release still fit?" with one call; the same answer is available in the CLI; the server cannot run, write or read anything beyond plans and evidence in the project.

Approach: `brief.rs` reduces the existing report and describes a validated plan. `mcp.rs` exposes both through the official Rust SDK, [`rmcp`](https://github.com/modelcontextprotocol/rust-sdk). `compare --brief` prints the same type.

Decisions:

- `rmcp` instead of a hand-written JSON-RPC loop: it covers the 2026-07-28 revision and older clients, and it is the protocol project's own SDK. Only `macros`, `server` and `transport-io` are enabled, so no HTTP or auth code is included. The lockfile holds 3.16.0, because 3.17.0 was one day old.
- Running a plan is not a tool. `--trust` states that a person reviewed the plan, and an agent must not be able to give that approval to itself. A later version could offer runs of plans that a person named when registering the server, like `session --allow-runs`; that needs its own review.
- `check_plan` accepts a draft, so its input schema carries the full plan format to the agent.
- No MCP roots or sampling. The current revision deprecates them; the project folder comes from the command line.

Risks: a short answer can hide detail, so it repeats the engine's decisions, reasons and limits and never computes its own. A changed `rmcp` major version needs the protocol tests to pass on both revisions.

Verification: `cargo test`, `tests/mcp.test.mjs` (real binary without anything on PATH, both revisions, answers checked against their schemas, refused paths, equality with the CLI), and the packaged binary in `pnpm smoke:package`.
