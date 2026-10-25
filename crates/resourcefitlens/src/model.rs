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
    #[schemars(length(min = 1, max = 24))]
    pub budgets: Vec<Budget>,
    #[schemars(length(max = 1440))]
    pub trials: Vec<Trial>,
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
    #[schemars(length(max = 16))]
    pub warnings: Vec<String>,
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
fn evaluate(t: &Trial, p: &Policy) -> EvaluatedTrial {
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
    } else if t.generator_healthy != Some(true) {
        (
            TrialOutcome::Inconclusive,
            "Load-generator health is unavailable or unhealthy.",
            false,
        )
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
fn group(trials: Vec<EvaluatedTrial>, p: &Policy) -> Group {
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
        Some((p95[(p95.len() - 1) / 2] + p95[p95.len() / 2]) / 2.)
    };
    let outcome = if valid_trials < p.min_valid_trials {
        GroupOutcome::Inconclusive
    } else if failed_trials > p.allowed_failures {
        GroupOutcome::Fail
    } else {
        GroupOutcome::Pass
    };
    Group {
        outcome,
        valid_trials,
        failed_trials,
        median_trial_p95_ms,
        trials,
    }
}
pub fn analyze(value: Value) -> Result<Report> {
    let e: Experiment = serde_json::from_value(value)?;
    validate_text(&e)?;
    validate_policy(&e.policy)?;
    validate_budgets(&e.budgets)?;
    ensure!(e.trials.len() <= 1440, "Too many trials");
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
    let cells=e.budgets.iter().map(|budget|{let for_variant=|v:Variant|group(e.trials.iter().filter(|t|t.budget_id==budget.id&&t.variant==v).map(|t|evaluate(t,&e.policy)).collect(),&e.policy);let baseline=for_variant(Variant::Baseline);let candidate=for_variant(Variant::Candidate);let(outcome,title,explanation)=match(baseline.outcome,candidate.outcome){
 (GroupOutcome::Pass,GroupOutcome::Fail)=>(CellOutcome::Regression,"The candidate fails this tested budget.","The baseline passed the declared repetition policy; the candidate did not. Inspect individual trials and termination evidence before changing deployment limits."),
 (GroupOutcome::Fail,GroupOutcome::Pass)=>(CellOutcome::Improved,"The candidate passes where the baseline failed.","Only the candidate passed the declared policy at this tested budget and workload."),
 (GroupOutcome::Pass,GroupOutcome::Pass)=>(CellOutcome::Stable,"Both versions pass this tested budget.","Both met the configured policy. This does not prove statistical equivalence or production capacity."),
 (GroupOutcome::Fail,GroupOutcome::Fail)=>(CellOutcome::BothFail,"Both versions fail this tested budget.","The baseline already failed. These observations do not establish a newly introduced failure."),
 _=>(CellOutcome::Inconclusive,"There is not enough valid evidence.","One or both versions lack the required number of valid repetitions. Missing metrics, unknown limits, or generator issues cannot silently pass.")};Cell{budget:budget.clone(),baseline,candidate,outcome,title:title.into(),explanation:explanation.into()}}).collect();
    let mut warnings=vec!["Results apply only to the recorded workload, host, and tested limits. They are not a production sizing recommendation.".into(),"Median of per-trial p95 values is not a pooled request percentile. Sampled memory can miss short peaks; no time-savings or statistical-significance claim is made.".into(),"Imported evidence assertions are supplied by the capture producer; the analyzer cannot independently verify past enforcement or host interference.".into()];
    if e.source.contains("illustrative") {
        warnings.insert(0,"Illustrative sample, not benchmark measurements. No Docker experiment was run to create this sample.".into());
    }
    Ok(Report {
        schema_version: ReportVersion,
        product: "ResourceFitLens".into(),
        experiment: e,
        cells,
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
        assert_eq!(group(ts, &p).median_trial_p95_ms, Some(20.));
    }
    #[test]
    fn min_valid_trials_is_enforced() {
        let mut p = p();
        p.min_valid_trials = 3;
        assert_eq!(
            group(vec![evaluate(&t(), &p)], &p).outcome,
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
