use anyhow::{Result, ensure};
use schemars::{JsonSchema, Schema, SchemaGenerator, json_schema};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::{borrow::Cow, collections::BTreeSet, fmt};

/// A format version that serializes as one literal and refuses every other value when read.
macro_rules! pinned_version {
    ($name:ident, $value:literal, $subject:literal) => {
        #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
        pub struct $name;
        impl Serialize for $name {
            fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                serializer.serialize_u32($value)
            }
        }
        impl<'de> Deserialize<'de> for $name {
            fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
                match u32::deserialize(deserializer)? {
                    $value => Ok(Self),
                    other => Err(serde::de::Error::custom(format!(
                        concat!(
                            "unsupported ",
                            $subject,
                            " schema version {}; this build reads version ",
                            $value
                        ),
                        other
                    ))),
                }
            }
        }
        impl JsonSchema for $name {
            fn inline_schema() -> bool {
                true
            }
            fn schema_name() -> Cow<'static, str> {
                stringify!($name).into()
            }
            fn json_schema(_: &mut SchemaGenerator) -> Schema {
                json_schema!({ "type": "integer", "const": $value })
            }
        }
    };
}
pinned_version!(ReportVersion, 1, "report");
pinned_version!(ExperimentVersion, 1, "experiment");

macro_rules! labelled_enum {
    ($(#[$meta:meta])* $name:ident { $($variant:ident => $label:literal),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema)]
        pub enum $name {
            $(#[serde(rename = $label)] $variant),+
        }
        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.pad(match self { $(Self::$variant => $label),+ })
            }
        }
    };
}
labelled_enum!(Variant { Baseline => "baseline", Candidate => "candidate" });
labelled_enum!(
    /// One repetition. `invalid` and `inconclusive` trials never count toward the policy.
    TrialOutcome {
        Pass => "pass",
        ThresholdFailed => "threshold_failed",
        TargetFailed => "target_failed",
        Oom => "oom",
        Inconclusive => "inconclusive",
        Invalid => "invalid",
    }
);
labelled_enum!(
    /// How the capture ended. Only a complete run can produce a passing verdict.
    Completion { Complete => "complete", Cancelled => "cancelled", Failed => "failed" }
);
labelled_enum!(
    /// One version at one budget after applying the repetition policy.
    GroupOutcome { Pass => "pass", Fail => "fail", Inconclusive => "inconclusive" }
);
labelled_enum!(
    /// Baseline versus candidate at one budget.
    CellOutcome {
        Regression => "regression",
        Improved => "improved",
        Stable => "stable",
        BothFail => "both_fail",
        Inconclusive => "inconclusive",
    }
);
labelled_enum!(
    /// The whole report, as the CLI exit code and CI see it.
    VerdictOutcome { Pass => "pass", Regression => "regression", Inconclusive => "inconclusive" }
);

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Policy {
    #[schemars(range(min = 1, max = 30))]
    pub min_valid_trials: usize,
    #[schemars(range(max = 29))]
    pub allowed_failures: usize,
    #[schemars(extend("exclusiveMinimum" = 0))]
    pub p95_max_ms: f64,
    #[schemars(range(min = 0, max = 1))]
    pub error_rate_max: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Budget {
    #[schemars(length(min = 1, max = 99))]
    pub id: String,
    #[schemars(range(min = 16, max = 1048576))]
    pub memory_mi_b: u64,
    #[schemars(range(min = 0.1, max = 64))]
    pub cpu: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Trial {
    pub variant: Variant,
    #[schemars(length(max = 99))]
    pub budget_id: String,
    #[schemars(range(min = 1, max = 30))]
    pub repetition: usize,
    #[schemars(range(max = 9_007_199_254_740_991_u64))]
    pub requests: Option<u64>,
    #[schemars(range(min = 0))]
    pub p95_ms: Option<f64>,
    #[schemars(range(min = 0, max = 1))]
    pub error_rate: Option<f64>,
    #[schemars(range(min = 0))]
    pub peak_memory_mi_b: Option<f64>,
    pub oom_killed: Option<bool>,
    #[schemars(range(min = i32::MIN, max = i32::MAX))]
    pub exit_code: Option<i32>,
    pub limits_verified: bool,
    pub generator_healthy: Option<bool>,
    #[schemars(length(max = ERROR_MAX))]
    pub error: Option<String>,
    #[schemars(length(max = EVIDENCE_MAX))]
    pub evidence: String,
    /// Target container observations during the measured phase only.
    #[serde(default)]
    pub target_resources: Option<ResourceSamples>,
    /// Load-generator container observations during the measured phase only.
    #[serde(default)]
    pub generator_resources: Option<ResourceSamples>,
}
/// Sampled container resources for one phase. The peak is the largest sampled working set
/// (about one sample per second), not an exact application peak; short spikes can be missed.
/// CPU values are deltas between the first and last sample.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResourceSamples {
    #[schemars(length(max = 64))]
    pub source: String,
    #[schemars(length(max = 32))]
    pub phase: String,
    #[schemars(range(max = 4000))]
    pub samples: usize,
    /// Docker's timestamps of the first and last sample (RFC 3339).
    #[schemars(length(max = 64))]
    pub first_read: Option<String>,
    #[schemars(length(max = 64))]
    pub last_read: Option<String>,
    #[schemars(range(min = 0))]
    pub peak_working_set_mi_b: Option<f64>,
    #[schemars(range(min = 0))]
    pub cpu_seconds: Option<f64>,
    /// Share of the container's CPU quota, or of all host CPUs when it has none.
    #[schemars(range(min = 0))]
    pub cpu_utilization: Option<f64>,
    #[schemars(range(max = 9_007_199_254_740_991_u64))]
    pub periods: Option<u64>,
    #[schemars(range(max = 9_007_199_254_740_991_u64))]
    pub throttled_periods: Option<u64>,
    #[schemars(range(min = 0))]
    pub throttled_seconds: Option<f64>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Experiment {
    pub schema_version: ExperimentVersion,
    #[schemars(length(max = TEXT_MAX))]
    pub name: String,
    #[schemars(length(max = TEXT_MAX))]
    pub source: String,
    #[schemars(length(max = TEXT_MAX))]
    pub workload: String,
    #[schemars(length(max = TEXT_MAX))]
    pub host: String,
    #[schemars(length(max = TEXT_MAX))]
    pub baseline: String,
    #[schemars(length(max = TEXT_MAX))]
    pub candidate: String,
    pub policy: Policy,
    /// Repetitions per variant and budget the capture set out to record.
    #[schemars(range(min = 1, max = 30))]
    pub planned_repetitions: usize,
    pub completion: Completion,
    #[schemars(length(min = 1, max = 24))]
    pub budgets: Vec<Budget>,
    #[schemars(length(max = 1440))]
    pub trials: Vec<Trial>,
    /// What the load generator ran. Absent in bundles written before workload identities.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workload_identity: Option<WorkloadIdentity>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum WorkloadKind {
    Builtin,
    Script,
}
/// Identity and configuration of the k6 workload, recorded in every run.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkloadIdentity {
    pub kind: WorkloadKind,
    #[schemars(length(max = 1024))]
    pub name: String,
    #[schemars(length(min = 64, max = 64))]
    pub sha256: Option<String>,
    #[schemars(range(max = 65536))]
    pub bytes: Option<u64>,
    /// Immutable generator image ID.
    #[schemars(length(max = 256))]
    pub generator: String,
    #[schemars(length(max = 32))]
    pub k6_version: String,
    #[schemars(range(min = 1, max = 200))]
    pub iterations_per_second: u32,
    #[schemars(range(min = 1, max = 120))]
    pub measured_seconds: u64,
    #[schemars(range(max = 30))]
    pub warmup_seconds: u64,
    #[schemars(length(max = 1024))]
    pub phases: String,
}
// Serde cannot deny unknown fields through `flatten`; the schema still closes the object.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(extend("additionalProperties" = false))]
pub struct EvaluatedTrial {
    #[serde(flatten)]
    pub trial: Trial,
    pub outcome: TrialOutcome,
    pub reason: String,
    pub valid: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Group {
    pub outcome: GroupOutcome,
    /// Why the repetition policy produced this outcome.
    pub reason: String,
    pub planned_trials: usize,
    pub recorded_trials: usize,
    pub valid_trials: usize,
    pub failed_trials: usize,
    pub median_trial_p95_ms: Option<f64>,
    #[schemars(length(max = 30))]
    pub trials: Vec<EvaluatedTrial>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Cell {
    pub budget: Budget,
    pub baseline: Group,
    pub candidate: Group,
    pub outcome: CellOutcome,
    pub title: String,
    pub explanation: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Report {
    pub schema_version: ReportVersion,
    #[schemars(length(max = 64))]
    pub product: String,
    pub experiment: Experiment,
    #[schemars(length(max = 24))]
    pub cells: Vec<Cell>,
    pub verdict: Verdict,
    #[schemars(length(max = 16))]
    pub warnings: Vec<String>,
}
/// One decision for the whole report. The CLI exit code, `--json` and the UI summary all read
/// it, so they cannot disagree.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Verdict {
    pub outcome: VerdictOutcome,
    /// 0 pass, 1 regression, 2 inconclusive. Inconclusive wins over regression.
    #[schemars(range(max = 2))]
    pub exit_code: u8,
    pub summary: String,
    pub regressions: usize,
    pub improved: usize,
    pub stable: usize,
    pub both_fail: usize,
    pub inconclusive: usize,
}
/// Contract bounds in UTF-16 code units, the unit the generated browser validators measure.
/// The schema annotations above use the same constants; `analyze` enforces them in Rust.
pub const TEXT_MAX: usize = 1024;
pub const ERROR_MAX: usize = 4096;
pub const EVIDENCE_MAX: usize = 16384;
pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}
fn within(field: &str, value: &str, max: usize) -> Result<()> {
    ensure!(
        utf16_len(value) <= max,
        "Evidence field `{field}` exceeds {max} characters"
    );
    Ok(())
}
/// Rejects imported text the report contract cannot carry, before any decision is computed.
pub fn validate_text(e: &Experiment) -> Result<()> {
    for (field, value) in [
        ("name", &e.name),
        ("source", &e.source),
        ("workload", &e.workload),
        ("host", &e.host),
        ("baseline", &e.baseline),
        ("candidate", &e.candidate),
    ] {
        within(field, value, TEXT_MAX)?;
    }
    if let Some(identity) = &e.workload_identity {
        for (field, value, max) in [
            ("workloadIdentity.name", &identity.name, 1024),
            ("workloadIdentity.generator", &identity.generator, 256),
            ("workloadIdentity.k6Version", &identity.k6_version, 32),
            ("workloadIdentity.phases", &identity.phases, 1024),
        ] {
            within(field, value, max)?;
        }
        ensure!(
            identity.sha256.as_ref().is_none_or(|s| utf16_len(s) == 64),
            "Evidence field `workloadIdentity.sha256` must have exactly 64 characters"
        );
        ensure!(
            identity.bytes.is_none_or(|n| n <= 65536),
            "Evidence field `workloadIdentity.bytes` exceeds 65536"
        );
        ensure!(
            (1..=200).contains(&identity.iterations_per_second),
            "Evidence field `workloadIdentity.iterationsPerSecond` must be 1–200"
        );
        ensure!(
            (1..=120).contains(&identity.measured_seconds),
            "Evidence field `workloadIdentity.measuredSeconds` must be 1–120"
        );
        ensure!(
            identity.warmup_seconds <= 30,
            "Evidence field `workloadIdentity.warmupSeconds` exceeds 30"
        );
    }
    for t in &e.trials {
        within("trials[].evidence", &t.evidence, EVIDENCE_MAX)?;
        if let Some(error) = &t.error {
            within("trials[].error", error, ERROR_MAX)?;
        }
    }
    Ok(())
}
pub fn validate_policy(p: &Policy) -> Result<()> {
    ensure!(
        (1..=30).contains(&p.min_valid_trials) && p.allowed_failures < p.min_valid_trials,
        "Invalid repetition policy: 1–30 valid trials required, allowed failures must be lower"
    );
    ensure!(
        p.p95_max_ms.is_finite()
            && p.p95_max_ms > 0.
            && p.error_rate_max.is_finite()
            && (0.0..=1.0).contains(&p.error_rate_max),
        "Invalid latency/error thresholds"
    );
    Ok(())
}
pub fn validate_budgets(budgets: &[Budget]) -> Result<()> {
    ensure!(
        !budgets.is_empty() && budgets.len() <= 24,
        "Choose 1–24 budgets"
    );
    let mut ids = BTreeSet::new();
    for b in budgets {
        ensure!(
            !b.id.is_empty() && b.id.len() < 100 && ids.insert(&b.id),
            "Budget IDs must be unique and nonempty"
        );
        ensure!(
            b.cpu.is_finite()
                && b.cpu >= 0.1
                && b.cpu <= 64.
                && (16..=1048576).contains(&b.memory_mi_b),
            "Budget must have 0.1–64 CPUs and 16–1048576 MiB"
        );
    }
    Ok(())
}
pub(crate) fn evaluate(t: &Trial, p: &Policy) -> EvaluatedTrial {
    let (outcome, reason, valid) = if t.error.is_some() {
        (
            TrialOutcome::Invalid,
            "Setup or collection failed; this is not an application regression.",
            false,
        )
    } else if !t.limits_verified {
        (
            TrialOutcome::Inconclusive,
            "Container CPU/memory enforcement was not verified.",
            false,
        )
    // The target's own terminal state is observed by the engine, independent of the load
    // generator: a target that was OOM-killed or exited unsuccessfully failed, even when its
    // death left the generator with dropped or failed work (real-engine validation, #11).
    } else if t.oom_killed == Some(true) {
        (
            TrialOutcome::Oom,
            "Container state explicitly records OOMKilled=true.",
            true,
        )
    } else if t.exit_code.is_some_and(|x| x != 0) {
        (
            TrialOutcome::TargetFailed,
            "The target exited unsuccessfully. Exit code alone does not establish OOM.",
            true,
        )
    } else if t.generator_healthy != Some(true) {
        (
            TrialOutcome::Inconclusive,
            "Load-generator health is unavailable or unhealthy.",
            false,
        )
    } else if t.oom_killed.is_none() || t.exit_code.is_none() {
        (
            TrialOutcome::Inconclusive,
            "Final target state is missing.",
            false,
        )
    } else if t.requests.unwrap_or(0) == 0 || t.p95_ms.is_none() || t.error_rate.is_none() {
        (
            TrialOutcome::Inconclusive,
            "Measured request count, latency, or error rate is missing.",
            false,
        )
    } else if t.p95_ms.is_some_and(|n| n > p.p95_max_ms)
        || t.error_rate.is_some_and(|n| n > p.error_rate_max)
    {
        (
            TrialOutcome::ThresholdFailed,
            "Measured latency or error rate exceeded the declared absolute threshold.",
            true,
        )
    } else {
        (
            TrialOutcome::Pass,
            "Measured thresholds passed for this repetition and tested workload.",
            true,
        )
    };
    EvaluatedTrial {
        trial: t.clone(),
        outcome,
        reason: reason.into(),
        valid,
    }
}
fn group(trials: Vec<EvaluatedTrial>, p: &Policy, planned: usize) -> Group {
    let recorded_trials = trials.len();
    let valid_trials = trials.iter().filter(|t| t.valid).count();
    let failed_trials = trials
        .iter()
        .filter(|t| t.valid && t.outcome != TrialOutcome::Pass)
        .count();
    let mut p95: Vec<_> = trials
        .iter()
        .filter(|t| t.valid)
        .filter_map(|t| t.trial.p95_ms)
        .collect();
    p95.sort_by(f64::total_cmp);
    let median_trial_p95_ms = if p95.is_empty() {
        None
    } else {
        let lo = p95[(p95.len() - 1) / 2];
        let hi = p95[p95.len() / 2];
        Some(lo + (hi - lo) / 2.)
    };
    // An incomplete group stays inconclusive even when its recorded trials already decide it:
    // a partial run must neither pass silently nor attribute a regression.
    let (outcome, reason) = if recorded_trials < planned {
        (
            GroupOutcome::Inconclusive,
            format!(
                "Only {recorded_trials} of {planned} planned repetitions were recorded. An incomplete run is not decided."
            ),
        )
    } else if valid_trials < p.min_valid_trials {
        (
            GroupOutcome::Inconclusive,
            format!(
                "{valid_trials} of {recorded_trials} trials are valid; the policy needs {}. Invalid and inconclusive trials do not count.",
                p.min_valid_trials
            ),
        )
    } else if failed_trials > p.allowed_failures {
        (
            GroupOutcome::Fail,
            format!(
                "{failed_trials} of {valid_trials} valid trials failed; the policy allows {}.",
                p.allowed_failures
            ),
        )
    } else {
        (
            GroupOutcome::Pass,
            format!(
                "{valid_trials} valid trials with {failed_trials} failed; the policy allows {}.",
                p.allowed_failures
            ),
        )
    };
    Group {
        outcome,
        reason,
        planned_trials: planned,
        recorded_trials,
        valid_trials,
        failed_trials,
        median_trial_p95_ms,
        trials,
    }
}
fn verdict(cells: &[Cell], completion: Completion) -> Verdict {
    let count = |o: CellOutcome| cells.iter().filter(|c| c.outcome == o).count();
    let (regressions, inconclusive) = (
        count(CellOutcome::Regression),
        count(CellOutcome::Inconclusive),
    );
    let total = cells.len();
    let also = if regressions > 0 {
        format!(" {regressions} budget(s) also regress.")
    } else {
        String::new()
    };
    let (outcome, summary) = match completion {
        Completion::Cancelled => (
            VerdictOutcome::Inconclusive,
            format!("The run was cancelled before it finished, so it cannot pass.{also}"),
        ),
        Completion::Failed => (
            VerdictOutcome::Inconclusive,
            format!(
                "The run stopped after a setup or collection failure, so it cannot pass.{also}"
            ),
        ),
        Completion::Complete if inconclusive > 0 => (
            VerdictOutcome::Inconclusive,
            format!(
                "{inconclusive} of {total} budgets lack the valid evidence the policy requires.{also}"
            ),
        ),
        Completion::Complete if regressions > 0 => (
            VerdictOutcome::Regression,
            format!(
                "{regressions} of {total} budgets regress: the baseline passed and the candidate failed."
            ),
        ),
        Completion::Complete => {
            let both = count(CellOutcome::BothFail);
            let note = if both > 0 {
                format!(" {both} budget(s) fail for both versions, which is not a new regression.")
            } else {
                String::new()
            };
            (
                VerdictOutcome::Pass,
                format!("No tested budget regressed under the configured policy.{note}"),
            )
        }
    };
    Verdict {
        outcome,
        exit_code: match outcome {
            VerdictOutcome::Pass => 0,
            VerdictOutcome::Regression => 1,
            VerdictOutcome::Inconclusive => 2,
        },
        summary,
        regressions,
        improved: count(CellOutcome::Improved),
        stable: count(CellOutcome::Stable),
        both_fail: count(CellOutcome::BothFail),
        inconclusive,
    }
}
pub fn analyze(value: Value) -> Result<Report> {
    let e: Experiment = serde_json::from_value(value)?;
    validate_text(&e)?;
    validate_policy(&e.policy)?;
    validate_budgets(&e.budgets)?;
    ensure!(e.trials.len() <= 1440, "Too many trials");
    ensure!(
        (1..=30).contains(&e.planned_repetitions),
        "Planned repetitions must be 1–30"
    );
    ensure!(
        e.policy.min_valid_trials <= e.planned_repetitions,
        "The policy requires {} valid trials but only {} repetitions were planned",
        e.policy.min_valid_trials,
        e.planned_repetitions
    );
    let mut identities = BTreeSet::new();
    for t in &e.trials {
        ensure!(
            t.requests.is_none_or(|n| n <= 9_007_199_254_740_991),
            "Request count exceeds the portable JSON safe integer range"
        );
        ensure!(
            e.budgets.iter().any(|b| b.id == t.budget_id) && (1..=30).contains(&t.repetition),
            "Unknown budget or invalid repetition"
        );
        ensure!(
            t.repetition <= e.planned_repetitions,
            "Trial repetition {} exceeds the {} planned repetitions",
            t.repetition,
            e.planned_repetitions
        );
        ensure!(
            identities.insert((&t.variant, &t.budget_id, t.repetition)),
            "Duplicate variant/budget/repetition"
        );
        for r in [&t.target_resources, &t.generator_resources]
            .into_iter()
            .flatten()
        {
            ensure!(
                r.samples <= 4000
                    && utf16_len(&r.source) <= 64
                    && utf16_len(&r.phase) <= 32
                    && [&r.first_read, &r.last_read]
                        .into_iter()
                        .flatten()
                        .all(|s| utf16_len(s) <= 64)
                    && [
                        r.peak_working_set_mi_b,
                        r.cpu_seconds,
                        r.cpu_utilization,
                        r.throttled_seconds
                    ]
                    .into_iter()
                    .flatten()
                    .all(|v| v.is_finite() && v >= 0.)
                    && [r.periods, r.throttled_periods]
                        .into_iter()
                        .flatten()
                        .all(|n| n <= 9_007_199_254_740_991),
                "Resource samples must be bounded, finite and non-negative"
            );
        }
        ensure!(
            t.p95_ms.is_none_or(|v| v.is_finite() && v >= 0.)
                && t.peak_memory_mi_b.is_none_or(|v| v.is_finite() && v >= 0.)
                && t.error_rate
                    .is_none_or(|v| v.is_finite() && (0.0..=1.0).contains(&v)),
            "Metrics must be finite and in range"
        );
    }
    let cells: Vec<Cell>=e.budgets.iter().map(|budget|{let for_variant=|v:Variant|group(e.trials.iter().filter(|t|t.budget_id==budget.id&&t.variant==v).map(|t|evaluate(t,&e.policy)).collect(),&e.policy,e.planned_repetitions);let baseline=for_variant(Variant::Baseline);let candidate=for_variant(Variant::Candidate);let(outcome,title,explanation)=match(baseline.outcome,candidate.outcome){
 (GroupOutcome::Pass,GroupOutcome::Fail)=>(CellOutcome::Regression,"The candidate fails this tested budget.","The baseline passed the declared repetition policy; the candidate did not. Inspect individual trials and termination evidence before changing deployment limits."),
 (GroupOutcome::Fail,GroupOutcome::Pass)=>(CellOutcome::Improved,"The candidate passes where the baseline failed.","Only the candidate passed the declared policy at this tested budget and workload."),
 (GroupOutcome::Pass,GroupOutcome::Pass)=>(CellOutcome::Stable,"Both versions pass this tested budget.","Both met the configured policy. This does not prove statistical equivalence or production capacity."),
 (GroupOutcome::Fail,GroupOutcome::Fail)=>(CellOutcome::BothFail,"Both versions fail this tested budget.","The baseline already failed. These observations do not establish a newly introduced failure."),
 _=>(CellOutcome::Inconclusive,"There is not enough valid evidence.","One or both versions lack the required number of valid repetitions. Missing metrics, unknown limits, or generator issues cannot silently pass.")};Cell{budget:budget.clone(),baseline,candidate,outcome,title:title.into(),explanation:explanation.into()}}).collect();
    let mut warnings=vec!["Results apply only to the recorded workload, host, and tested limits. They are not a production sizing recommendation.".into(),"Median of per-trial p95 values is not a pooled request percentile. Sampled memory can miss short peaks; no time-savings or statistical-significance claim is made.".into(),"Imported evidence assertions are supplied by the capture producer; the analyzer cannot independently verify past enforcement or host interference.".into()];
    if e.source.contains("illustrative") {
        warnings.insert(0,"Illustrative sample, not benchmark measurements. No Docker experiment was run to create this sample.".into());
    }
    let verdict = verdict(&cells, e.completion);
    Ok(Report {
        schema_version: ReportVersion,
        product: "ResourceFitLens".into(),
        experiment: e,
        cells,
        verdict,
        warnings,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    fn p() -> Policy {
        Policy {
            min_valid_trials: 1,
            allowed_failures: 0,
            p95_max_ms: 300.,
            error_rate_max: 0.01,
        }
    }
    fn t() -> Trial {
        Trial {
            variant: Variant::Candidate,
            budget_id: "small".into(),
            repetition: 1,
            requests: Some(100),
            p95_ms: Some(50.),
            error_rate: Some(0.),
            peak_memory_mi_b: None,
            oom_killed: Some(false),
            exit_code: Some(0),
            limits_verified: true,
            generator_healthy: Some(true),
            error: None,
            evidence: "fixture".into(),
            target_resources: None,
            generator_resources: None,
        }
    }
    #[test]
    fn missing_data_cannot_pass() {
        let mut t = t();
        t.p95_ms = None;
        assert!(!evaluate(&t, &p()).valid);
        t.p95_ms = Some(10.);
        t.requests = Some(0);
        assert!(!evaluate(&t, &p()).valid);
    }
    #[test]
    fn exit_137_does_not_prove_oom() {
        let mut t = t();
        t.exit_code = Some(137);
        assert_eq!(evaluate(&t, &p()).outcome, TrialOutcome::TargetFailed);
        t.oom_killed = Some(true);
        assert_eq!(evaluate(&t, &p()).outcome, TrialOutcome::Oom);
    }
    #[test]
    fn enforcement_and_generator_are_required() {
        let mut t = t();
        t.limits_verified = false;
        assert!(!evaluate(&t, &p()).valid);
        t.limits_verified = true;
        t.generator_healthy = None;
        assert!(!evaluate(&t, &p()).valid);
    }
    #[test]
    fn terminal_target_failure_outranks_generator_health() {
        let mut t = t();
        t.generator_healthy = Some(false);
        t.exit_code = Some(1);
        assert_eq!(evaluate(&t, &p()).outcome, TrialOutcome::TargetFailed);
        t.generator_healthy = None;
        t.oom_killed = Some(true);
        assert_eq!(evaluate(&t, &p()).outcome, TrialOutcome::Oom);
        // A healthy-looking exit with an unhealthy generator still proves nothing.
        t.oom_killed = Some(false);
        t.exit_code = Some(0);
        t.generator_healthy = Some(false);
        assert_eq!(evaluate(&t, &p()).outcome, TrialOutcome::Inconclusive);
    }
    #[test]
    fn median_is_not_mean() {
        let p = p();
        let ts = [10., 20., 300.]
            .into_iter()
            .map(|n| {
                let mut t = t();
                t.p95_ms = Some(n);
                evaluate(&t, &p)
            })
            .collect();
        assert_eq!(group(ts, &p, 3).median_trial_p95_ms, Some(20.));
    }
    #[test]
    fn large_finite_latencies_keep_finite_even_and_odd_medians() {
        let mut policy = p();
        policy.p95_max_ms = 1.7e308;
        for values in [
            vec![1e308],
            vec![1e308, 1.6e308],
            vec![1e308, 1e308, 1.6e308],
        ] {
            let mut trial = t();
            let trials = values
                .iter()
                .map(|value| {
                    trial.p95_ms = Some(*value);
                    evaluate(&trial, &policy)
                })
                .collect();
            let median = group(trials, &policy, values.len())
                .median_trial_p95_ms
                .unwrap();
            assert!(median.is_finite());
            assert_eq!(median, if values.len() == 2 { 1.3e308 } else { 1e308 });
        }
    }
    #[test]
    fn min_valid_trials_is_enforced() {
        let mut p = p();
        p.min_valid_trials = 3;
        assert_eq!(
            group(vec![evaluate(&t(), &p)], &p, 1).outcome,
            GroupOutcome::Inconclusive
        );
    }
    #[test]
    fn invalid_policy_is_rejected() {
        let mut p = p();
        p.allowed_failures = 1;
        assert!(validate_policy(&p).is_err());
    }
    #[test]
    fn both_fail_is_not_a_new_regression() {
        let mut e: Experiment =
            serde_json::from_str(include_str!("../../../fixtures/illustrative.json")).unwrap();
        e.policy.min_valid_trials = 1;
        for t in &mut e.trials {
            t.p95_ms = Some(999.);
            t.oom_killed = Some(false);
            t.error = None;
            t.generator_healthy = Some(true);
            t.limits_verified = true;
        }
        let r = analyze(serde_json::to_value(e).unwrap()).unwrap();
        assert!(r.cells.iter().all(|c| c.outcome == CellOutcome::BothFail));
    }
    fn illustrative() -> Value {
        serde_json::from_str(include_str!("../../../fixtures/illustrative.json")).unwrap()
    }
    #[test]
    fn experiment_reader_rejects_versions_unknown_fields_and_enums() {
        let mut version = illustrative();
        version["schemaVersion"] = 2.into();
        let error = analyze(version).unwrap_err().to_string();
        assert!(
            error.contains("unsupported experiment schema version 2"),
            "{error}"
        );
        let mut unknown = illustrative();
        unknown["trials"][0]["cpuSeconds"] = 1.into();
        assert!(analyze(unknown).is_err());
        let mut variant = illustrative();
        variant["trials"][0]["variant"] = "canary".into();
        assert!(analyze(variant).is_err());
    }
    #[test]
    fn unsafe_json_request_count_is_rejected() {
        let mut value = illustrative();
        value["trials"][0]["requests"] = serde_json::json!(9_007_199_254_740_992_u64);
        assert!(
            analyze(value)
                .unwrap_err()
                .to_string()
                .contains("safe integer")
        );
    }
    #[test]
    fn report_round_trips_with_its_version() {
        let value = serde_json::to_value(analyze(illustrative()).unwrap()).unwrap();
        assert_eq!(value["schemaVersion"], 1);
        assert_eq!(value["cells"][0]["outcome"], "regression");
        assert!(serde_json::from_value::<Report>(value.clone()).is_ok());
        let mut other = value;
        other["schemaVersion"] = 2.into();
        assert!(serde_json::from_value::<Report>(other).is_err());
    }
    fn fixture() -> Value {
        serde_json::from_str(include_str!("../../../fixtures/illustrative.json")).unwrap()
    }
    #[test]
    fn oversized_imported_text_is_rejected_by_field() {
        let mut name = fixture();
        name["name"] = "x".repeat(TEXT_MAX + 1).into();
        let error = analyze(name).unwrap_err().to_string();
        assert!(error.contains("`name` exceeds 1024"), "{error}");
        let mut evidence = fixture();
        evidence["trials"][0]["evidence"] = "𝒳".repeat(EVIDENCE_MAX / 2 + 1).into();
        assert!(
            analyze(evidence).is_err(),
            "UTF-16 length, not chars, is bounded"
        );
        let mut error = fixture();
        error["trials"][0]["error"] = "e".repeat(ERROR_MAX + 1).into();
        assert!(analyze(error).is_err());
        let mut fits = fixture();
        fits["name"] = "x".repeat(TEXT_MAX).into();
        assert!(analyze(fits).is_ok());
    }
    #[test]
    fn schema_uses_the_enforced_bounds() {
        let schema = serde_json::to_value(schemars::schema_for!(Experiment)).unwrap();
        assert_eq!(schema["properties"]["name"]["maxLength"], TEXT_MAX);
        let trial = &schema["$defs"]["Trial"]["properties"];
        assert_eq!(trial["evidence"]["maxLength"], EVIDENCE_MAX);
        assert_eq!(trial["error"]["maxLength"], ERROR_MAX);
    }
    /// One budget, `planned` repetitions; `trials` lists (variant, repetition, p95) and the
    /// remaining fields are a healthy measured trial.
    fn experiment(
        planned: usize,
        min: usize,
        allowed: usize,
        trials: &[(Variant, usize, f64)],
    ) -> Value {
        let mut e: Experiment = serde_json::from_value(fixture()).unwrap();
        e.planned_repetitions = planned;
        e.policy.min_valid_trials = min;
        e.policy.allowed_failures = allowed;
        e.budgets.truncate(1);
        let budget = e.budgets[0].id.clone();
        e.trials = trials
            .iter()
            .map(|&(variant, repetition, p95)| Trial {
                variant,
                budget_id: budget.clone(),
                repetition,
                p95_ms: Some(p95),
                ..t()
            })
            .collect();
        serde_json::to_value(e).unwrap()
    }
    fn both(reps: usize, baseline: f64, candidate: f64) -> Vec<(Variant, usize, f64)> {
        (1..=reps)
            .flat_map(|r| {
                [
                    (Variant::Baseline, r, baseline),
                    (Variant::Candidate, r, candidate),
                ]
            })
            .collect()
    }
    #[test]
    fn a_partial_run_cannot_pass_or_regress() {
        // Five planned, three recorded: enough for the policy, but the run is incomplete.
        let r = analyze(experiment(5, 3, 0, &both(3, 50., 50.))).unwrap();
        let cell = &r.cells[0];
        assert_eq!(cell.baseline.outcome, GroupOutcome::Inconclusive);
        assert!(
            cell.baseline.reason.contains("3 of 5 planned"),
            "{}",
            cell.baseline.reason
        );
        assert_eq!(cell.outcome, CellOutcome::Inconclusive);
        assert_eq!(
            (r.verdict.outcome, r.verdict.exit_code),
            (VerdictOutcome::Inconclusive, 2)
        );
        // Already-failing candidate trials still do not attribute a regression.
        let failing = analyze(experiment(5, 3, 0, &both(3, 50., 900.))).unwrap();
        assert_eq!(failing.cells[0].outcome, CellOutcome::Inconclusive);
        assert_eq!(failing.verdict.regressions, 0);
    }
    #[test]
    fn a_cancelled_or_failed_capture_is_never_a_pass() {
        for completion in [Completion::Cancelled, Completion::Failed] {
            let mut value = experiment(3, 3, 0, &both(3, 50., 50.));
            value["completion"] = serde_json::to_value(completion).unwrap();
            let r = analyze(value).unwrap();
            assert_eq!(
                r.cells[0].outcome,
                CellOutcome::Stable,
                "cells keep their evidence"
            );
            assert_eq!(r.verdict.outcome, VerdictOutcome::Inconclusive);
            assert_eq!(r.verdict.exit_code, 2);
        }
        let mut unknown = experiment(3, 3, 0, &both(3, 50., 50.));
        unknown["completion"] = "partial".into();
        assert!(analyze(unknown).is_err());
    }
    #[test]
    fn thresholds_are_inclusive_and_strictly_exceeded_to_fail() {
        let p = p();
        let mut at = t();
        at.p95_ms = Some(p.p95_max_ms);
        at.error_rate = Some(p.error_rate_max);
        assert_eq!(evaluate(&at, &p).outcome, TrialOutcome::Pass);
        let mut over = at.clone();
        over.p95_ms = Some(p.p95_max_ms + 0.001);
        assert_eq!(evaluate(&over, &p).outcome, TrialOutcome::ThresholdFailed);
        let mut errors = at;
        errors.error_rate = Some(p.error_rate_max + 0.0001);
        assert_eq!(evaluate(&errors, &p).outcome, TrialOutcome::ThresholdFailed);
    }
    #[test]
    fn allowed_failures_and_minimum_valid_trials_are_exact_boundaries() {
        // 3 planned, 1 allowed failure: one failing repetition passes, two fail the group.
        let one = [
            (Variant::Candidate, 1, 900.),
            (Variant::Candidate, 2, 50.),
            (Variant::Candidate, 3, 50.),
        ];
        let mut trials: Vec<_> = (1..=3).map(|r| (Variant::Baseline, r, 50.)).collect();
        trials.extend(one);
        let pass = analyze(experiment(3, 3, 1, &trials)).unwrap();
        assert_eq!(pass.cells[0].candidate.outcome, GroupOutcome::Pass);
        assert_eq!(pass.cells[0].candidate.failed_trials, 1);
        trials[4].2 = 900.;
        let fail = analyze(experiment(3, 3, 1, &trials)).unwrap();
        assert_eq!(fail.cells[0].candidate.outcome, GroupOutcome::Fail);
        assert_eq!(fail.cells[0].outcome, CellOutcome::Regression);
        assert_eq!(
            (fail.verdict.outcome, fail.verdict.exit_code),
            (VerdictOutcome::Regression, 1)
        );
        // Exactly the minimum of valid trials decides; one invalid trial below it does not.
        let mut short = experiment(3, 3, 0, &both(3, 50., 50.));
        short["trials"][1]["requests"] = 0.into();
        let r = analyze(short).unwrap();
        assert_eq!(r.cells[0].candidate.outcome, GroupOutcome::Inconclusive);
        assert!(
            r.cells[0]
                .candidate
                .reason
                .contains("2 of 3 trials are valid")
        );
    }
    #[test]
    fn empty_zero_request_and_missing_metric_trials_never_count() {
        let mut empty = experiment(1, 1, 0, &[(Variant::Baseline, 1, 50.)]);
        assert_eq!(
            analyze(empty.clone()).unwrap().cells[0]
                .candidate
                .recorded_trials,
            0
        );
        assert_eq!(analyze(empty.clone()).unwrap().verdict.exit_code, 2);
        empty["trials"] = serde_json::json!([]);
        assert_eq!(analyze(empty).unwrap().verdict.inconclusive, 1);
        let mut zero = experiment(1, 1, 0, &both(1, 50., 50.));
        zero["trials"][1]["requests"] = 0.into();
        zero["trials"][1]["p95Ms"] = Value::Null;
        let r = analyze(zero).unwrap();
        assert_eq!(
            r.cells[0].candidate.trials[0].outcome,
            TrialOutcome::Inconclusive
        );
        assert_eq!(r.cells[0].candidate.median_trial_p95_ms, None);
    }
    #[test]
    fn duplicate_out_of_plan_and_unsatisfiable_inputs_are_rejected() {
        let mut duplicate = experiment(3, 1, 0, &both(1, 50., 50.));
        let copy = duplicate["trials"][0].clone();
        duplicate["trials"].as_array_mut().unwrap().push(copy);
        assert!(
            analyze(duplicate)
                .unwrap_err()
                .to_string()
                .contains("Duplicate")
        );
        let beyond = experiment(2, 1, 0, &[(Variant::Baseline, 3, 50.)]);
        assert!(
            analyze(beyond)
                .unwrap_err()
                .to_string()
                .contains("exceeds the 2 planned")
        );
        let unsatisfiable = experiment(2, 3, 0, &[]);
        assert!(
            analyze(unsatisfiable)
                .unwrap_err()
                .to_string()
                .contains("only 2 repetitions")
        );
        let mut missing = experiment(1, 1, 0, &[]);
        missing
            .as_object_mut()
            .unwrap()
            .remove("plannedRepetitions");
        assert!(analyze(missing).is_err());
        // JSON numbers beyond f64 cannot become infinite metrics.
        let text = experiment(1, 1, 0, &both(1, 50., 50.))
            .to_string()
            .replacen("\"p95Ms\":50.0", "\"p95Ms\":1e999", 1);
        assert!(serde_json::from_str::<Value>(&text).is_err());
    }
    #[test]
    fn inconclusive_wins_over_regression_and_both_fail_is_not_new() {
        let mut e: Experiment = serde_json::from_value(fixture()).unwrap();
        e.budgets.truncate(2);
        let (a, b) = (e.budgets[0].id.clone(), e.budgets[1].id.clone());
        e.policy.min_valid_trials = 1;
        e.planned_repetitions = 1;
        let trial = |variant, budget: &str, p95| Trial {
            variant,
            budget_id: budget.into(),
            p95_ms: Some(p95),
            ..t()
        };
        e.trials = vec![
            trial(Variant::Baseline, &a, 50.),
            trial(Variant::Candidate, &a, 900.),
            trial(Variant::Baseline, &b, 50.),
        ];
        let r = analyze(serde_json::to_value(&e).unwrap()).unwrap();
        assert_eq!((r.verdict.regressions, r.verdict.inconclusive), (1, 1));
        assert_eq!(
            (r.verdict.outcome, r.verdict.exit_code),
            (VerdictOutcome::Inconclusive, 2)
        );
        assert!(r.verdict.summary.contains("also regress"));
        e.trials = vec![
            trial(Variant::Baseline, &a, 900.),
            trial(Variant::Candidate, &a, 900.),
            trial(Variant::Baseline, &b, 50.),
            trial(Variant::Candidate, &b, 50.),
        ];
        let r = analyze(serde_json::to_value(&e).unwrap()).unwrap();
        assert_eq!(r.cells[0].outcome, CellOutcome::BothFail);
        assert_eq!(
            (r.verdict.outcome, r.verdict.exit_code),
            (VerdictOutcome::Pass, 0)
        );
        assert!(r.verdict.summary.contains("not a new regression"));
    }
    proptest::proptest! {
        // Whatever the trial outcomes, the verdict agrees with the cells and a regression
        // needs two complete groups that each satisfy the minimum of valid trials.
        #[test]
        fn verdicts_follow_the_cells(
            planned in 1usize..5,
            min_offset in 0usize..4,
            allowed in 0usize..3,
            outcomes in proptest::collection::vec((0u8..4, proptest::bool::ANY), 0..10),
        ) {
            let min = planned.saturating_sub(min_offset).max(1);
            let allowed = allowed.min(min - 1);
            let (mut trials, mut kinds) = (Vec::new(), Vec::new());
            for (i, &(kind, candidate)) in outcomes.iter().enumerate() {
                let variant = if candidate { Variant::Candidate } else { Variant::Baseline };
                let repetition = i / 2 + 1;
                if repetition > planned
                    || trials.iter().any(|&(v, r, _)| v == variant && r == repetition)
                {
                    continue;
                }
                trials.push((variant, repetition, [50., 900., 50., 50.][kind as usize]));
                kinds.push(kind);
            }
            let mut value = experiment(planned, min, allowed, &trials);
            for (i, kind) in kinds.into_iter().enumerate() {
                // 0 pass, 1 threshold failure, 2 unverified limits, 3 OOM.
                if kind == 2 {
                    value["trials"][i]["limitsVerified"] = false.into();
                }
                if kind == 3 {
                    value["trials"][i]["oomKilled"] = true.into();
                }
            }
            let r = analyze(value).unwrap();
            for c in &r.cells {
                for g in [&c.baseline, &c.candidate] {
                    if g.recorded_trials < planned || g.valid_trials < min {
                        proptest::prop_assert_eq!(g.outcome, GroupOutcome::Inconclusive);
                    }
                }
                if c.outcome == CellOutcome::Regression {
                    proptest::prop_assert_eq!(c.baseline.outcome, GroupOutcome::Pass);
                    proptest::prop_assert_eq!(c.candidate.outcome, GroupOutcome::Fail);
                }
            }
            let expected = if r.cells.iter().any(|c| c.outcome == CellOutcome::Inconclusive) { 2 }
                else if r.cells.iter().any(|c| c.outcome == CellOutcome::Regression) { 1 } else { 0 };
            proptest::prop_assert_eq!(r.verdict.exit_code, expected);
        }
    }
    fn leaf() -> impl proptest::strategy::Strategy<Value = Value> {
        use proptest::prelude::*;
        prop_oneof![
            Just(Value::Null),
            any::<bool>().prop_map(Value::from),
            any::<i64>().prop_map(Value::from),
            any::<f64>().prop_map(Value::from),
            ".{0,24}".prop_map(Value::from),
            proptest::collection::vec(any::<u8>().prop_map(Value::from), 0..4)
                .prop_map(Value::Array),
        ]
    }
    proptest::proptest! {
        // Imported bundles are untrusted: any single-field mutation either fails with an error
        // or yields a report whose decisions cover every budget and whose text fits the contract.
        #[test]
        fn mutated_bundles_never_panic_or_escape_bounds(
            trial in 0usize..8,
            field in proptest::sample::select(vec![
                "variant", "budgetId", "repetition", "requests", "p95Ms", "errorRate",
                "peakMemoryMiB", "oomKilled", "exitCode", "limitsVerified", "generatorHealthy",
                "error", "evidence", "unexpected",
            ]),
            value in leaf(),
            top in proptest::sample::select(vec!["name", "host", "policy", "budgets", "schemaVersion"]),
            top_value in leaf(),
        ) {
            let mut bundle = fixture();
            let count = bundle["trials"].as_array().unwrap().len();
            bundle["trials"][trial % count][field] = value;
            bundle[top] = top_value;
            if let Ok(report) = analyze(bundle) {
                proptest::prop_assert!(validate_text(&report.experiment).is_ok());
                proptest::prop_assert_eq!(report.cells.len(), report.experiment.budgets.len());
            }
        }
    }
}
