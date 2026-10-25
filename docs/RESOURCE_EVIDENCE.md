# Resource evidence

The experimental runner samples the target and the load-generator containers during the **measured phase only**. Readiness probes and warmup traffic are complete before sampling starts, so they cannot contaminate the samples.

## Source

Samples come from the Docker Engine stats stream (`GET /containers/{name}/stats?stream=true`). The runner reaches it through `docker system dial-stdio` with the same pinned context endpoint as every other runner command, and never guesses a socket path. Docker emits about one object per second. Each trial uses one streaming process per container, bounded to 4 000 samples and 256 KiB per line, and stopped as soon as the measured load finishes.

Each trial records `targetResources` and `generatorResources`:

| Field                                             | Unit            | Meaning                                                                                                                                                    |
| ------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source`, `phase`                                 | —               | `docker-engine-stats-stream`, `measured`                                                                                                                   |
| `samples`, `firstRead`, `lastRead`                | count, RFC 3339 | Docker's own sample timestamps                                                                                                                             |
| `peakWorkingSetMiB`                               | MiB             | Largest **sampled** working set: `usage − inactive_file` (cgroup v2) or `total_inactive_file` (v1), as the Docker CLI computes it                          |
| `cpuSeconds`                                      | s               | CPU time between the first and last sample                                                                                                                 |
| `cpuUtilization`                                  | fraction        | Target: share of its CPU quota. Generator: share of all host CPUs (it has no quota). Derived as Δcpu / Δsystem_cpu_usage, scaled by online CPUs and quota. |
| `periods`, `throttledPeriods`, `throttledSeconds` | count, s        | CFS throttling deltas over the phase                                                                                                                       |

`peakMemoryMiB` on a trial is the sampled target peak. It is **not** an exact application peak: Docker does not report a peak on cgroup v2, and spikes shorter than the sampling interval can be missed. The configured memory limit is never reported as a peak. A value that cannot be derived, for example from fewer than two samples, stays `null` and is shown as "Unavailable".

## Validity policy

`generatorHealthy` is:

- `false` when k6 dropped iterations, when fewer than 80% of scheduled requests completed, or when the generator used **≥ 80% of host CPU** (it may have limited the result)
- `null` (unknown, so the trial is inconclusive) when fewer than two generator samples or no utilization could be observed, required target observations are absent, or either stream failed/ended before owner stop
- `true` only when the work completed **and** generator CPU was observed below the limit

Interference from processes outside the target and generator containers is **not observable** through the Engine API and is not claimed. The host description records CPUs, memory, engine and cgroup version from preflight.

## Failures

Both samplers are stopped concurrently as soon as load completes. A premature EOF, including a graceful chunked end before owner stop, cannot certify full measured-phase coverage. Partial samples remain available and collection diagnostics are retained on the trial; missing target stats cannot silently pass.

If the measured load fails, the trial keeps the verified limits, the target's final state (`oomKilled`, `exitCode`) and the samples up to the failure, with the error. The trial stays invalid because measurement did not complete, but the termination evidence is not lost.

## Overhead and limits

- Two short-lived Docker CLI processes per trial (target, generator), each streaming about 1 sample/s. The stats collection itself runs in the Docker daemon.
- Docker Desktop reports values from its Linux VM; CPU counts and memory refer to that VM.
- The earlier implementation at `fd34c1a` was validated locally on Docker29.8.2 (Docker Desktop, linux/arm64 VM, cgroupv2) with11 target and10 generator samples per10s phase. This is not evidence for the subsequent completion/error-handling changes.
- Fresh native validation of these changes is blocked locally: the Docker Desktop socket is unavailable. CI must exercise the changed lifecycle. In particular, a generator stream that naturally closes just before the load future returns is conservatively unavailable; that operational race needs real-engine evidence before release.
