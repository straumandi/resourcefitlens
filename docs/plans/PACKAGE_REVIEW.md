# Release PR review

The packager split Rust remap flags at spaces in checkout/home paths, so packaging failed in common filesystem locations. Use Cargo encoded flags, preserving caller flags, and compile a real tiny crate in a Unicode path with spaces as a regression. The smoke test compared filenames only when claiming the installation stayed unchanged; compare file-content hashes too, with a regression that rewrites an existing file. Verify the baseline, browser journeys, package and extracted-archive smoke before pushing.

Verified: pnpm check passed (15 Rust, 29 contract and 3 integration tests, plus both new package regressions); pnpm check:ui passed 10/10; pnpm package and pnpm smoke:package passed all 6 archive checks on macOS arm64. The extracted binary also passed the real Docker/k6 smoke with six measured, limit-verified trials and cleanup. Linux packaging and security must pass the pushed CI revision.
