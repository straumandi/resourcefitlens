//! Payloads that cross the local HTTP API. `resourcefitlens schema --contract api` emits their
//! JSON Schema, the source for the browser types and runtime validators in packages/contracts.
use crate::model::{Budget, Experiment, Policy, Report, Variant, WorkloadKind};
use crate::runner::Stage;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ApiError {
    #[schemars(length(max = 4096))]
    pub error: String,
}
/// What this session may do. `analysis` sessions read and compare evidence only; `experiments`
/// sessions were started with `session --allow-runs` and may run their reviewed plans.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Capability {
    Analysis,
    Experiments,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionInfo {
    pub capability: Capability,
    /// Why the capability is what it is, and how to change it.
    #[schemars(length(max = 1024))]
    pub capability_reason: String,
    #[schemars(length(max = 16))]
    pub plans: Vec<PlanSummary>,
    /// Runs measure sequentially; a second concurrent run would perturb the first.
    #[schemars(range(min = 1, max = 1))]
    pub max_active_runs: u32,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlanSummary {
    /// Session-local ID (`plan-1`…) of a plan the CLI loaded; never a file path.
    #[schemars(length(min = 1, max = 16))]
    pub id: String,
    #[schemars(length(max = 1024))]
    pub name: String,
    /// SHA-256 of the normalized plan and its workload script. Starting a run must echo it.
    #[schemars(length(min = 64, max = 64))]
    pub digest: String,
    #[schemars(range(min = 2, max = 120))]
    pub total_trials: u32,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkloadPreview {
    pub kind: WorkloadKind,
    /// `GET <path>` for the built-in workload, or the script's file name.
    #[schemars(length(max = 1024))]
    pub name: String,
    #[schemars(length(min = 64, max = 64))]
    pub sha256: Option<String>,
    #[schemars(range(max = 65536))]
    pub bytes: Option<u64>,
    #[schemars(length(max = 64))]
    pub imports: Vec<String>,
    pub setup: bool,
    pub teardown: bool,
}
/// The normalized plan exactly as it would run. Computed without any Docker operation, so
/// engine and image identities appear only in a run's `context` once preflight pins them.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlanPreview {
    pub summary: PlanSummary,
    #[schemars(length(max = 256))]
    pub baseline: String,
    #[schemars(length(max = 256))]
    pub candidate: String,
    #[schemars(range(min = 1, max = 65535))]
    pub port: u16,
    #[schemars(length(max = 1024))]
    pub health_path: String,
    pub workload: WorkloadPreview,
    #[schemars(length(min = 1, max = 24))]
    pub budgets: Vec<Budget>,
    pub policy: Policy,
    #[schemars(range(min = 1, max = 10))]
    pub repetitions: u32,
    #[schemars(range(max = 30))]
    pub warmup_seconds: u64,
    #[schemars(range(min = 1, max = 120))]
    pub duration_seconds: u64,
    #[schemars(range(min = 1, max = 200))]
    pub requests_per_second: u32,
    /// Aggregate measured and warmup workload seconds; Docker, readiness and cleanup add more.
    #[schemars(range(max = 3600))]
    pub measured_seconds: u64,
    #[schemars(range(max = 3600))]
    pub warmup_total_seconds: u64,
    #[schemars(length(max = 16))]
    pub risks: Vec<String>,
}
/// Starts one of the session's plans. `planDigest` binds consent to the reviewed plan.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartRun {
    #[schemars(length(min = 1, max = 16))]
    pub plan_id: String,
    #[schemars(length(min = 64, max = 64))]
    pub plan_digest: String,
    /// Must be `true`: the user reviewed this plan and allows its local images to run.
    pub consent: bool,
}
/// Where a run is. The first six are active; the rest are terminal. `cleanupFailed` means
/// owned resources may remain, whatever the evidence says.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum RunPhase {
    Preparing,
    Readiness,
    Warmup,
    Measuring,
    Collecting,
    Cleanup,
    Complete,
    Failed,
    Cancelled,
    CleanupFailed,
}
impl RunPhase {
    pub fn terminal(self) -> bool {
        matches!(
            self,
            Self::Complete | Self::Failed | Self::Cancelled | Self::CleanupFailed
        )
    }
}
impl From<Stage> for RunPhase {
    fn from(stage: Stage) -> Self {
        match stage {
            Stage::Preparing => Self::Preparing,
            Stage::Readiness => Self::Readiness,
            Stage::Warmup => Self::Warmup,
            Stage::Measuring => Self::Measuring,
            Stage::Collecting => Self::Collecting,
            Stage::Cleanup => Self::Cleanup,
        }
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TrialRef {
    #[schemars(length(min = 1, max = 99))]
    pub budget_id: String,
    pub variant: Variant,
    #[schemars(range(min = 1, max = 10))]
    pub repetition: u32,
}
/// The engine and immutable image identities preflight pinned for this run.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunContext {
    #[schemars(length(max = 128))]
    pub docker_context: String,
    #[schemars(length(max = 1024))]
    pub engine_version: String,
    #[schemars(length(max = 1024))]
    pub api_version: String,
    #[schemars(length(max = 1024))]
    pub operating_system: String,
    #[schemars(length(max = 16))]
    pub architecture: String,
    #[schemars(length(max = 1024))]
    pub cgroup_version: String,
    pub cpus: u64,
    pub memory_bytes: u64,
    #[schemars(length(max = 1024))]
    pub baseline_image: String,
    #[schemars(length(max = 1024))]
    pub candidate_image: String,
    #[schemars(length(max = 1024))]
    pub generator_image: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunEvent {
    pub sequence: u64,
    pub phase: RunPhase,
    #[schemars(length(max = 1024))]
    pub message: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunStatus {
    #[schemars(length(min = 36, max = 36))]
    pub id: String,
    #[schemars(length(min = 1, max = 16))]
    pub plan_id: String,
    #[schemars(length(min = 64, max = 64))]
    pub plan_digest: String,
    pub phase: RunPhase,
    /// The trial in progress, if any.
    pub current: Option<TrialRef>,
    #[schemars(range(max = 120))]
    pub completed_trials: u32,
    #[schemars(range(min = 2, max = 120))]
    pub total_trials: u32,
    pub cancel_requested: bool,
    pub context: Option<RunContext>,
    /// Why the run did not complete; redacted and terminal-safe.
    #[schemars(length(max = 4096))]
    pub error: Option<String>,
    /// Owned resources still present after cleanup. Non-empty only for `cleanupFailed`.
    #[schemars(length(max = 256))]
    pub residual: Vec<String>,
    /// File name of the saved evidence inside the session's output folder.
    #[schemars(length(max = 128))]
    pub output: Option<String>,
    /// Increases with every change, so a reconnecting client can tell what it missed.
    pub revision: u64,
    /// The most recent progress events, oldest first; older ones are dropped.
    #[schemars(length(max = 64))]
    pub events: Vec<RunEvent>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunList {
    /// This session's runs, newest last. Older finished runs are forgotten beyond 16.
    #[schemars(length(max = 16))]
    pub runs: Vec<RunStatus>,
}
/// Schema root that names every API payload so generators emit each one. `experiment` is the
/// imported evidence bundle the browser checks before sending it to `/api/compare`.
#[allow(dead_code)]
#[derive(JsonSchema)]
pub struct ApiContract {
    pub report: Report,
    pub experiment: Experiment,
    pub error: ApiError,
    pub session: SessionInfo,
    pub plan: PlanPreview,
    pub start: StartRun,
    pub run: RunStatus,
    pub runs: RunList,
}
