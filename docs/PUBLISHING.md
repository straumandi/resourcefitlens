# Project site publication

The matching site is implemented at `apps/site`; build with `pnpm build:site`. Output is `apps/site/dist`, with default base `/resourcefitlens/`. Set `PAGES_BASE` for other hosts.

The site is published at <https://straumandi.github.io/resourcefitlens/>. GitHub Pages uses GitHub Actions as its build source. The Pages workflow is `workflow_dispatch` only, with `publish_site` defaulting to false, so ordinary pushes never publish the site.

To publish an update, merge the reviewed site change into `main`, run the workflow there with `publish_site=true`, then check the live site. The first publication is recorded in [release readiness](RELEASE_READINESS.md#launch-record---010).

The website uses bundled examples only. No local repository inspection, workload execution, or hosted source upload occurs from the site.
