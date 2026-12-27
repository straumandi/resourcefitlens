# ResourceFitLens for Claude

Claude can answer "does the new image still fit the old memory limit?" by comparing two releases under the same limits and load.

This plugin is one skill, a text file with instructions. It teaches Claude how to write a test plan, how to run it after you agree, and how to read a pass, a regression or an inconclusive result.

## Install the program first

The skill uses the ResourceFitLens program, which is not part of this plugin. Follow the [install steps](https://github.com/straumandi/resourcefitlens#get-started). It runs on macOS with Apple Silicon and Linux x64 (glibc 2.34 or newer). Windows is not supported yet. If the program is missing, Claude tells you so and points to the same steps.

## Use it

Running a test needs a local Docker engine. Checking a plan and reading saved results do not. Ask, for example:

- "Does checkout 1.9 still fit in 128 MiB?"
- "Write a plan that compares these two images at 128 and 512 MiB, and check it."
- "Read experiment.json and tell me which limits the new release breaks."

If something does not work, see [help](https://github.com/straumandi/resourcefitlens/blob/main/SUPPORT.md).

## What runs, and what it can see

The plugin itself starts nothing: it has no hooks, no server and no scripts. Claude runs the program as a normal command, so your permission settings apply.

Checking a plan and comparing saved results only read files. Running a plan starts containers from both of your images on your own Docker engine and sends test traffic to them. The load generator k6 comes from Docker Hub. A run needs an option that says a person reviewed the plan, and the skill tells Claude to show you the plan first.

- **Reaches Claude:** image names, limits, test results such as memory use and response times, and error messages.
- **Reaches us:** nothing. The program has no telemetry and needs no account.

## More

If you want Claude to have these answers as tools, the program also contains a local MCP server: see the [guide to the tools](https://github.com/straumandi/resourcefitlens/blob/main/docs/MCP.md).

[Privacy policy](https://github.com/straumandi/resourcefitlens/blob/main/PRIVACY.md) · [Source code, MIT license](https://github.com/straumandi/resourcefitlens) · [Report a problem](https://github.com/straumandi/resourcefitlens/issues) · [Report a vulnerability](https://github.com/straumandi/resourcefitlens/blob/main/SECURITY.md)
