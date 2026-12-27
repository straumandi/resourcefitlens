# Privacy policy

Last changed: 2026-12-27. This policy covers the ResourceFitLens program, its MCP server, and its plugins and skill for coding agents.

**We collect nothing.** ResourceFitLens has no telemetry, no account and no server of ours. We receive no data about you, your projects or your use of the program.

- **What the program reads:** Test plans, workload scripts and saved results in the folder you name. During a test it reads the state and the resource use of the containers it started.
- **What it stores:** Results are files on your computer. You decide how long to keep them. They can contain image names, facts about your computer such as its CPU, and error messages.
- **Network:** The program sends nothing to us. Its optional browser view is a page served only to your own computer (`127.0.0.1`). A test talks to your Docker engine and sends test requests to the containers it started. A workload script that you write can contact other addresses. The load generator image comes from Docker Hub when you download it.
- **Your coding agent:** If an agent such as Claude uses ResourceFitLens, the answers become part of your conversation. The company behind the agent then handles them under its own privacy policy. We do not see them.
- **Downloads and issues:** npm, GitHub and other services you get the program from, or where you write an issue, have their own privacy policies. An issue on GitHub is public, so remove private details first.

If this ever changes, this page and the [changelog](CHANGELOG.md) will say so before the change is released. The history of this page is public in the repository.

Questions: [open an issue](https://github.com/straumandi/resourcefitlens/issues). To report a security problem in private, see [SECURITY.md](SECURITY.md).
