//! Container resource observations from the Docker Engine stats stream, reached through
//! `docker system dial-stdio` so the pinned context/endpoint is used and no socket path is
//! guessed. Parsing and summarizing are pure; `Sampler` owns the one streaming process.
use crate::model::ResourceSamples;
use anyhow::{Context, Result, bail};
use serde_json::Value;
use std::{process::Stdio, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::{Child, Command},
    sync::oneshot,
    task::JoinHandle,
};

/// Docker emits about one sample per second; a measured phase is at most 120 s.
pub const SAMPLES_MAX: usize = 4000;
const LINE_MAX: usize = 256 * 1024;
pub const SOURCE: &str = "docker-engine-stats-stream";

/// One Engine stats object, reduced to the fields the report uses.
#[derive(Clone, Debug, PartialEq)]
pub struct Sample {
    pub read: String,
    pub working_set_bytes: Option<u64>,
    pub cpu_total_ns: Option<u64>,
    pub system_cpu_ns: Option<u64>,
    pub online_cpus: Option<u64>,
    pub periods: Option<u64>,
    pub throttled_periods: Option<u64>,
    pub throttled_ns: Option<u64>,
}
impl Sample {
    /// Working set as the Docker CLI computes it: usage minus inactive file cache
    /// (`inactive_file` on cgroup v2, `total_inactive_file` on v1).
    pub fn parse(v: &Value) -> Option<Self> {
        let read = v["read"].as_str()?;
        // A stopped container reports a zero timestamp and empty counters.
        if read.starts_with("0001-") || read.len() > 64 {
            return None;
        }
        let memory = &v["memory_stats"];
        let inactive = memory["stats"]["inactive_file"]
            .as_u64()
            .or_else(|| memory["stats"]["total_inactive_file"].as_u64())
            .unwrap_or(0);
        let cpu = &v["cpu_stats"];
        Some(Self {
            read: read.to_owned(),
            working_set_bytes: memory["usage"].as_u64().map(|u| u.saturating_sub(inactive)),
            cpu_total_ns: cpu["cpu_usage"]["total_usage"].as_u64(),
            system_cpu_ns: cpu["system_cpu_usage"].as_u64(),
            online_cpus: cpu["online_cpus"].as_u64().filter(|n| *n > 0),
            periods: cpu["throttling_data"]["periods"].as_u64(),
            throttled_periods: cpu["throttling_data"]["throttled_periods"].as_u64(),
            throttled_ns: cpu["throttling_data"]["throttled_time"].as_u64(),
        })
    }
}

fn delta(first: Option<u64>, last: Option<u64>) -> Option<u64> {
    last?.checked_sub(first?)
}

/// Summarizes measured-phase samples. `cpu_quota` is the container's CPU limit; without one,
/// utilization is relative to all host CPUs. Values that cannot be derived stay `None`.
pub fn summarize(samples: &[Sample], cpu_quota: Option<f64>) -> ResourceSamples {
    let first = samples.first();
    let last = samples.last();
    let peak = samples
        .iter()
        .filter_map(|s| s.working_set_bytes)
        .max()
        .map(|b| b as f64 / 1024. / 1024.);
    let (cpu, system) = match (first, last) {
        (Some(a), Some(b)) if samples.len() >= 2 => (
            delta(a.cpu_total_ns, b.cpu_total_ns),
            delta(a.system_cpu_ns, b.system_cpu_ns),
        ),
        _ => (None, None),
    };
    let cpus = last.and_then(|s| s.online_cpus);
    // system_cpu_usage advances by wall time × host CPUs, so Δcpu / Δsystem is the share of
    // the whole host; dividing by the quota's share of the host gives quota utilization.
    let utilization = match (cpu, system, cpus) {
        (Some(c), Some(s), Some(n)) if s > 0 => {
            let host_share = c as f64 / s as f64;
            Some(match cpu_quota {
                Some(q) if q > 0. => host_share * n as f64 / q,
                _ => host_share,
            })
        }
        _ => None,
    };
    let pair = |f: fn(&Sample) -> Option<u64>| match (first, last) {
        (Some(a), Some(b)) if samples.len() >= 2 => delta(f(a), f(b)),
        _ => None,
    };
    ResourceSamples {
        source: SOURCE.into(),
        phase: "measured".into(),
        samples: samples.len(),
        first_read: first.map(|s| s.read.clone()),
        last_read: last.map(|s| s.read.clone()),
        peak_working_set_mi_b: peak,
        cpu_seconds: cpu.map(|c| c as f64 / 1e9),
        cpu_utilization: utilization.filter(|u| u.is_finite() && *u >= 0.),
        periods: pair(|s| s.periods),
        throttled_periods: pair(|s| s.throttled_periods),
        throttled_seconds: pair(|s| s.throttled_ns).map(|n| n as f64 / 1e9),
    }
}

/// Removes HTTP/1.1 chunked framing incrementally.
#[derive(Default)]
pub struct Dechunker {
    pending: Vec<u8>,
    /// Chunk data bytes still expected.
    remaining: usize,
    /// CRLF bytes after chunk data still to skip.
    trailer: usize,
    pub done: bool,
}
impl Dechunker {
    pub fn push(&mut self, bytes: &[u8], body: &mut Vec<u8>) -> Result<()> {
        self.pending.extend_from_slice(bytes);
        while !self.done {
            if self.remaining > 0 {
                let take = self.remaining.min(self.pending.len());
                body.extend(self.pending.drain(..take));
                self.remaining -= take;
                if self.remaining > 0 {
                    return Ok(());
                }
                self.trailer = 2;
                continue;
            }
            if self.trailer > 0 {
                let skip = self.trailer.min(self.pending.len());
                self.pending.drain(..skip);
                self.trailer -= skip;
                if self.trailer > 0 {
                    return Ok(());
                }
                continue;
            }
            let Some(end) = self.pending.windows(2).position(|w| w == b"\r\n") else {
                if self.pending.len() > 64 {
                    bail!("Malformed chunked stats stream");
                }
                return Ok(());
            };
            let line = std::str::from_utf8(&self.pending[..end])?;
            let size = line.split(';').next().unwrap_or("").trim();
            let size = usize::from_str_radix(size, 16).context("Malformed chunk size")?;
            self.pending.drain(..end + 2);
            if size == 0 {
                self.done = true;
            } else {
                self.remaining = size;
            }
        }
        Ok(())
    }
}

/// Splits a response into its status line/headers and body. Returns `None` until the headers
/// are complete.
fn headers(buffer: &[u8]) -> Option<(String, usize)> {
    let end = buffer.windows(4).position(|w| w == b"\r\n\r\n")?;
    Some((
        String::from_utf8_lossy(&buffer[..end]).into_owned(),
        end + 4,
    ))
}

/// One stats stream for one container during one phase. Bounded in samples, line size and
/// lifetime; dropping it kills the stream process.
pub struct Sampler {
    stop: Option<oneshot::Sender<()>>,
    task: JoinHandle<Collection>,
}
impl Sampler {
    pub fn start(endpoint: Option<String>, container: String, wait_for_container: bool) -> Self {
        let (stop, stopped) = oneshot::channel();
        let task = tokio::spawn(collect(endpoint, container, wait_for_container, stopped));
        Self {
            stop: Some(stop),
            task,
        }
    }
    /// Stops the stream and returns the samples, or why none could be collected.
    pub async fn finish(mut self) -> Result<Collection> {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        Ok(tokio::time::timeout(Duration::from_secs(5), &mut self.task)
            .await
            .context("Stats sampler did not stop")??)
    }
}
impl Drop for Sampler {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn spawn(endpoint: &Option<String>) -> Result<Child> {
    let mut command = Command::new("docker");
    if let Some(endpoint) = endpoint {
        command.args(["--host", endpoint]);
        for name in [
            "DOCKER_HOST",
            "DOCKER_CONTEXT",
            "DOCKER_TLS_VERIFY",
            "DOCKER_CERT_PATH",
        ] {
            command.env_remove(name);
        }
    }
    command
        .args(["system", "dial-stdio"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    crate::process::spawn(&mut command).context("Docker CLI unavailable for stats")
}

/// Samples are preserved even if collection failed; only an owner-stopped stream
/// establishes coverage through the end of this measured phase.
pub struct Collection {
    pub samples: Vec<Sample>,
    pub error: Option<String>,
}
async fn collect(
    endpoint: Option<String>,
    container: String,
    wait_for_container: bool,
    stopped: oneshot::Receiver<()>,
) -> Collection {
    let mut samples = Vec::new();
    let result = collect_samples(
        endpoint,
        container,
        wait_for_container,
        stopped,
        &mut samples,
    )
    .await;
    Collection {
        samples,
        error: result.err().map(|e| e.to_string()),
    }
}
async fn collect_samples(
    endpoint: Option<String>,
    container: String,
    wait_for_container: bool,
    mut stopped: oneshot::Receiver<()>,
    samples: &mut Vec<Sample>,
) -> Result<()> {
    // A generator container is created by the load command itself; retry until it exists.
    for attempt in 0..50 {
        let mut child = spawn(&endpoint)?;
        let mut stdin = child.stdin.take().context("No stats input")?;
        let mut stdout = child.stdout.take().context("No stats output")?;
        // Keep stdin open: closing it ends the request on some daemons.
        stdin
            .write_all(
                format!(
                    "GET /containers/{container}/stats?stream=true HTTP/1.1\r\nHost: docker\r\nConnection: close\r\n\r\n"
                )
                .as_bytes(),
            )
            .await?;
        let (mut raw, mut body, mut chunks) = (Vec::new(), Vec::new(), Dechunker::default());
        let mut status = None;
        let mut buffer = [0u8; 16 * 1024];
        loop {
            let n = tokio::select! {
                n = stdout.read(&mut buffer) => n?,
                _ = &mut stopped => return Ok(()),
            };
            if n == 0 {
                break;
            }
            if status.is_none() {
                raw.extend_from_slice(&buffer[..n]);
                let Some((head, start)) = headers(&raw) else {
                    if raw.len() > 64 * 1024 {
                        bail!("Oversized stats response headers");
                    }
                    continue;
                };
                status = head.split_whitespace().nth(1).map(str::to_owned);
                if status.as_deref() != Some("200") {
                    break;
                }
                let rest = raw.split_off(start);
                chunks.push(&rest, &mut body)?;
            } else {
                chunks.push(&buffer[..n], &mut body)?;
            }
            while let Some(end) = body.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = body.drain(..=end).collect();
                if let Ok(value) = serde_json::from_slice::<Value>(&line)
                    && let Some(sample) = Sample::parse(&value)
                    && samples.len() < SAMPLES_MAX
                {
                    samples.push(sample);
                }
            }
            if body.len() > LINE_MAX {
                bail!("Stats line exceeded {LINE_MAX} bytes");
            }
            if chunks.done {
                break;
            }
        }
        drop(stdin);
        let _ = child.kill().await;
        match status.as_deref() {
            Some("200") => {
                bail!("Docker stats stream ended before measured-phase sampling was stopped")
            }
            Some("404") if wait_for_container && attempt < 49 => {
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_millis(200)) => continue,
                    _ = &mut stopped => return Ok(()),
                }
            }
            Some(code) => bail!("Docker stats request failed with HTTP {code}"),
            None => bail!("Docker stats stream closed before a response"),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn stats(read: &str, usage: u64, cpu: u64, system: u64, throttled: u64) -> Value {
        json!({"read":read,"memory_stats":{"usage":usage,"limit":67108864,"stats":{"inactive_file":1048576}},
            "cpu_stats":{"cpu_usage":{"total_usage":cpu},"system_cpu_usage":system,"online_cpus":4,
            "throttling_data":{"periods":10 + throttled,"throttled_periods":throttled,"throttled_time":throttled * 1_000_000}}})
    }
    #[test]
    fn working_set_excludes_inactive_file_cache_and_zero_samples_are_skipped() {
        let s = Sample::parse(&stats("2026-10-25T03:16:15.9Z", 20 * 1048576, 0, 0, 0)).unwrap();
        assert_eq!(s.working_set_bytes, Some(19 * 1048576));
        assert!(Sample::parse(&stats("0001-01-01T00:00:00Z", 0, 0, 0, 0)).is_none());
        assert!(Sample::parse(&json!({})).is_none());
    }
    #[test]
    fn summaries_use_deltas_across_the_phase_and_name_the_peak_as_sampled() {
        let samples: Vec<_> = [
            stats("t1", 10 * 1048576, 1_000_000_000, 100_000_000_000, 0),
            stats("t2", 41 * 1048576, 2_000_000_000, 104_000_000_000, 3),
            stats("t3", 30 * 1048576, 3_000_000_000, 108_000_000_000, 5),
        ]
        .iter()
        .filter_map(Sample::parse)
        .collect();
        // Two CPU seconds over 8 s of host time on 4 CPUs (2 s wall): 1 core = 100% of a 1-CPU quota.
        let r = summarize(&samples, Some(1.0));
        assert_eq!(r.samples, 3);
        assert_eq!(r.peak_working_set_mi_b, Some(40.));
        assert_eq!(r.cpu_seconds, Some(2.));
        assert_eq!(r.cpu_utilization, Some(1.0));
        assert_eq!((r.periods, r.throttled_periods), (Some(5), Some(5)));
        assert_eq!(r.throttled_seconds, Some(0.005));
        assert_eq!(summarize(&samples, None).cpu_utilization, Some(0.25));
        let one = summarize(&samples[..1], Some(1.0));
        assert_eq!(
            (one.cpu_seconds, one.cpu_utilization, one.throttled_periods),
            (None, None, None)
        );
        assert_eq!(one.peak_working_set_mi_b, Some(9.));
        let none = summarize(&[], None);
        assert_eq!((none.samples, none.peak_working_set_mi_b), (0, None));
    }
    #[test]
    fn chunked_streams_are_reassembled_across_arbitrary_splits() {
        let wire = b"5\r\nhello\r\n7;ext=1\r\n world\n\r\n0\r\n\r\n";
        for split in 1..wire.len() {
            let (mut d, mut body) = (Dechunker::default(), Vec::new());
            d.push(&wire[..split], &mut body).unwrap();
            d.push(&wire[split..], &mut body).unwrap();
            assert_eq!(body, b"hello world\n", "split at {split}");
            assert!(d.done);
        }
        let mut body = Vec::new();
        assert!(Dechunker::default().push(b"zz\r\n", &mut body).is_err());
    }
}
