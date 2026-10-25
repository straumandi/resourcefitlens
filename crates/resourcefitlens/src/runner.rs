//! Experimental Docker CLI adapter. Requires explicit trust and locally available images.
use crate::model::{
    Budget, Completion, Experiment, ExperimentVersion, Policy, Trial, Variant, validate_budgets,
    validate_policy,
};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Plan {
    pub schema_version: u32,
    pub name: String,
    pub baseline: String,
    pub candidate: String,
    pub port: u16,
    pub health_path: String,
    pub request_path: String,
    pub budgets: Vec<Budget>,
    pub policy: Policy,
    pub repetitions: usize,
    pub warmup_seconds: u64,
    pub duration_seconds: u64,
    pub requests_per_second: u32,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
// Ownership names/labels remain stable across the product rename for crash recovery.
pub struct Ledger {
    pub run_id: String,
    pub containers: Vec<String>,
    pub network: String,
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
    for path in [&p.health_path, &p.request_path] {
        ensure!(
            path.starts_with('/')
                && !path.starts_with("//")
                && !path.contains(['\n', '\r', '#'])
                && path.len() < 1024,
            "Expected a relative HTTP path"
        );
    }
    Ok(())
}
async fn command(args: &[String], stdin: Option<String>, seconds: u64) -> Result<(i32, String)> {
    let mut child = Command::new("docker")
        .args(args)
        .stdin(if stdin.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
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
async fn docker(args: &[&str]) -> Result<String> {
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
pub async fn cleanup(ledger: &Ledger) -> Result<()> {
    ensure!(
        uuid::Uuid::parse_str(&ledger.run_id).is_ok(),
        "Invalid run identity"
    );
    let prefix = format!("headroom-{}-", ledger.run_id);
    let mut errors = Vec::new();
    for name in &ledger.containers {
        ensure!(
            name.starts_with(&prefix)
                && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "Invalid owned resource name"
        );
        match inspect(name).await {
            Ok(v) => {
                ensure!(
                    v["Config"]["Labels"]["dev.headroom.run"].as_str()
                        == Some(ledger.run_id.as_str()),
                    "Container ownership label mismatch"
                );
                if let Err(e) = docker(&["rm", "-f", name]).await {
                    errors.push(e.to_string());
                }
            }
            Err(_) => {
                let names = docker(&["ps", "-a", "--format", "{{.Names}}"]).await?;
                ensure!(
                    !names.lines().any(|n| n == name),
                    "Unable to inspect an existing container; cleanup stopped"
                );
            }
        }
    }
    if !ledger.network.is_empty() {
        ensure!(
            ledger.network == format!("{prefix}network"),
            "Invalid owned network name"
        );
        let v = docker(&["network", "inspect", &ledger.network]).await;
        if let Ok(v) = v {
            let v: Vec<Value> = serde_json::from_str(&v)?;
            ensure!(
                v[0]["Labels"]["dev.headroom.run"].as_str() == Some(ledger.run_id.as_str()),
                "Network ownership mismatch"
            );
            if let Err(e) = docker(&["network", "rm", &ledger.network]).await {
                errors.push(e.to_string());
            }
        } else {
            let names = docker(&["network", "ls", "--format", "{{.Name}}"]).await?;
            ensure!(
                !names.lines().any(|n| n == ledger.network),
                "Unable to inspect an existing network"
            );
        }
    }
    ensure!(
        errors.is_empty(),
        "Cleanup incomplete: {}",
        errors.join("; ")
    );
    Ok(())
}
fn script(p: &Plan, path: &str, seconds: u64, ready: bool) -> String {
    let url = serde_json::to_string(&format!("http://target:{}{}", p.port, path)).unwrap();
    let options = if ready {
        json!({"vus":1,"iterations":1})
    } else {
        json!({"scenarios":{"measured":{"executor":"constant-arrival-rate","rate":p.requests_per_second,"timeUnit":"1s","duration":format!("{seconds}s"),"preAllocatedVUs":20,"maxVUs":50}},"summaryTrendStats":["p(95)","avg","min","max"]})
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
        "--name",
        name,
        "--label",
        &format!("dev.headroom.run={}", ledger.run_id),
        "--network",
        &ledger.network,
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "-i",
        "grafana/k6:1.0.0",
        "run",
        "--quiet",
        "--log-output=stderr",
        "-",
    ]
    .map(str::to_owned);
    let (_, data) = command(&args, Some(script(p, path, seconds, ready)), seconds + 30).await?;
    let value: Value = serde_json::from_str(data.trim()).context("Invalid k6 custom summary")?;
    ensure!(value["metrics"].is_object(), "Missing k6 metrics");
    Ok(value)
}
/// Writes a new file and refuses to follow or replace anything already at `path`,
/// including a symlink planted there.
fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .with_context(|| format!("Refusing to write {}: it already exists", path.display()))?
        .write_all(bytes)?;
    Ok(())
}
fn ledger_write(path: &Path, ledger: &Ledger) -> Result<()> {
    let temp = path.with_extension("tmp");
    write_new(&temp, &serde_json::to_vec_pretty(ledger)?)?;
    std::fs::rename(temp, path)?;
    Ok(())
}
async fn one(
    p: &Plan,
    b: &Budget,
    variant: Variant,
    image: &str,
    repetition: usize,
    ledger: &mut Ledger,
    ledger_path: &Path,
) -> Result<Trial> {
    let suffix = format!("{}-{repetition}-{}", b.id, variant);
    ensure!(
        suffix
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.'),
        "Runner budget IDs must contain only letters, numbers, dots or hyphens"
    );
    let name = format!("headroom-{}-{}", ledger.run_id, suffix.replace('.', "-"));
    ledger.containers.push(name.clone());
    ledger_write(ledger_path, ledger)?;
    let memory = (b.memory_mi_b * 1024 * 1024).to_string();
    let cpus = b.cpu.to_string();
    docker(&[
        "create",
        "--pull=never",
        "--name",
        &name,
        "--label",
        &format!("dev.headroom.run={}", ledger.run_id),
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
    ensure!(
        limits_verified,
        "Docker did not preserve the requested resource limits"
    );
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
        let gen_name = format!("{name}-warmup");
        ledger.containers.push(gen_name.clone());
        ledger_write(ledger_path, ledger)?;
        load(
            p,
            ledger,
            &gen_name,
            p.warmup_seconds,
            &p.request_path,
            false,
        )
        .await?;
        docker(&["rm", "-f", &gen_name]).await?;
    }
    let gen_name = format!("{name}-measured");
    ledger.containers.push(gen_name.clone());
    ledger_write(ledger_path, ledger)?;
    let summary = load(
        p,
        ledger,
        &gen_name,
        p.duration_seconds,
        &p.request_path,
        false,
    )
    .await?;
    let state = inspect(&name).await?;
    let metrics = &summary["metrics"];
    let requests = metrics["http_reqs"]["values"]["count"]
        .as_f64()
        .map(|n| n as u64);
    let dropped = metrics["dropped_iterations"]["values"]["count"]
        .as_f64()
        .unwrap_or(0.);
    let generator_healthy = Some(
        dropped == 0.
            && requests.is_some_and(|n| {
                n as f64 >= p.requests_per_second as f64 * p.duration_seconds as f64 * 0.8
            }),
    );
    let result=Trial{variant,budget_id:b.id.clone(),repetition,requests,p95_ms:metrics["http_req_duration"]["values"]["p(95)"].as_f64(),error_rate:metrics["http_req_failed"]["values"]["rate"].as_f64(),peak_memory_mi_b:None,oom_killed:state["State"]["OOMKilled"].as_bool(),exit_code:state["State"]["ExitCode"].as_i64().map(|x|x as i32),limits_verified,generator_healthy,error:None,evidence:"Experimental Docker CLI adapter; inspected HostConfig limits + State; k6 1.0.0 measured-only custom summary. Peak memory and host/generator utilization unavailable.".into()};
    docker(&["rm", "-f", &gen_name, &name]).await?;
    Ok(result)
}
/// Runner failure text kept in evidence: redacted, terminal-safe and within the contract bound.
fn diagnostic(e: &anyhow::Error) -> String {
    let text = crate::safe(&crate::privacy::Redactor::from_env().redact(&format!("{e:#}")));
    let mut used = 0;
    text.chars()
        .take_while(|c| {
            used += c.len_utf16();
            used <= crate::model::ERROR_MAX
        })
        .collect()
}
pub async fn run(p: Plan, output: &Path) -> Result<Experiment> {
    validate(&p)?;
    ensure!(!output.exists(), "Output already exists; choose a new path");
    let ledger_path = output.with_extension("owned.json");
    ensure!(
        !ledger_path.exists(),
        "Ownership ledger already exists; inspect/clean it first"
    );
    // Local image inspection is intentional: no silent registry pulls.
    let baseline = docker(&["image", "inspect", &p.baseline, "--format", "{{.Id}}"])
        .await?
        .trim()
        .to_owned();
    let candidate = docker(&["image", "inspect", &p.candidate, "--format", "{{.Id}}"])
        .await?
        .trim()
        .to_owned();
    docker(&["image", "inspect", "grafana/k6:1.0.0"]).await?;
    let host=docker(&["info","--format","{{.OSType}} / {{.Architecture}} / {{.OperatingSystem}} / {{.NCPU}} CPUs / {{.MemTotal}} bytes"]).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let mut ledger = Ledger {
        run_id: id.clone(),
        containers: vec![],
        network: format!("headroom-{id}-network"),
    };
    ledger_write(&ledger_path, &ledger)?;
    let mut experiment = Experiment {
        schema_version: ExperimentVersion,
        name: p.name.clone(),
        source: "experimental Docker/k6 capture (runner not validated in development environment)"
            .into(),
        workload: format!(
            "GET {} · {} requests/s · {}s measured · {}s separate warmup",
            p.request_path, p.requests_per_second, p.duration_seconds, p.warmup_seconds
        ),
        host: host.trim().into(),
        baseline,
        candidate,
        policy: p.policy.clone(),
        planned_repetitions: p.repetitions,
        // Rewritten from the run's actual ending before the evidence is saved.
        completion: Completion::Failed,
        budgets: p.budgets.clone(),
        trials: vec![],
    };
    let work = async {
        docker(&[
            "network",
            "create",
            "--label",
            &format!("dev.headroom.run={id}"),
            &ledger.network,
        ])
        .await?;
        for b in &p.budgets {
            for repetition in 1..=p.repetitions {
                let order = if repetition % 2 == 1 {
                    [Variant::Baseline, Variant::Candidate]
                } else {
                    [Variant::Candidate, Variant::Baseline]
                };
                for variant in order {
                    eprintln!(
                        "  {} MiB / {} CPU · {variant} · repetition {repetition}",
                        b.memory_mi_b, b.cpu
                    );
                    let image = if variant == Variant::Baseline {
                        experiment.baseline.clone()
                    } else {
                        experiment.candidate.clone()
                    };
                    let trial = one(
                        &p,
                        b,
                        variant,
                        &image,
                        repetition,
                        &mut ledger,
                        &ledger_path,
                    )
                    .await;
                    match trial {
                        Ok(t) => experiment.trials.push(t),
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
                            });
                            bail!("Trial failed; partial evidence preserved");
                        }
                    }
                }
            }
        }
        Ok::<_, anyhow::Error>(())
    };
    let (result, completion) = tokio::select! {
        r = work => {
            let completion = if r.is_ok() { Completion::Complete } else { Completion::Failed };
            (r, completion)
        }
        _ = tokio::signal::ctrl_c() => (
            Err(anyhow::anyhow!("Cancelled; partial evidence preserved")),
            Completion::Cancelled,
        ),
    };
    experiment.completion = completion;
    let cleaned = cleanup(&ledger).await;
    write_new(output, &serde_json::to_vec_pretty(&experiment)?)?;
    cleaned.context("Owned resources may remain; use resourcefitlens cleanup --ledger ...")?;
    std::fs::remove_file(ledger_path)?;
    result?;
    Ok(experiment)
}
#[cfg(test)]
mod tests {
    use super::*;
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
        p.request_path = "/quote\"path".into();
        assert!(script(&p, &p.request_path, 3, false).contains("quote\\\"path"));
    }
}
