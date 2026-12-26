//! Browser-started experiments. The CLI loads and validates the plans once; the browser can
//! only refer to them by session-local ID and must echo the reviewed plan digest with explicit
//! consent. Runs use the same runner and owned-resource lifecycle as `run --trust`.
use crate::api::{
    Capability, PlanPreview, PlanSummary, RunContext, RunEvent, RunList, RunPhase, RunStatus,
    SessionInfo, StartRun, TrialRef, WorkloadPreview,
};
use crate::model::{Completion, Experiment, WorkloadKind};
use crate::runner::{self, Event, Plan};
use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{
    Arc, Mutex, MutexGuard,
    atomic::{AtomicBool, Ordering},
};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

pub const MAX_PLANS: usize = 16;
/// Finished runs kept for reconnecting clients; the oldest finished one is forgotten first.
const MAX_RUNS: usize = 16;
const MAX_EVENTS: usize = 64;

/// Why a request was refused, mapped to an HTTP status by the server.
#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The session was not started with `--allow-runs`.
    AnalysisOnly,
    NoConsent,
    UnknownPlan,
    UnknownRun,
    /// The plan changed, or the browser reviewed a different one.
    DigestMismatch,
    Busy,
    ShuttingDown,
    AlreadyFinished,
    NoEvidence,
}
impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::AnalysisOnly => "This session is analysis-only. Restart it with resourcefitlens session --allow-runs to run plans.",
            Self::NoConsent => "Review the plan and confirm that its local images may run.",
            Self::UnknownPlan => "This session did not load that plan.",
            Self::UnknownRun => "This session has no run with that ID.",
            Self::DigestMismatch => "The plan differs from the one reviewed; review it again before starting.",
            Self::ShuttingDown => "This session is shutting down; start a new session to run plans.",
            Self::Busy => "Another run is active in this session; wait for it or cancel it first.",
            Self::AlreadyFinished => "The run has already finished.",
            Self::NoEvidence => "No trial evidence has been recorded for this run yet.",
        })
    }
}

struct Approved {
    preview: PlanPreview,
    plan: Plan,
}
struct Run {
    cancel: CancellationToken,
    /// Set before `cancel` fires; the runner records it as the cancellation cause.
    reason: Mutex<&'static str>,
    record: Mutex<Record>,
}
struct Record {
    status: RunStatus,
    evidence: Option<Experiment>,
    cleanup_error: Option<String>,
}
pub struct Runs {
    capability: Capability,
    plans: Vec<Approved>,
    output_dir: PathBuf,
    /// Docker context and endpoint selected when the session started; every run uses them.
    docker: Option<(String, String)>,
    runs: Mutex<Vec<Arc<Run>>>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    stopping: AtomicBool,
}
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
/// Cuts text to `max` UTF-16 units, the unit the generated contract measures.
fn bounded(text: &str, max: usize) -> String {
    let mut used = 0;
    crate::safe(text)
        .chars()
        .take_while(|c| {
            used += c.len_utf16();
            used <= max
        })
        .collect()
}

pub fn digest(p: &Plan) -> Result<String> {
    let mut hash = Sha256::new();
    hash.update(serde_json::to_vec(p)?);
    if let Some(s) = &p.script {
        hash.update(b"\0script\0");
        hash.update(s.sha256.as_bytes());
    }
    Ok(hash
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}
pub fn preview(id: String, p: &Plan) -> Result<PlanPreview> {
    let trials = p.budgets.len() as u64 * p.repetitions as u64 * 2;
    let workload = match &p.script {
        Some(s) => WorkloadPreview {
            kind: WorkloadKind::Script,
            name: s.name.clone(),
            sha256: Some(s.sha256.clone()),
            bytes: Some(s.bytes as u64),
            imports: s.imports.clone(),
            setup: s.has_setup,
            teardown: s.has_teardown,
        },
        None => WorkloadPreview {
            kind: WorkloadKind::Builtin,
            name: format!("GET {}", p.request_path.as_deref().unwrap_or("")),
            sha256: None,
            bytes: None,
            imports: vec![],
            setup: false,
            teardown: false,
        },
    };
    let summary = runner::work_summary(p);
    let mut risks: Vec<String> = summary["risks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| r.as_str().map(str::to_owned))
        .collect();
    risks.push("Runs the baseline and candidate images on the selected local Docker engine under the listed limits. CPU quotas are not dedicated cores; one HTTP target per trial and no supporting services.".into());
    Ok(PlanPreview {
        summary: PlanSummary {
            id,
            name: p.name.clone(),
            digest: digest(p)?,
            total_trials: trials as u32,
        },
        baseline: p.baseline.clone(),
        candidate: p.candidate.clone(),
        port: p.port,
        health_path: p.health_path.clone(),
        workload,
        budgets: p.budgets.clone(),
        policy: p.policy.clone(),
        repetitions: p.repetitions as u32,
        warmup_seconds: p.warmup_seconds,
        duration_seconds: p.duration_seconds,
        requests_per_second: p.requests_per_second,
        measured_seconds: trials * p.duration_seconds,
        warmup_total_seconds: trials * p.warmup_seconds,
        risks,
    })
}
fn context(c: &crate::preflight::Preflight) -> RunContext {
    let redactor = crate::privacy::Redactor::from_env();
    let text = |s: &str| bounded(&redactor.redact(s), 1024);
    RunContext {
        docker_context: bounded(&c.context, 128),
        engine_version: text(&c.engine_version),
        api_version: text(&c.api_version),
        operating_system: text(&c.operating_system),
        architecture: bounded(&c.architecture, 16),
        cgroup_version: text(&c.cgroup_version),
        cpus: c.cpus,
        memory_bytes: c.memory_bytes,
        baseline_image: text(&c.baseline.id),
        candidate_image: text(&c.candidate.id),
        generator_image: text(&c.generator.id),
    }
}
/// The terminal phase of a finished run. Remaining resources outrank every other outcome.
pub fn finished_phase(
    succeeded: bool,
    completion: Option<Completion>,
    residual: &[String],
    cleanup_error: bool,
) -> RunPhase {
    if !residual.is_empty() || cleanup_error {
        RunPhase::CleanupFailed
    } else if succeeded {
        RunPhase::Complete
    } else if completion == Some(Completion::Cancelled) {
        RunPhase::Cancelled
    } else {
        RunPhase::Failed
    }
}

impl Record {
    fn event(&mut self, message: String) {
        let status = &mut self.status;
        status.revision += 1;
        status.events.push(RunEvent {
            sequence: status.revision,
            phase: status.phase,
            message: bounded(&message, 1024),
        });
        if status.events.len() > MAX_EVENTS {
            status.events.remove(0);
        }
    }
    fn apply(&mut self, event: Event) {
        match event {
            Event::Pinned(c) => {
                self.status.context = Some(context(&c));
                self.event(format!(
                    "Pinned Docker context {} · Engine {} · {}",
                    c.context, c.engine_version, c.architecture
                ));
            }
            Event::Trial {
                budget,
                variant,
                repetition,
            } => {
                self.status.current = Some(TrialRef {
                    budget_id: budget.id.clone(),
                    variant,
                    repetition: repetition as u32,
                });
                self.event(format!(
                    "{} MiB / {} CPU · {variant} · repetition {repetition}",
                    budget.memory_mi_b, budget.cpu
                ));
            }
            Event::Stage(stage) => {
                let phase = RunPhase::from(stage);
                if phase != self.status.phase {
                    self.status.phase = phase;
                    if stage == runner::Stage::Cleanup {
                        self.status.current = None;
                    }
                    self.event(format!("{phase:?}"));
                }
            }
            Event::Evidence(experiment) => {
                self.status.completed_trials = experiment.trials.len() as u32;
                self.evidence = Some(*experiment);
                self.status.revision += 1;
            }
            Event::Cleaned { residual, error } => {
                self.status.residual = residual.iter().take(256).cloned().collect();
                self.cleanup_error = error;
                self.event(
                    if self.status.residual.is_empty() && self.cleanup_error.is_none() {
                        "No owned resources remain".into()
                    } else {
                        "Owned resources may remain; see the error for the recovery command".into()
                    },
                );
            }
        }
    }
    /// The runner task died, so cleanup never confirmed anything: status and log both say so.
    fn crashed(&mut self) {
        self.cleanup_error = Some("The runner stopped before cleanup finished".into());
        self.finish(
            Err(anyhow::anyhow!(
                "The runner stopped unexpectedly; owned resources may remain. Check the output folder for a ledger and run `resourcefitlens cleanup`."
            )),
            None,
        );
    }
    fn finish(&mut self, result: Result<Experiment>, output: Option<String>) {
        let completion = self.evidence.as_ref().map(|e| e.completion);
        let error = result.as_ref().err().map(runner::diagnostic);
        self.status.phase = finished_phase(
            result.is_ok(),
            completion,
            &self.status.residual,
            self.cleanup_error.is_some(),
        );
        self.status.current = None;
        self.status.error = error;
        self.status.output = output;
        let phase = self.status.phase;
        self.event(format!("{phase:?}"));
    }
}

impl Runs {
    pub fn analysis_only() -> Arc<Self> {
        Arc::new(Self {
            capability: Capability::Analysis,
            plans: vec![],
            output_dir: PathBuf::new(),
            docker: None,
            runs: Mutex::default(),
            tasks: Mutex::default(),
            stopping: AtomicBool::new(false),
        })
    }
    /// Reads and validates every plan and its workload now; later file edits are not seen.
    pub async fn load(paths: &[PathBuf], output_dir: &Path, allow_runs: bool) -> Result<Arc<Self>> {
        ensure!(
            !paths.is_empty() && paths.len() <= MAX_PLANS,
            "Offer 1–{MAX_PLANS} plans"
        );
        let output_dir = std::fs::canonicalize(output_dir)
            .ok()
            .filter(|d| d.is_dir())
            .with_context(|| {
                format!(
                    "Output folder {} must already exist",
                    crate::safe(&output_dir.display().to_string())
                )
            })?;
        let mut plans = Vec::new();
        for (n, path) in paths.iter().enumerate() {
            let shown = crate::safe(&path.display().to_string());
            let mut p: Plan = serde_json::from_value(crate::read(path)?)
                .with_context(|| format!("Plan {shown} is not valid"))?;
            runner::load_workload(&mut p, path)?;
            runner::validate(&p).with_context(|| format!("Plan {shown} is not valid"))?;
            plans.push(Approved {
                preview: preview(format!("plan-{}", n + 1), &p)?,
                plan: p,
            });
        }
        // Pinned now, so switching contexts later cannot move the session's runs elsewhere.
        let docker = if allow_runs {
            Some(crate::preflight::selected().await.context(
                "Runs need a local Docker context; select one, or omit --allow-runs to preview",
            )?)
        } else {
            None
        };
        Ok(Arc::new(Self {
            capability: if allow_runs {
                Capability::Experiments
            } else {
                Capability::Analysis
            },
            plans,
            output_dir,
            docker,
            runs: Mutex::default(),
            tasks: Mutex::default(),
            stopping: AtomicBool::new(false),
        }))
    }
    pub fn banner(&self) -> String {
        if self.plans.is_empty() {
            return String::new();
        }
        let mut text = String::from("\n  Plans offered to the browser:\n");
        for a in &self.plans {
            let s = &a.preview.summary;
            text += &format!(
                "    {}  {}  ({} trials, digest {}…)\n",
                s.id,
                crate::safe(&s.name),
                s.total_trials,
                &s.digest[..12]
            );
        }
        if let Some((context, endpoint)) = &self.docker {
            text += &format!(
                "\n  Docker context for every run: {} ({})\n",
                crate::safe(context),
                crate::safe(&crate::privacy::Redactor::from_env().redact(endpoint))
            );
        }
        text += match self.capability {
            Capability::Experiments => {
                "\n  Runs ENABLED: the browser may start a plan after per-plan consent.\n  Evidence is written to the output folder. Ctrl+C cancels and cleans up first.\n"
            }
            Capability::Analysis => {
                "\n  Runs disabled; plans are preview-only. Restart with --allow-runs to run them.\n"
            }
        };
        text
    }
    pub fn info(&self) -> SessionInfo {
        SessionInfo {
            capability: self.capability,
            capability_reason: match (self.capability, self.plans.is_empty()) {
                (Capability::Experiments, _) => "Started with resourcefitlens session --allow-runs; each start needs consent for the reviewed plan.".into(),
                (Capability::Analysis, true) => "Read-only evidence session; no plans were loaded.".into(),
                (Capability::Analysis, false) => "Plans are preview-only; restart with resourcefitlens session --allow-runs to run them.".into(),
            },
            plans: self.plans.iter().map(|a| a.preview.summary.clone()).collect(),
            max_active_runs: 1,
        }
    }
    pub fn plan(&self, id: &str) -> Result<PlanPreview, Refusal> {
        self.plans
            .iter()
            .find(|a| a.preview.summary.id == id)
            .map(|a| a.preview.clone())
            .ok_or(Refusal::UnknownPlan)
    }
    fn find(&self, id: &str) -> Result<Arc<Run>, Refusal> {
        lock(&self.runs)
            .iter()
            .find(|r| lock(&r.record).status.id == id)
            .cloned()
            .ok_or(Refusal::UnknownRun)
    }
    pub fn status(&self, id: &str) -> Result<RunStatus, Refusal> {
        Ok(lock(&self.find(id)?.record).status.clone())
    }
    pub fn list(&self) -> RunList {
        RunList {
            runs: lock(&self.runs)
                .iter()
                .map(|r| lock(&r.record).status.clone())
                .collect(),
        }
    }
    pub fn evidence(&self, id: &str) -> Result<Experiment, Refusal> {
        lock(&self.find(id)?.record)
            .evidence
            .clone()
            .ok_or(Refusal::NoEvidence)
    }
    pub fn start(self: &Arc<Self>, request: StartRun) -> Result<RunStatus, Refusal> {
        if self.capability != Capability::Experiments {
            return Err(Refusal::AnalysisOnly);
        }
        if !request.consent {
            return Err(Refusal::NoConsent);
        }
        let approved = self
            .plans
            .iter()
            .find(|a| a.preview.summary.id == request.plan_id)
            .ok_or(Refusal::UnknownPlan)?;
        if approved.preview.summary.digest != request.plan_digest {
            return Err(Refusal::DigestMismatch);
        }
        let docker = self.docker.clone().ok_or(Refusal::AnalysisOnly)?;
        let mut runs = lock(&self.runs);
        if self.stopping.load(Ordering::Relaxed) {
            return Err(Refusal::ShuttingDown);
        }
        if runs
            .iter()
            .any(|r| !lock(&r.record).status.phase.terminal())
        {
            return Err(Refusal::Busy);
        }
        if runs.len() >= MAX_RUNS {
            runs.remove(0);
        }
        let id = uuid::Uuid::new_v4().to_string();
        let summary = &approved.preview.summary;
        let run = Arc::new(Run {
            cancel: CancellationToken::new(),
            reason: Mutex::new("cancel request"),
            record: Mutex::new(Record {
                status: RunStatus {
                    id: id.clone(),
                    plan_id: summary.id.clone(),
                    plan_digest: summary.digest.clone(),
                    phase: RunPhase::Preparing,
                    current: None,
                    completed_trials: 0,
                    total_trials: summary.total_trials,
                    cancel_requested: false,
                    context: None,
                    error: None,
                    residual: vec![],
                    output: None,
                    revision: 0,
                    events: vec![],
                },
                evidence: None,
                cleanup_error: None,
            }),
        });
        lock(&run.record).event(format!("Started {}", summary.name));
        runs.push(run.clone());
        let name = format!("run-{id}.json");
        let output = self.output_dir.join(&name);
        let plan = approved.plan.clone();
        let worker = run.clone();
        let work = tokio::spawn(async move {
            let progress = |event: Event| lock(&worker.record).apply(event);
            let cancelled = async {
                worker.cancel.cancelled().await;
                *lock(&worker.reason)
            };
            let result = runner::run_on(plan, &output, docker, cancelled, &progress).await;
            let saved = output.is_file().then_some(name);
            lock(&worker.record).finish(result, saved);
        });
        // A panicking runner still ends as a visible failure, never as a run stuck active.
        let watched = run.clone();
        let supervisor = tokio::spawn(async move {
            if work.await.is_err() {
                let mut record = lock(&watched.record);
                if !record.status.phase.terminal() {
                    record.crashed();
                }
            }
        });
        let mut tasks = lock(&self.tasks);
        tasks.retain(|task| !task.is_finished());
        tasks.push(supervisor);
        drop(tasks);
        drop(runs);
        Ok(lock(&run.record).status.clone())
    }
    pub fn cancel(&self, id: &str) -> Result<RunStatus, Refusal> {
        let run = self.find(id)?;
        self.cancel_run(&run, "cancel request")
    }
    fn cancel_run(&self, run: &Run, reason: &'static str) -> Result<RunStatus, Refusal> {
        let mut record = lock(&run.record);
        if record.status.phase.terminal() {
            return Err(Refusal::AlreadyFinished);
        }
        if !record.status.cancel_requested {
            record.status.cancel_requested = true;
            record.event(format!("Cancellation requested ({reason})"));
            *lock(&run.reason) = reason;
            run.cancel.cancel();
        }
        Ok(record.status.clone())
    }
    /// Cancels active runs and waits until their cleanup and final save have finished.
    pub async fn shutdown(&self, signal: &'static str) {
        let runs = {
            // Serialize with start through task registration: cleanup must also await
            // every run accepted before the shutdown boundary.
            let runs = lock(&self.runs);
            self.stopping.store(true, Ordering::Relaxed);
            runs.clone()
        };
        // Only an active run needs the "cancelling" notice; finished ones just need their task.
        let active = runs
            .iter()
            .any(|r| !lock(&r.record).status.phase.terminal());
        for run in runs {
            let _ = self.cancel_run(&run, signal);
        }
        let tasks: Vec<_> = lock(&self.tasks).drain(..).collect();
        if active {
            // eprintln! would stop here, before the cleanup, if nobody reads the message.
            let _ = writeln!(
                std::io::stderr(),
                "\n  Stopping: cancelling the active run and removing its owned resources…"
            );
        }
        for task in tasks {
            let _ = task.await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn plan() -> Plan {
        serde_json::from_str(include_str!("../../../fixtures/resourcefitlens.plan.json")).unwrap()
    }
    fn runs(allow: bool) -> Arc<Runs> {
        let p = plan();
        Arc::new(Runs {
            capability: if allow {
                Capability::Experiments
            } else {
                Capability::Analysis
            },
            plans: vec![Approved {
                preview: preview("plan-1".into(), &p).unwrap(),
                plan: p,
            }],
            output_dir: std::env::temp_dir(),
            docker: allow.then(|| ("test".into(), "unix:///test.sock".into())),
            runs: Mutex::default(),
            tasks: Mutex::default(),
            stopping: AtomicBool::new(false),
        })
    }
    fn request(r: &Runs) -> StartRun {
        StartRun {
            plan_id: "plan-1".into(),
            plan_digest: r.plans[0].preview.summary.digest.clone(),
            consent: true,
        }
    }
    #[test]
    fn digest_covers_every_plan_field_and_the_script() {
        let base = digest(&plan()).unwrap();
        assert_eq!(base.len(), 64);
        assert!(
            base.bytes()
                .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
        );
        assert_eq!(base, digest(&plan()).unwrap(), "deterministic");
        let mut changed = plan();
        changed.budgets[0].memory_mi_b += 1;
        assert_ne!(base, digest(&changed).unwrap());
        let mut changed = plan();
        changed.candidate = "other:candidate".into();
        assert_ne!(base, digest(&changed).unwrap());
    }
    #[test]
    fn starting_requires_capability_consent_a_known_plan_and_its_digest() {
        let analysis = runs(false);
        assert_eq!(
            analysis.start(request(&analysis)).unwrap_err(),
            Refusal::AnalysisOnly
        );
        let r = runs(true);
        let mut no_consent = request(&r);
        no_consent.consent = false;
        assert_eq!(r.start(no_consent).unwrap_err(), Refusal::NoConsent);
        let mut unknown = request(&r);
        unknown.plan_id = "plan-2".into();
        assert_eq!(r.start(unknown).unwrap_err(), Refusal::UnknownPlan);
        let mut stale = request(&r);
        stale.plan_digest = "0".repeat(64);
        assert_eq!(r.start(stale).unwrap_err(), Refusal::DigestMismatch);
        assert!(r.list().runs.is_empty(), "no refused request created a run");
    }
    #[tokio::test]
    async fn shutdown_refuses_new_runs_even_when_no_run_was_active() {
        let r = runs(true);
        r.shutdown("test shutdown").await;
        assert_eq!(r.start(request(&r)).unwrap_err(), Refusal::ShuttingDown);
        assert!(r.list().runs.is_empty());
        assert!(lock(&r.tasks).is_empty());
    }
    #[test]
    fn remaining_resources_outrank_every_other_ending() {
        let left = vec!["container x".to_owned()];
        assert_eq!(
            finished_phase(true, Some(Completion::Complete), &left, false),
            RunPhase::CleanupFailed
        );
        assert_eq!(
            finished_phase(false, Some(Completion::Cancelled), &[], true),
            RunPhase::CleanupFailed
        );
        assert_eq!(
            finished_phase(false, Some(Completion::Cancelled), &[], false),
            RunPhase::Cancelled
        );
        assert_eq!(
            finished_phase(false, Some(Completion::Failed), &[], false),
            RunPhase::Failed
        );
        assert_eq!(finished_phase(false, None, &[], false), RunPhase::Failed);
        assert_eq!(
            finished_phase(true, Some(Completion::Complete), &[], false),
            RunPhase::Complete
        );
    }
    fn record() -> Record {
        let r = runs(true);
        Record {
            status: RunStatus {
                id: "x".into(),
                plan_id: "plan-1".into(),
                plan_digest: r.plans[0].preview.summary.digest.clone(),
                phase: RunPhase::Preparing,
                current: None,
                completed_trials: 0,
                total_trials: 6,
                cancel_requested: false,
                context: None,
                error: None,
                residual: vec![],
                output: None,
                revision: 0,
                events: vec![],
            },
            evidence: None,
            cleanup_error: None,
        }
    }
    #[test]
    fn a_crashed_runner_reports_cleanup_failed_in_status_and_log() {
        let mut record = record();
        record.crashed();
        assert_eq!(record.status.phase, RunPhase::CleanupFailed);
        assert_eq!(
            record.status.events.last().unwrap().phase,
            RunPhase::CleanupFailed
        );
        assert_eq!(
            record.status.events.last().unwrap().message,
            "CleanupFailed"
        );
        assert!(record.status.error.as_deref().unwrap().contains("cleanup"));
    }
    #[test]
    fn progress_events_are_bounded() {
        let mut record = record();
        for _ in 0..200 {
            record.apply(Event::Stage(runner::Stage::Measuring));
            record.apply(Event::Stage(runner::Stage::Collecting));
        }
        assert_eq!(record.status.events.len(), MAX_EVENTS);
        assert_eq!(record.status.revision, 400);
        assert_eq!(record.status.events.last().unwrap().sequence, 400);
    }
}
