# Security reporting

Do not include a suspected vulnerability, exploit, secret, Docker credential,
private image name or unredacted experiment in a public issue or pull request.

## Report privately

Use GitHub's private vulnerability reporting: open the repository's **Security** tab
and choose **Report a vulnerability** ([direct link](https://github.com/straumandi/resourcefitlens/security/advisories/new)).
Only the maintainer can read the report. If the form is unavailable, open an issue that
asks for a private contact and contains no details.

This is an independent project maintained on a best-effort basis. No response or fix
deadline is promised.

## Scope and useful details

Describe the affected version/commit, archive target, OS/architecture, shortest
reproduction and expected impact. Distinguish analysis-only evidence imports from
trusted Docker execution. Prefer a synthetic fixture. Remove environment values,
absolute personal paths, host/registry identifiers, source and session credentials.
Ask privately before sending a larger report or workload.

Only the latest released version receives security fixes.
The Docker/k6 runner is experimental. Imported report
commands never execute; `run --trust` executes images and Docker access is powerful.
Containers do not make hostile images safe. See [the threat model](docs/engineering/THREAT_MODEL.md).
