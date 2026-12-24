//! Experimental Docker CLI adapter. Requires explicit trust and locally available images.
use crate::model::{
    Budget, Completion, Experiment, ExperimentVersion, Policy, Trial, Variant, validate_budgets,
    validate_policy,
};
use crate::preflight;
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};
/// An experiment for `resourcefitlens run`. `resourcefitlens plan <file>` applies further
/// rules without contacting Docker: budget IDs are unique and use letters, numbers and
/// hyphens; repetitions is at least policy.minValidTrials; policy.allowedFailures is lower
/// than policy.minValidTrials; budgets × repetitions × 2 is at most 120 trials, with at most
/// 3600 seconds of warmup and measurement in total.
#[derive(Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(extend("oneOf" = [{"required": ["requestPath"]}, {"required": ["workload"]}]))]
pub struct Plan {
    #[schemars(extend("const" = 1))]
    pub schema_version: u32,
    #[schemars(length(min = 1, max = crate::model::TEXT_MAX))]
    pub name: String,
    /// Local Docker image of the current release. It is never pulled.
    #[schemars(length(min = 1, max = 255), regex(pattern = r"^[^\s-]\S*$"))]
    pub baseline: String,
    /// Local Docker image of the release under test. It is never pulled.
    #[schemars(length(min = 1, max = 255), regex(pattern = r"^[^\s-]\S*$"))]
    pub candidate: String,
    /// Port the service listens on inside its container.
    #[schemars(range(min = 1))]
    pub port: u16,
    /// Path that answers successfully once the service is ready.
    #[schemars(length(max = 1023), regex(pattern = r"^/(?!/)[^\r\n#]*$"))]
    pub health_path: String,
    /// Path the built-in GET workload requests. Exactly one of this or `workload` is set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(
        with = "String",
        length(max = 1023),
        regex(pattern = r"^/(?!/)[^\r\n#]*$")
    )]
    pub request_path: Option<String>,
    /// A user-supplied k6 script; see docs/WORKLOADS.md.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "crate::workload::WorkloadSpec")]
    pub workload: Option<crate::workload::WorkloadSpec>,
    /// Memory and CPU limits to test both releases under.
    #[schemars(length(min = 1, max = 24))]
    pub budgets: Vec<Budget>,
    pub policy: Policy,
    /// Trials per release and budget.
    #[schemars(range(min = 1, max = 10))]
    pub repetitions: usize,
    #[schemars(range(max = 30))]
    pub warmup_seconds: u64,
    /// Measured seconds per trial.
    #[schemars(range(min = 1, max = 120))]
    pub duration_seconds: u64,
    /// Requests per second, or script iterations per second with `workload`.
    #[schemars(range(min = 1, max = 200))]
    pub requests_per_second: u32,
    /// The validated script, read by `load_workload` before any Docker operation.
    #[serde(skip)]
    pub script: Option<crate::workload::Script>,
}
/// Reads and validates the plan's workload script, if it names one, relative to the plan file.
pub fn load_workload(p: &mut Plan, plan_path: &Path) -> Result<()> {
    if let Some(spec) = &p.workload {
        let path = crate::workload::locate(plan_path, spec)?;
        p.script = Some(crate::workload::read(&path)?);
    }
    Ok(())
}
/// What the generator runs, for previews and evidence.
pub fn workload_identity(p: &Plan, generator: &str) -> crate::model::WorkloadIdentity {
    use crate::model::{WorkloadIdentity, WorkloadKind};
    let (kind, name, sha256, bytes) = match &p.script {
        Some(s) => (
            WorkloadKind::Script,
            s.name.clone(),
            Some(s.sha256.clone()),
            Some(s.bytes as u64),
        ),
        None => (
            WorkloadKind::Builtin,
            format!("GET {}", p.request_path.as_deref().unwrap_or("")),
            None,
            None,
        ),
    };
    WorkloadIdentity {
        kind,
        name,
        sha256,
        bytes,
        generator: generator.to_owned(),
        k6_version: preflight::K6_VERSION.to_owned(),
        iterations_per_second: p.requests_per_second,
        measured_seconds: p.duration_seconds,
        warmup_seconds: p.warmup_seconds,
        phases: "Readiness uses a built-in single-request probe. Warmup and measurement are separate k6 runs against the same target; only the measured run's scenario-tagged counters are recorded, so setup()/teardown() traffic and warmup are excluded.".into(),
    }
}
/// Label on every container and network a run creates; its value is the run ID.
pub const OWNER_LABEL: &str = "dev.resourcefitlens.run";
/// Every owned resource name starts with this prefix followed by the run ID.
fn prefix(run_id: &str) -> String {
    format!("resourcefitlens-{run_id}-")
}
fn owner(run_id: &str) -> String {
    format!("{OWNER_LABEL}={run_id}")
}
/// Ownership ledger beside the output. Each resource name is recorded before it is created, and
/// the file is replaced atomically, so a crash at any point leaves a ledger naming everything
/// the run could have created.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Ledger {
    pub run_id: String,
    pub containers: Vec<String>,
    pub network: String,
    #[serde(default)]
    pub endpoint: Option<String>,
    #[serde(default)]
    pub daemon_id: Option<String>,
    #[serde(default)]
    pub generator_id: Option<String>,
    #[serde(default)]
    pub platform: Option<String>,
    /// File name (beside the ledger) of the partial experiment checkpoint.
    #[serde(default)]
    pub checkpoint: Option<String>,
}
impl Plan {
    /// Budgets × repetitions × 2 versions.
    pub fn total_trials(&self) -> usize {
        self.budgets.len() * self.repetitions * 2
    }
}
pub fn validate(p: &Plan) -> Result<()> {
    ensure!(p.schema_version == 1, "Unsupported plan schema");
    validate_budgets(&p.budgets)?;
    for b in &p.budgets {
        ensure!(
            b.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "Runner budget IDs must use letters, numbers and hyphens"
        );
    }
    validate_policy(&p.policy)?;
    ensure!(
        p.port > 0 && p.repetitions >= p.policy.min_valid_trials && p.repetitions <= 10,
        "Invalid port/repetition count"
    );
    ensure!(
        (1..=120).contains(&p.duration_seconds)
            && p.warmup_seconds <= 30
            && (1..=200).contains(&p.requests_per_second),
        "Preview supports measured 1–120s, warmup 0–30s, rate 1–200/s"
    );
    ensure!(
        !p.name.trim().is_empty()
            && crate::model::utf16_len(&p.name) <= crate::model::TEXT_MAX
            && !crate::privacy::has_control(&p.name),
        "Plan name must be 1–1024 characters without control characters"
    );
    for image in [&p.baseline, &p.candidate] {
        ensure!(
            !image.starts_with('-')
                && !image.is_empty()
                && image.len() < 256
                && !image.chars().any(char::is_whitespace),
            "Invalid image reference"
        );
    }
    ensure!(
        p.request_path.is_some() != p.workload.is_some(),
        "Set exactly one of requestPath (built-in GET workload) or workload.script"
    );
    ensure!(
        p.workload.is_none() || p.script.is_some(),
        "The workload script was not loaded"
    );
    for path in std::iter::once(&p.health_path).chain(p.request_path.as_ref()) {
        ensure!(
            path.starts_with('/')
                && !path.starts_with("//")
                && !path.contains(['\n', '\r', '#'])
                && path.len() < 1024,
            "Expected a relative HTTP path"
        );
    }
    ensure!(
        p.total_trials() <= 120,
        "Preview supports at most 120 total trials"
    );
    ensure!(
        p.budgets.len() as u64 * p.repetitions as u64 * 2 * (p.duration_seconds + p.warmup_seconds)
            <= 3600,
        "Preview supports at most 3600 aggregate workload seconds"
    );
    Ok(())
}
pub fn work_summary(p: &Plan) -> Value {
    let trials = p.budgets.len() as u64 * p.repetitions as u64 * 2;
    let iterations =
        trials * (p.duration_seconds + p.warmup_seconds) * u64::from(p.requests_per_second);
    let mut summary = json!({"totalTrials": trials, "measuredSeconds": trials * p.duration_seconds, "warmupSeconds": trials * p.warmup_seconds, "scheduledIterations": iterations, "readinessAttemptsMax": trials * 5, "note":"Sequential trials; readiness probes and Docker/setup/cleanup time are additional. CPU quotas are not dedicated cores."});
    if let Some(s) = &p.script {
        summary["workload"] = json!({
            "script": s.name, "sha256": s.sha256, "bytes": s.bytes, "imports": s.imports,
            "setup": s.has_setup, "teardown": s.has_teardown,
            "k6Runs": trials * if p.warmup_seconds > 0 { 2 } else { 1 },
        });
        summary["risks"] = json!([
            "The script is code: it runs in the k6 generator container with access to the target network. Outbound network access is not restricted. Containers and consent are not a security sandbox.",
            "setup() and teardown() run once per warmup and once per measured k6 run; they are excluded from measured counters but still reach the target.",
            "Each iteration may send several requests; the rate is iterations per second.",
            "The target container is recreated for every trial, so no state persists between trials.",
        ]);
    }
    summary
}
/// What a trial is doing. Reported as it happens; no progress fraction or ETA is invented.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    /// Preflight, generator version probe, network or target container creation.
    Preparing,
    Readiness,
    Warmup,
    Measuring,
    /// Reading the target's final state and the resource samples.
    Collecting,
    /// Removing owned resources after the run ended, failed or was cancelled.
    Cleanup,
}
/// Progress a run reports to the terminal or the local API.
pub enum Event {
    /// Preflight passed; every later call uses this engine and these image identities.
    Pinned(Box<preflight::Preflight>),
    Trial {
        budget: Budget,
        variant: Variant,
        repetition: usize,
    },
    Stage(Stage),
    /// The evidence so far, after each trial and once more before it is saved.
    Evidence(Box<Experiment>),
    /// Owned-resource cleanup ended; `residual` names what remains, `error` why it could not run.
    Cleaned {
        residual: Vec<String>,
        error: Option<String>,
    },
}
pub type Progress<'a> = &'a (dyn Fn(Event) + Send + Sync);
tokio::task_local! { static ENDPOINT: String; }
async fn command(args: &[String], stdin: Option<String>, seconds: u64) -> Result<(i32, String)> {
    let mut builder = Command::new("docker");
    if let Ok(endpoint) = ENDPOINT.try_with(Clone::clone) {
        builder.args(["--host", &endpoint]);
        for name in [
            "DOCKER_HOST",
            "DOCKER_CONTEXT",
            "DOCKER_TLS_VERIFY",
            "DOCKER_CERT_PATH",
            "DOCKER_API_VERSION",
            "DOCKER_DEFAULT_PLATFORM",
        ] {
            builder.env_remove(name);
        }
    }
    builder
        .args(args)
        .stdin(if stdin.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = crate::process::spawn(&mut builder)
        .context("Docker CLI unavailable; install Docker and start an engine")?;
    let mut input = child.stdin.take();
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let work = async {
        if let (Some(mut pipe), Some(data)) = (input.take(), stdin) {
            pipe.write_all(data.as_bytes()).await?;
            drop(pipe);
        }
        let read = |mut pipe: tokio::io::Take<_>| async move {
            let mut bytes = Vec::new();
            pipe.read_to_end(&mut bytes).await?;
            Ok::<_, anyhow::Error>(bytes)
        };
        let (out, err, status) = tokio::join!(
            read(stdout.take(2 * 1024 * 1024 + 1)),
            async {
                let mut bytes = Vec::new();
                stderr.take(1024 * 1024 + 1).read_to_end(&mut bytes).await?;
                Ok::<_, anyhow::Error>(bytes)
            },
            child.wait()
        );
        let out = out?;
        let err = err?;
        ensure!(
            out.len() <= 2 * 1024 * 1024 && err.len() <= 1024 * 1024,
            "Docker output exceeded capture limits"
        );
        let code = status?.code().unwrap_or(-1);
        if code != 0 {
            bail!(
                "Docker command failed (exit {code}): {}",
                crate::safe(&String::from_utf8_lossy(&err))
                    .chars()
                    .take(1500)
                    .collect::<String>()
            );
        }
        Ok((code, String::from_utf8(out)?))
    };
    tokio::time::timeout(Duration::from_secs(seconds), work)
        .await
        .context("Docker operation timed out")?
}
pub(crate) async fn docker(args: &[&str]) -> Result<String> {
    command(
        &args.iter().map(|s| s.to_string()).collect::<Vec<_>>(),
        None,
        30,
    )
    .await
    .map(|(_, s)| s)
}
async fn inspect(name: &str) -> Result<Value> {
    serde_json::from_str::<Vec<Value>>(&docker(&["inspect", name]).await?)?
        .into_iter()
        .next()
        .context("Missing container inspect result")
}
/// What cleanup did. `residual` lists resources that still exist afterwards, with the reason;
/// cleanup is complete only when it is empty.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct CleanupReport {
    pub removed: Vec<String>,
    pub absent: Vec<String>,
    pub residual: Vec<String>,
}
impl CleanupReport {
    pub fn complete(&self) -> bool {
        self.residual.is_empty()
    }
}
pub async fn cleanup(ledger: &Ledger) -> Result<CleanupReport> {
    let endpoint = ledger.endpoint.as_ref().context(
        "This ledger has no pinned Docker endpoint (written by an earlier preview); inspect its resources manually before recovery",
    )?;
    ensure!(
        endpoint.starts_with("unix:///"),
        "Remote ledger endpoints are unsupported"
    );
    ENDPOINT
        .scope(endpoint.clone(), async {
            let info: Value =
                serde_json::from_str(&docker(&["info", "--format", "{{json .}}"]).await.context(
                    "The ledger's Docker engine is unreachable; start it, then repeat cleanup",
                )?)?;
            ensure!(
                info["ID"].as_str() == ledger.daemon_id.as_deref() && ledger.daemon_id.is_some(),
                "Docker daemon changed; refusing cleanup on a different engine"
            );
            cleanup_owned(ledger).await
        })
        .await
}
/// Names of containers or networks that carry this run's ownership label.
async fn labelled(network: bool, run_id: &str) -> Result<Vec<String>> {
    let filter = format!("label={}", owner(run_id));
    let out = if network {
        docker(&[
            "network",
            "ls",
            "--filter",
            &filter,
            "--format",
            "{{.Name}}",
        ])
        .await?
    } else {
        docker(&["ps", "-a", "--filter", &filter, "--format", "{{.Names}}"]).await?
    };
    Ok(out
        .lines()
        .map(str::to_owned)
        .filter(|n| !n.is_empty())
        .collect())
}
/// Removes only resources whose name has this run's prefix **and** whose label carries this
/// run's ID. Ledger names are checked before anything is touched; labelled resources missing
/// from the ledger (created just before a crash) are included; anything ambiguous is left in
/// place and reported. Repeating cleanup is safe. Never prunes.
async fn cleanup_owned(ledger: &Ledger) -> Result<CleanupReport> {
    ensure!(
        uuid::Uuid::parse_str(&ledger.run_id).is_ok(),
        "Invalid run identity"
    );
    let prefix = prefix(&ledger.run_id);
    let valid = |name: &str| {
        name.starts_with(&prefix) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    };
    for name in &ledger.containers {
        ensure!(
            valid(name),
            "The ledger names a container outside this run ({}); it was edited or is not a ResourceFitLens ledger",
            crate::safe(name)
        );
    }
    ensure!(
        ledger.network.is_empty() || ledger.network == format!("{prefix}network"),
        "Invalid owned network name"
    );
    let mut report = CleanupReport::default();
    let mut containers: Vec<String> = ledger.containers.clone();
    for name in labelled(false, &ledger.run_id).await? {
        if !valid(&name) {
            report.residual.push(format!(
                "container {} (carries this run's label but not its name prefix; not removed)",
                crate::safe(&name)
            ));
        } else if !containers.contains(&name) {
            containers.push(name);
        }
    }
    for name in &containers {
        match inspect(name).await {
            Ok(v) => {
                if v["Config"]["Labels"][OWNER_LABEL].as_str() != Some(ledger.run_id.as_str()) {
                    report.residual.push(format!(
                        "container {name} (ownership label does not match this run; not removed)"
                    ));
                    continue;
                }
                match docker(&["rm", "-f", name]).await {
                    Ok(_) => report.removed.push(format!("container {name}")),
                    Err(e) => report
                        .residual
                        .push(format!("container {name} ({})", diagnostic(&e))),
                }
            }
            Err(_) => {
                let names = docker(&["ps", "-a", "--format", "{{.Names}}"]).await?;
                if names.lines().any(|n| n == name) {
                    report.residual.push(format!(
                        "container {name} (exists but could not be inspected; not removed)"
                    ));
                } else if ledger.containers.contains(name) {
                    report.absent.push(format!("container {name}"));
                }
            }
        }
    }
    let mut networks: Vec<String> = Vec::new();
    if !ledger.network.is_empty() {
        networks.push(ledger.network.clone());
    }
    for name in labelled(true, &ledger.run_id).await? {
        if name != format!("{prefix}network") {
            report.residual.push(format!(
                "network {} (carries this run's label but not its name; not removed)",
                crate::safe(&name)
            ));
        } else if !networks.contains(&name) {
            networks.push(name);
        }
    }
    for network in &networks {
        match docker(&["network", "inspect", network]).await {
            Ok(v) => {
                let v: Vec<Value> = serde_json::from_str(&v)?;
                if v.first().and_then(|n| n["Labels"][OWNER_LABEL].as_str())
                    != Some(ledger.run_id.as_str())
                {
                    report.residual.push(format!(
                        "network {network} (ownership label does not match this run; not removed)"
                    ));
                    continue;
                }
                match docker(&["network", "rm", network]).await {
                    Ok(_) => report.removed.push(format!("network {network}")),
                    Err(e) => report
                        .residual
                        .push(format!("network {network} ({})", diagnostic(&e))),
                }
            }
            Err(_) => {
                let names = docker(&["network", "ls", "--format", "{{.Name}}"]).await?;
                if names.lines().any(|n| n == network) {
                    report.residual.push(format!(
                        "network {network} (exists but could not be inspected; not removed)"
                    ));
                } else {
                    report.absent.push(format!("network {network}"));
                }
            }
        }
    }
    // Final inventory: anything this run labelled that still exists is residual.
    for (kind, names) in [
        ("container", labelled(false, &ledger.run_id).await?),
        ("network", labelled(true, &ledger.run_id).await?),
    ] {
        for name in names {
            if !report
                .residual
                .iter()
                .any(|r| r.starts_with(&format!("{kind} {name} ")))
            {
                report.residual.push(format!(
                    "{kind} {} (still present after removal)",
                    crate::safe(&name)
                ));
            }
        }
    }
    Ok(report)
}
/// Replaces `path` atomically and durably: a uniquely named temporary file is written and
/// synced, renamed over the target, and the directory entry is synced. A crash leaves either
/// the old or the new content, never a partial file or a stale temporary that blocks the next
/// write.
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let dir = path
        .parent()
        .filter(|d| !d.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let temp = dir.join(format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("resourcefitlens"),
        uuid::Uuid::new_v4()
    ));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .with_context(|| format!("Could not write {}", temp.display()))?;
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    if let Err(e) = written.and_then(|_| std::fs::rename(&temp, path)) {
        let _ = std::fs::remove_file(&temp);
        return Err(e).with_context(|| format!("Could not save {}", path.display()));
    }
    sync_parent(path)
}
fn sync_parent(path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        let dir = path
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        std::fs::File::open(dir)
            .and_then(|d| d.sync_all())
            .with_context(|| format!("Could not sync the directory for {}", path.display()))?;
    }
    Ok(())
}
fn script(p: &Plan, path: &str, seconds: u64, ready: bool) -> String {
    if !ready && let Some(user) = &p.script {
        return crate::workload::compose(user, p.requests_per_second, seconds);
    }
    let url = serde_json::to_string(&format!("http://target:{}{}", p.port, path)).unwrap();
    let options = if ready {
        json!({"vus":1,"iterations":1})
    } else {
        json!({"scenarios":{"measured":{"executor":"constant-arrival-rate","rate":p.requests_per_second,"timeUnit":"1s","duration":format!("{seconds}s"),"preAllocatedVUs":20,"maxVUs":50}},"thresholds":crate::workload::measured_thresholds(),"summaryTrendStats":["p(95)","avg","min","max"]})
    };
    format!(
        "import http from 'k6/http'; import {{check}} from 'k6'; export const options={options}; export default function(){{const r=http.get({url},{{timeout:'3s'}});check(r,{{'successful':r=>r.status>=200&&r.status<400}});}} export function handleSummary(data){{return {{stdout:JSON.stringify(data)}};}}"
    )
}
async fn load(
    p: &Plan,
    ledger: &Ledger,
    name: &str,
    seconds: u64,
    path: &str,
    ready: bool,
) -> Result<Value> {
    let args = [
        "run",
        "--pull=never",
        "--platform",
        ledger
            .platform
            .as_deref()
            .context("Missing native platform")?,
        "--name",
        name,
        "--label",
        &owner(&ledger.run_id),
        "--network",
        &ledger.network,
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "-e",
        &format!("TARGET=http://target:{}", p.port),
        "-i",
        ledger
            .generator_id
            .as_deref()
            .context("Missing pinned generator image")?,
        "run",
        "--quiet",
        "--log-output=stderr",
        "-",
    ]
    .map(str::to_owned);
    let (_, data) = command(&args, Some(script(p, path, seconds, ready)), seconds + 30).await?;
    let value: Value = serde_json::from_str(data.trim()).context("Invalid k6 custom summary")?;
    ensure!(value["metrics"].is_object(), "Missing k6 metrics");
    // Measured runs are read from scenario-tagged submetrics only; readiness from its check.
    let required: &[(&str, &str)] = if ready {
        &[("checks", "rate")]
    } else {
        &[
            ("http_reqs{scenario:measured}", "count"),
            ("iterations{scenario:measured}", "count"),
            ("http_req_duration{scenario:measured}", "p(95)"),
            ("http_req_failed{scenario:measured}", "rate"),
        ]
    };
    for &(metric, field) in required {
        let number = value["metrics"][metric]["values"][field]
            .as_f64()
            .with_context(|| {
                format!("Missing required k6 metric {metric}.{field}; no valid measurement")
            })?;
        ensure!(
            number.is_finite() && number >= 0. && (field != "rate" || number <= 1.),
            "Invalid k6 metric {metric}.{field}"
        );
    }
    Ok(value)
}
/// Writes a new file and refuses to follow or replace anything already at `path`,
/// including a symlink planted there.
fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .with_context(|| {
            format!(
                "Could not create {}; choose a new writable path",
                path.display()
            )
        })?;
    file.write_all(bytes)?;
    file.sync_all()?;
    sync_parent(path)
}
fn ledger_write(path: &Path, ledger: &Ledger) -> Result<()> {
    atomic_write(path, &serde_json::to_vec_pretty(ledger)?)
}
/// Saves the experiment so far as an inconclusive partial result. After a crash this file is
/// the evidence; `cleanup` points to it.
fn checkpoint(path: &Path, experiment: &Experiment) -> Result<()> {
    let mut partial = experiment.clone();
    partial.completion = Completion::Failed;
    atomic_write(path, &serde_json::to_vec_pretty(&partial)?)
}
/// Where the partial-experiment checkpoint for `output` lives.
pub fn checkpoint_path(output: &Path) -> std::path::PathBuf {
    output.with_extension("partial.json")
}
async fn one(
    p: &Plan,
    b: &Budget,
    variant: Variant,
    image: &str,
    repetition: usize,
    // The ledger and where it is saved; every owned name is recorded before it is created.
    (ledger, ledger_path): (&mut Ledger, &Path),
    progress: Progress<'_>,
) -> Result<Trial> {
    let suffix = format!("{}-{repetition}-{}", b.id, variant);
    ensure!(
        suffix
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.'),
        "Runner budget IDs must contain only letters, numbers, dots or hyphens"
    );
    let name = format!("{}{}", prefix(&ledger.run_id), suffix.replace('.', "-"));
    ledger.containers.push(name.clone());
    ledger_write(ledger_path, ledger)?;
    let memory = (b.memory_mi_b * 1024 * 1024).to_string();
    let cpus = b.cpu.to_string();
    docker(&[
        "create",
        "--pull=never",
        "--platform",
        ledger
            .platform
            .as_deref()
            .context("Missing native platform")?,
        "--name",
        &name,
        "--label",
        &owner(&ledger.run_id),
        "--network",
        &ledger.network,
        "--network-alias",
        "target",
        "--memory",
        &memory,
        "--memory-swap",
        &memory,
        "--cpus",
        &cpus,
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        image,
    ])
    .await?;
    docker(&["start", &name]).await?;
    let initial = inspect(&name).await?;
    let limits_verified = initial["HostConfig"]["Memory"].as_u64()
        == Some(b.memory_mi_b * 1024 * 1024)
        && initial["HostConfig"]["NanoCpus"]
            .as_u64()
            .is_some_and(|n| n == (b.cpu * 1_000_000_000.).round() as u64);
    let limits_verified = limits_verified
        && initial["HostConfig"]["MemorySwap"].as_u64() == Some(b.memory_mi_b * 1024 * 1024)
        && initial["Image"].as_str() == Some(image);
    ensure!(
        limits_verified,
        "Docker did not preserve the requested resource limits"
    );
    progress(Event::Stage(Stage::Readiness));
    let mut ready = false;
    for n in 0..5 {
        let gen_name = format!("{name}-ready-{n}");
        ledger.containers.push(gen_name.clone());
        ledger_write(ledger_path, ledger)?;
        let v = load(p, ledger, &gen_name, 1, &p.health_path, true).await;
        let _ = docker(&["rm", "-f", &gen_name]).await;
        if v.is_ok_and(|v| v["metrics"]["checks"]["values"]["rate"].as_f64() == Some(1.)) {
            ready = true;
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    ensure!(
        ready,
        "Target readiness failed; no measured trial was performed"
    );
    if p.warmup_seconds > 0 {
        progress(Event::Stage(Stage::Warmup));
        let gen_name = format!("{name}-warmup");
        ledger.containers.push(gen_name.clone());
        ledger_write(ledger_path, ledger)?;
        load(
            p,
            ledger,
            &gen_name,
            p.warmup_seconds,
            p.request_path.as_deref().unwrap_or("/"),
            false,
        )
        .await?;
        docker(&["rm", "-f", &gen_name]).await?;
    }
    let gen_name = format!("{name}-measured");
    ledger.containers.push(gen_name.clone());
    ledger_write(ledger_path, ledger)?;
    progress(Event::Stage(Stage::Measuring));
    // Sample only the measured phase: readiness and warmup traffic are already over.
    let endpoint = ENDPOINT.try_with(Clone::clone).ok();
    let target_sampler = crate::stats::Sampler::start(endpoint.clone(), name.clone(), false);
    let generator_sampler = crate::stats::Sampler::start(endpoint, gen_name.clone(), true);
    let summary = load(
        p,
        ledger,
        &gen_name,
        p.duration_seconds,
        p.request_path.as_deref().unwrap_or("/"),
        false,
    )
    .await;
    progress(Event::Stage(Stage::Collecting));
    let (target_samples, generator_samples) =
        tokio::join!(target_sampler.finish(), generator_sampler.finish());
    let summary = match summary {
        Ok(summary) => summary,
        Err(e) => {
            // Keep what the target and generator did before the failure; the trial stays
            // invalid because measurement did not complete.
            let target_resources = target_samples
                .ok()
                .map(|c| crate::stats::summarize(&c.samples, Some(b.cpu)));
            let generator_resources = generator_samples
                .ok()
                .map(|c| crate::stats::summarize(&c.samples, None));
            let state = inspect(&name).await.unwrap_or(Value::Null);
            let _ = docker(&["rm", "-f", &gen_name, &name]).await;
            return Ok(Trial {
                variant,
                budget_id: b.id.clone(),
                repetition,
                requests: None,
                p95_ms: None,
                error_rate: None,
                peak_memory_mi_b: target_resources.as_ref().and_then(|r| r.peak_working_set_mi_b),
                oom_killed: state["State"]["OOMKilled"].as_bool(),
                exit_code: state["State"]["ExitCode"].as_i64().map(|x| x as i32),
                limits_verified,
                generator_healthy: None,
                error: Some(diagnostic(&e)),
                evidence: "Measured phase failed; target state and resource samples up to the failure are preserved.".into(),
                target_resources,
                generator_resources,
            });
        }
    };
    let state = inspect(&name).await?;
    let oom_killed = state["State"]["OOMKilled"].as_bool();
    let exit_code = state["State"]["ExitCode"].as_i64().map(|x| x as i32);
    let (target_resources, generator_resources, sampling_error) = finalize_sampling(
        target_samples,
        generator_samples,
        b.cpu,
        limits_verified,
        oom_killed,
        exit_code,
    );
    let metrics = &summary["metrics"];
    let requests = metrics["http_reqs{scenario:measured}"]["values"]["count"]
        .as_f64()
        .map(|n| n as u64);
    let iterations = metrics["iterations{scenario:measured}"]["values"]["count"]
        .as_f64()
        .map(|n| n as u64);
    let dropped = metrics["dropped_iterations"]["values"]["count"]
        .as_f64()
        .unwrap_or(0.);
    let generator_healthy = if sampling_error.is_some() {
        None
    } else {
        generator_validity(
            dropped,
            iterations,
            p.requests_per_second as f64 * p.duration_seconds as f64,
            generator_resources.as_ref(),
        )
    };
    let peak_memory_mi_b = target_resources
        .as_ref()
        .and_then(|r| r.peak_working_set_mi_b);
    let result=Trial{variant,budget_id:b.id.clone(),repetition,requests,p95_ms:metrics["http_req_duration{scenario:measured}"]["values"]["p(95)"].as_f64(),error_rate:metrics["http_req_failed{scenario:measured}"]["values"]["rate"].as_f64(),peak_memory_mi_b,oom_killed,exit_code,limits_verified,generator_healthy,error:sampling_error,evidence:"Experimental Docker CLI adapter; inspected HostConfig limits + State; k6 1.0.0 summary of scenario=measured submetrics only (setup/teardown and warmup excluded); Docker Engine stats stream for target and generator during the measured phase (about 1 sample/s; peak memory is the largest sampled working set). Host interference beyond these containers is unavailable.".into(),target_resources,generator_resources};
    docker(&["rm", "-f", &gen_name, &name]).await?;
    Ok(result)
}
/// Summarizes measured-phase resource collections and enforces required observations.
/// If a limit-verified target died during measurement (OOMKilled or nonzero exit) before the
/// ~1 s Docker stats stream could emit a sample, target samples remain honestly unavailable
/// (`samples == 0`, `peak_working_set_mi_b == None`) without converting the observed terminal
/// target failure into a collection error. Stream errors and surviving targets without samples
/// always remain sampling errors so missing evidence can never pass.
fn finalize_sampling(
    target_samples: anyhow::Result<crate::stats::Collection>,
    generator_samples: anyhow::Result<crate::stats::Collection>,
    cpu_quota: f64,
    limits_verified: bool,
    oom_killed: Option<bool>,
    exit_code: Option<i32>,
) -> (
    Option<crate::model::ResourceSamples>,
    Option<crate::model::ResourceSamples>,
    Option<String>,
) {
    let target_failed =
        limits_verified && (oom_killed == Some(true) || exit_code.is_some_and(|x| x != 0));
    let mut sampling_errors = Vec::new();
    let mut resources = |result: anyhow::Result<crate::stats::Collection>,
                         label: &str,
                         quota: Option<f64>,
                         allow_empty: bool| match result {
        Ok(collection) => {
            if let Some(error) = collection.error {
                sampling_errors.push(format!("{label} sampling: {error}"));
            }
            let resources = crate::stats::summarize(&collection.samples, quota);
            let missing = resources.samples == 0
                || (label == "Target" && resources.peak_working_set_mi_b.is_none());
            if missing && !allow_empty {
                sampling_errors.push(format!(
                    "{label} sampling: required measured resource observations are unavailable"
                ));
            }
            Some(resources)
        }
        Err(error) => {
            sampling_errors.push(format!("{label} sampling: {error}"));
            None
        }
    };
    let target_resources = resources(target_samples, "Target", Some(cpu_quota), target_failed);
    let generator_resources = resources(generator_samples, "Generator", None, false);
    let sampling_error = (!sampling_errors.is_empty())
        .then(|| diagnostic(&anyhow::anyhow!(sampling_errors.join("; "))));
    (target_resources, generator_resources, sampling_error)
}
/// Generator saturation share above which load generation itself may have limited the result.
pub const GENERATOR_CPU_MAX: f64 = 0.8;
/// Known-bad generator evidence is unhealthy; missing utilization evidence is unknown, never a
/// healthy pass.
pub fn generator_validity(
    dropped: f64,
    requests: Option<u64>,
    scheduled: f64,
    generator: Option<&crate::model::ResourceSamples>,
) -> Option<bool> {
    if dropped > 0. || requests.is_none_or(|n| (n as f64) < scheduled * 0.8) {
        return Some(false);
    }
    let utilization = generator.filter(|g| g.samples >= 2)?.cpu_utilization?;
    Some(utilization < GENERATOR_CPU_MAX)
}
/// Runner failure text kept in evidence: redacted, terminal-safe and within the contract bound.
pub(crate) fn diagnostic(e: &anyhow::Error) -> String {
    let text = crate::safe(&crate::privacy::Redactor::from_env().redact(&format!("{e:#}")));
    let mut used = 0;
    text.chars()
        .take_while(|c| {
            used += c.len_utf16();
            used <= crate::model::ERROR_MAX
        })
        .collect()
}
/// Runs a validated plan on the currently selected Docker context. `cancelled` resolves with a
/// short reason (a signal name or an API request) to stop scheduling; the in-flight trial is
/// recorded and owned resources removed.
pub async fn run(
    p: Plan,
    output: &Path,
    cancelled: impl Future<Output = &'static str>,
    progress: Progress<'_>,
) -> Result<Experiment> {
    progress(Event::Stage(Stage::Preparing));
    let selected = preflight::selected().await?;
    run_on(p, output, selected, cancelled, progress).await
}
/// Like `run`, on a Docker context and endpoint chosen earlier by `preflight::selected`.
pub async fn run_on(
    p: Plan,
    output: &Path,
    (context, endpoint): (String, String),
    cancelled: impl Future<Output = &'static str>,
    progress: Progress<'_>,
) -> Result<Experiment> {
    validate(&p)?;
    ensure!(!output.exists(), "Output already exists; choose a new path");
    let ledger_path = output.with_extension("owned.json");
    ensure!(
        !ledger_path.exists(),
        "Ownership ledger already exists; inspect/clean it first"
    );
    progress(Event::Stage(Stage::Preparing));
    ENDPOINT
        .scope(endpoint.clone(), async move {
            let checked = preflight::inspect(&p, context, endpoint).await?;
            progress(Event::Pinned(Box::new(checked.clone())));
            run_checked(p, output, checked, cancelled, progress).await
        })
        .await
}
async fn run_checked(
    p: Plan,
    output: &Path,
    checked: preflight::Preflight,
    cancelled: impl Future<Output = &'static str>,
    progress: Progress<'_>,
) -> Result<Experiment> {
    let ledger_path = output.with_extension("owned.json");
    let metadata_path = output.with_extension("preflight.json");
    ensure!(
        !metadata_path.exists(),
        "Preflight metadata output already exists"
    );
    let baseline = checked.baseline.id.clone();
    let candidate = checked.candidate.id.clone();
    let host = format!(
        "{} / {} / Engine {} API {} / {} CPUs / {} bytes / cgroup {} {} / context {}",
        checked.operating_system,
        checked.architecture,
        checked.engine_version,
        checked.api_version,
        checked.cpus,
        checked.memory_bytes,
        checked.cgroup_version,
        checked.cgroup_driver,
        checked.context
    );
    let checkpoint_path = checkpoint_path(output);
    ensure!(
        !checkpoint_path.exists(),
        "A partial experiment already exists at {}; review or move it first",
        checkpoint_path.display()
    );
    let id = uuid::Uuid::new_v4().to_string();
    let mut ledger = Ledger {
        run_id: id.clone(),
        containers: vec![],
        network: format!("{}network", prefix(&id)),
        endpoint: Some(checked.endpoint.clone()),
        daemon_id: Some(checked.daemon_id.clone()),
        generator_id: Some(checked.generator.id.clone()),
        platform: Some(format!("linux/{}", checked.architecture)),
        checkpoint: checkpoint_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned()),
    };
    ledger_write(&ledger_path, &ledger)?;
    let mut experiment = Experiment {
        schema_version: ExperimentVersion,
        name: p.name.clone(),
        source: "experimental Docker/k6 capture; target and generator sampled via Engine stats; other host load unavailable".into(),
        workload: match &p.script {
            Some(s) => format!(
                "k6 script {} (sha256 {}…, {} bytes) · {} iterations/s · {}s measured · {}s separate warmup",
                s.name, &s.sha256[..12], s.bytes, p.requests_per_second, p.duration_seconds, p.warmup_seconds
            ),
            None => format!(
                "GET {} · {} requests/s · {}s measured · {}s separate warmup",
                p.request_path.as_deref().unwrap_or(""), p.requests_per_second, p.duration_seconds, p.warmup_seconds
            ),
        },
        workload_identity: Some(workload_identity(&p, &checked.generator.id)),
        host: crate::safe(&crate::privacy::Redactor::from_env().redact(host.trim()))
            .chars()
            .take(512)
            .collect(),
        baseline,
        candidate,
        policy: p.policy.clone(),
        planned_repetitions: p.repetitions,
        // Rewritten from the run's actual ending before the evidence is saved.
        completion: Completion::Failed,
        budgets: p.budgets.clone(),
        trials: vec![],
    };
    checkpoint(&checkpoint_path, &experiment)?;
    // The trial being run, so a cancellation can record its target's final state.
    let in_flight: std::sync::Mutex<Option<(String, Variant, usize, String)>> =
        std::sync::Mutex::new(None);
    let work = async {
        let probe = format!("{}version", prefix(&id));
        ledger.containers.push(probe.clone());
        ledger_write(&ledger_path, &ledger)?;
        let version = docker(&[
            "run",
            "--rm",
            "--pull=never",
            "--platform",
            ledger.platform.as_deref().unwrap(),
            "--name",
            &probe,
            "--label",
            &owner(&id),
            "--network=none",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            &checked.generator.id,
            "version",
        ])
        .await?;
        ensure!(
            version.split_whitespace().nth(1) == Some(&format!("v{}", preflight::K6_VERSION)),
            "Unsupported actual k6 version; expected {}",
            preflight::K6_VERSION
        );
        let mut metadata = serde_json::to_value(&checked)?;
        metadata["runId"] = json!(id);
        crate::privacy::Redactor::from_env().redact_value(&mut metadata);
        write_new(&metadata_path, &serde_json::to_vec_pretty(&metadata)?)?;
        preflight::verify_daemon(&checked).await?;
        docker(&["network", "create", "--label", &owner(&id), &ledger.network]).await?;
        for b in &p.budgets {
            for repetition in 1..=p.repetitions {
                let order = if repetition % 2 == 1 {
                    [Variant::Baseline, Variant::Candidate]
                } else {
                    [Variant::Candidate, Variant::Baseline]
                };
                for variant in order {
                    preflight::verify_daemon(&checked).await?;
                    progress(Event::Trial {
                        budget: b.clone(),
                        variant,
                        repetition,
                    });
                    progress(Event::Stage(Stage::Preparing));
                    let image = if variant == Variant::Baseline {
                        experiment.baseline.clone()
                    } else {
                        experiment.candidate.clone()
                    };
                    let target = format!(
                        "{}{}",
                        prefix(&id),
                        format!("{}-{repetition}-{variant}", b.id).replace('.', "-")
                    );
                    *in_flight.lock().unwrap_or_else(|e| e.into_inner()) =
                        Some((b.id.clone(), variant, repetition, target));
                    let trial = one(
                        &p,
                        b,
                        variant,
                        &image,
                        repetition,
                        (&mut ledger, &ledger_path),
                        progress,
                    )
                    .await;
                    *in_flight.lock().unwrap_or_else(|e| e.into_inner()) = None;
                    match trial {
                        // A measured-phase failure keeps its termination state and samples.
                        Ok(t) if t.error.is_some() => {
                            experiment.trials.push(t);
                            checkpoint(&checkpoint_path, &experiment)?;
                            progress(Event::Evidence(Box::new(experiment.clone())));
                            bail!("Trial failed; partial evidence preserved");
                        }
                        Ok(t) => {
                            experiment.trials.push(t);
                            checkpoint(&checkpoint_path, &experiment)?;
                            progress(Event::Evidence(Box::new(experiment.clone())));
                        }
                        Err(e) => {
                            experiment.trials.push(Trial {
                                variant,
                                budget_id: b.id.clone(),
                                repetition,
                                requests: None,
                                p95_ms: None,
                                error_rate: None,
                                peak_memory_mi_b: None,
                                oom_killed: None,
                                exit_code: None,
                                limits_verified: false,
                                generator_healthy: None,
                                error: Some(diagnostic(&e)),
                                evidence: "Runner setup/collection failure".into(),
                                target_resources: None,
                                generator_resources: None,
                            });
                            checkpoint(&checkpoint_path, &experiment)?;
                            progress(Event::Evidence(Box::new(experiment.clone())));
                            bail!("Trial failed; partial evidence preserved");
                        }
                    }
                }
            }
        }
        Ok::<_, anyhow::Error>(())
    };
    // Cancellation order: stop scheduling (the work future is dropped, which ends its Docker
    // CLI calls), record the in-flight target's final state, then remove owned resources.
    let (result, completion) = tokio::select! {
        r = work => {
            let completion = if r.is_ok() { Completion::Complete } else { Completion::Failed };
            (r, completion)
        }
        signal = cancelled => (
            Err(anyhow::anyhow!("Cancelled by {signal}; partial evidence preserved")),
            Completion::Cancelled,
        ),
    };
    experiment.completion = completion;
    let interrupted_trial = in_flight.lock().unwrap_or_else(|e| e.into_inner()).take();
    let mut checkpoint_error = None;
    if completion == Completion::Cancelled
        && let Some((budget_id, variant, repetition, target)) = interrupted_trial
    {
        let state = tokio::time::timeout(Duration::from_secs(35), inspect(&target))
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or(Value::Null);
        experiment.trials.push(Trial {
            variant,
            budget_id,
            repetition,
            requests: None,
            p95_ms: None,
            error_rate: None,
            peak_memory_mi_b: None,
            oom_killed: state["State"]["OOMKilled"].as_bool(),
            exit_code: state["State"]["ExitCode"].as_i64().map(|x| x as i32),
            limits_verified: false,
            generator_healthy: None,
            error: Some("Cancelled during this trial; no measurement completed.".into()),
            evidence: if state.is_null() {
                "Cancelled before the target existed or could be inspected.".into()
            } else {
                "Cancelled; the target's final state was inspected before cleanup.".into()
            },
            target_resources: None,
            generator_resources: None,
        });
        // A failed evidence write must never bypass owned-resource cleanup or the final save.
        checkpoint_error = checkpoint(&checkpoint_path, &experiment).err();
        progress(Event::Evidence(Box::new(experiment.clone())));
    }
    progress(Event::Stage(Stage::Cleanup));
    let cleaned = cleanup(&ledger).await;
    progress(match &cleaned {
        Ok(report) => Event::Cleaned {
            residual: report.residual.clone(),
            error: None,
        },
        Err(e) => Event::Cleaned {
            residual: vec![],
            error: Some(diagnostic(e)),
        },
    });
    progress(Event::Evidence(Box::new(experiment.clone())));
    let recover = format!(
        "resourcefitlens cleanup --ledger {}",
        crate::safe(&ledger_path.display().to_string())
    );
    // The checkpoint and ledger are removed only once what they protect is safe elsewhere.
    write_new(output, &serde_json::to_vec_pretty(&experiment)?).with_context(|| {
        format!(
            "The experiment could not be saved; its evidence remains in {} and the ownership ledger in {}",
            checkpoint_path.display(),
            ledger_path.display()
        )
    })?;
    if let Some(error) = checkpoint_error {
        let cleanup_status = match &cleaned {
            Ok(report) if report.complete() => "Owned resources were cleaned up.".to_owned(),
            Ok(report) => format!("Owned resources remain: {}", report.residual.join("; ")),
            Err(error) => format!("Cleanup could not finish: {}", diagnostic(error)),
        };
        bail!(
            "The cancellation checkpoint could not be saved ({}). The final evidence was saved to {}. {cleanup_status} The ledger was kept. Recover with: {recover}",
            diagnostic(&error),
            output.display()
        );
    }
    std::fs::remove_file(&checkpoint_path)?;
    match cleaned {
        Ok(report) if report.complete() => std::fs::remove_file(&ledger_path)?,
        Ok(report) => bail!(
            "Owned resources remain:\n  {}\nThe evidence was saved. Recover with: {recover}",
            report.residual.join("\n  ")
        ),
        Err(e) => bail!(
            "Cleanup could not finish ({}). The evidence was saved and the ledger kept. Recover with: {recover}",
            diagnostic(&e)
        ),
    }
    result?;
    Ok(experiment)
}
/// Resolves on Ctrl+C, or SIGTERM on Unix, and names the signal.
pub async fn interrupted() -> &'static str {
    #[cfg(unix)]
    if let Ok(mut term) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
    {
        return tokio::select! {
            _ = tokio::signal::ctrl_c() => "Ctrl+C",
            _ = term.recv() => "SIGTERM",
        };
    }
    let _ = tokio::signal::ctrl_c().await;
    "Ctrl+C"
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn generator_validity_needs_complete_work_and_unsaturated_cpu_evidence() {
        let samples = |n, u| crate::model::ResourceSamples {
            source: "s".into(),
            phase: "measured".into(),
            samples: n,
            first_read: None,
            last_read: None,
            peak_working_set_mi_b: None,
            cpu_seconds: None,
            cpu_utilization: u,
            periods: None,
            throttled_periods: None,
            throttled_seconds: None,
        };
        let healthy = samples(10, Some(0.2));
        assert_eq!(
            generator_validity(0., Some(100), 100., Some(&healthy)),
            Some(true)
        );
        assert_eq!(
            generator_validity(1., Some(100), 100., Some(&healthy)),
            Some(false)
        );
        assert_eq!(
            generator_validity(0., Some(79), 100., Some(&healthy)),
            Some(false)
        );
        assert_eq!(
            generator_validity(0., Some(100), 100., Some(&samples(10, Some(0.85)))),
            Some(false)
        );
        assert_eq!(
            generator_validity(0., Some(100), 100., None),
            None,
            "missing stats are unknown"
        );
        assert_eq!(
            generator_validity(0., Some(100), 100., Some(&samples(1, Some(0.1)))),
            None
        );
        assert_eq!(
            generator_validity(0., Some(100), 100., Some(&samples(10, None))),
            None
        );
    }
    #[test]
    fn plan_rejects_unbounded_runs() {
        let mut p: Plan =
            serde_json::from_str(include_str!("../../../fixtures/resourcefitlens.plan.json"))
                .unwrap();
        p.duration_seconds = 999;
        assert!(validate(&p).is_err());
    }
    #[test]
    fn script_escapes_path() {
        let mut p: Plan =
            serde_json::from_str(include_str!("../../../fixtures/resourcefitlens.plan.json"))
                .unwrap();
        p.request_path = Some("/quote\"path".into());
        assert!(script(&p, p.request_path.as_deref().unwrap(), 3, false).contains("quote\\\"path"));
    }
    #[test]
    fn finalize_sampling_preserves_early_target_exit_without_hiding_missing_evidence() {
        let gen_sample = crate::stats::Sample {
            read: "2026-11-22T00:00:01Z".into(),
            working_set_bytes: Some(32 * 1024 * 1024),
            cpu_total_ns: Some(1_000_000),
            system_cpu_ns: Some(10_000_000),
            online_cpus: Some(2),
            periods: None,
            throttled_periods: None,
            throttled_ns: None,
        };
        let ok_gen = || {
            Ok(crate::stats::Collection {
                samples: vec![gen_sample.clone()],
                error: None,
            })
        };
        let empty_target = || {
            Ok(crate::stats::Collection {
                samples: vec![],
                error: None,
            })
        };
        // Limit-verified target dies with exit 137 (not OOM) before first stats tick:
        // samples stay honestly 0/None, but no collection error masks TargetFailed.
        let (target, _, err) =
            finalize_sampling(empty_target(), ok_gen(), 1.0, true, Some(false), Some(137));
        assert_eq!(err, None);
        assert_eq!(target.as_ref().map(|r| r.samples), Some(0));
        assert_eq!(target.as_ref().and_then(|r| r.peak_working_set_mi_b), None);

        // Limit-verified OOM kill before first stats tick: no collection error masks Oom.
        let (_, _, err) =
            finalize_sampling(empty_target(), ok_gen(), 1.0, true, Some(true), Some(137));
        assert_eq!(err, None);

        // Surviving target with 0 samples MUST remain an error (missing evidence never passes).
        let (_, _, err) =
            finalize_sampling(empty_target(), ok_gen(), 1.0, true, Some(false), Some(0));
        assert!(err.as_deref().is_some_and(|e| {
            e.contains("Target sampling: required measured resource observations are unavailable")
        }));

        // Unverified limits with 0 samples MUST remain an error even on nonzero exit.
        let (_, _, err) =
            finalize_sampling(empty_target(), ok_gen(), 1.0, false, Some(false), Some(137));
        assert!(err.is_some());

        // An actual stats stream error MUST remain an error even on nonzero exit.
        let stream_err = Ok(crate::stats::Collection {
            samples: vec![],
            error: Some("stream reset".into()),
        });
        let (_, _, err) =
            finalize_sampling(stream_err, ok_gen(), 1.0, true, Some(false), Some(137));
        assert!(err.as_deref().is_some_and(|e| e.contains("stream reset")));
    }
}
