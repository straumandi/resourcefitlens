# Project site publication

The repository remains private until the owner chooses otherwise. The matching site is implemented at `apps/site`; build with `pnpm build:site`. Output is `apps/site/dist`, with default base `/resourcefitlens/`. Set `PAGES_BASE` for other hosts.

The Pages workflow is `workflow_dispatch` only, with `publish_site` defaulting to false. Neither ordinary pushes nor this implementation PR publish the site. Review the built site and account/organization Pages capabilities before enabling publication. A private repository does not itself guarantee a private Pages site; plan and organization settings affect availability and access.

The full owner sequence (security intake, history scan, release, visibility, Pages and post-publication smoke) is in [release readiness](RELEASE_READINESS.md#owner-operated-sequence). When publication is wanted, select GitHub Actions as the repository's Pages build source, review site visibility, and manually run the publication workflow with `publish_site=true`. Do not change repository visibility just to make deployment work.

The website uses bundled examples only. No local repository inspection, workload execution, or hosted source upload occurs from the site.
