//! Short answers for coding agents, shared by `compare --brief` and the MCP server. They are
//! computed from the same report as every other output and never decide anything themselves.
use crate::{
    model::{
        Cell, CellOutcome, Completion, Group, GroupOutcome, Policy, Report, TrialOutcome, Variant,
        VerdictOutcome,
    },
    runner::{self, Plan},
    workload,
};
use anyhow::{Result, ensure};
use schemars::JsonSchema;
use serde::Serialize;
use serde_json::Value;

/// Fewer measured seconds than this often yield under two resource samples of the load
/// generator, which makes a trial inconclusive.
const STEADY_SECONDS: u64 = 6;
const TEXT_MAX: usize = 300;

/// Removes Rust number formats such as `uint` or `double` from a schema. They are not part of
/// JSON Schema, and MCP clients that validate answers warn about each one.
pub fn standard_formats(schema: &mut Value) {
    match schema {
        Value::Object(map) => {
            // Only the keyword: a property that is called `format` has a schema as its value.
            if map.get("format").is_some_and(Value::is_string) {
                map.remove("format");
            }
            // An optional argument is left out; `null` is not a value of its type.
            if map.get("default").is_some_and(Value::is_null) {
                map.remove("default");
            }
            split_nullable(map);
            map.values_mut().for_each(standard_formats);
        }
        Value::Array(items) => items.iter_mut().for_each(standard_formats),
        _ => {}
    }
}
/// Rewrites `"type": ["string", "null"]` as two branches with one type each: some clients
/// cannot read a list of types.
fn split_nullable(schema: &mut serde_json::Map<String, Value>) {
    let Some(types) = schema.get("type").and_then(Value::as_array) else {
        return;
    };
    let [kind, null] = types.as_slice() else {
        return;
    };
    if null != "null" {
        return;
    }
    let mut value = serde_json::Map::from_iter([("type".to_owned(), kind.clone())]);
    schema.remove("type");
    // Limits such as `minimum` belong to the branch that has the type.
    for key in schema.keys().cloned().collect::<Vec<_>>() {
        if !matches!(key.as_str(), "description" | "title" | "default") {
            value.extend(schema.remove(&key).map(|limit| (key, limit)));
        }
    }
    schema.insert(
        "anyOf".to_owned(),
        serde_json::json!([value, { "type": "null" }]),
    );
}

/// Display-safe text with a length limit; a shortened value ends in `…`.
pub fn clip(text: &str) -> String {
    let text = crate::safe(text);
    if text.chars().count() <= TEXT_MAX {
        return text;
    }
    text.chars().take(TEXT_MAX - 1).collect::<String>() + "…"
}

/// What one release did at one budget.
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub outcome: GroupOutcome,
    /// Why the repetition policy produced this outcome.
    pub reason: String,
    pub planned_trials: usize,
    /// Trials with usable evidence. Only these count.
    pub valid_trials: usize,
    pub failed_trials: usize,
    pub oom_kills: usize,
    /// Trials in which the service exited unsuccessfully without a recorded OOM kill.
    pub failed_exits: usize,
    pub median_p95_ms: Option<f64>,
    pub max_error_rate: Option<f64>,
    /// Largest sampled memory in any trial. Short peaks can be missed.
    pub peak_memory_mi_b: Option<f64>,
}
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct BudgetResult {
    pub budget: String,
    pub memory_mi_b: u64,
    pub cpu: f64,
    pub outcome: CellOutcome,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub title: Option<String>,
    /// Left out, like `candidate`, when the outcome is stable and every trial of both releases
    /// passed. Request the budget to see it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Release")]
    pub baseline: Option<Release>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Release")]
    pub candidate: Option<Release>,
    /// Median p95 of the baseline, only without `baseline`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "f64")]
    pub baseline_p95_ms: Option<f64>,
    /// Median p95 of the candidate, only without `candidate`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "f64")]
    pub candidate_p95_ms: Option<f64>,
}
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TrialResult {
    pub release: Variant,
    pub repetition: usize,
    pub outcome: TrialOutcome,
    pub reason: String,
    pub requests: Option<u64>,
    pub p95_ms: Option<f64>,
    pub error_rate: Option<f64>,
    pub peak_memory_mi_b: Option<f64>,
    pub oom_killed: Option<bool>,
    pub exit_code: Option<i32>,
    /// Setup or collection failure, shortened.
    pub error: Option<String>,
}
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Brief {
    /// pass, regression or inconclusive. Inconclusive is not a pass.
    pub verdict: VerdictOutcome,
    pub summary: String,
    pub completion: Completion,
    pub name: String,
    /// Who or what produced the evidence. An illustrative sample is not a measurement.
    pub source: String,
    pub baseline: String,
    pub candidate: String,
    pub workload: String,
    pub host: String,
    pub policy: Policy,
    /// Every tested budget, regressions first.
    pub budgets: Vec<BudgetResult>,
    /// Single trials, only for a requested budget.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Vec<TrialResult>")]
    pub trials: Option<Vec<TrialResult>>,
    /// Limits of this evidence that belong in any conclusion.
    pub limits: Vec<String>,
}
fn release(group: &Group) -> Release {
    let trials = || group.trials.iter().map(|t| &t.trial);
    let largest = |values: &mut dyn Iterator<Item = f64>| values.reduce(f64::max);
    Release {
        outcome: group.outcome,
        reason: group.reason.clone(),
        planned_trials: group.planned_trials,
        valid_trials: group.valid_trials,
        failed_trials: group.failed_trials,
        oom_kills: trials().filter(|t| t.oom_killed == Some(true)).count(),
        failed_exits: trials()
            .filter(|t| t.oom_killed != Some(true) && t.exit_code.is_some_and(|code| code != 0))
            .count(),
        median_p95_ms: group.median_trial_p95_ms,
        max_error_rate: largest(&mut trials().filter_map(|t| t.error_rate)),
        peak_memory_mi_b: largest(&mut trials().filter_map(|t| t.peak_memory_mi_b)),
    }
}
/// A stable budget can still contain failed, killed or unusable trials if the policy allows
/// them. Only one without any is safe to shorten.
fn nothing_to_explain(cell: &Cell) -> bool {
    let clean = |g: &Group| g.trials.iter().all(|t| t.outcome == TrialOutcome::Pass);
    cell.outcome == CellOutcome::Stable && clean(&cell.baseline) && clean(&cell.candidate)
}
/// Shortens a report. With `budget`, only that budget is shown, together with its trials.
pub fn brief(report: &Report, budget: Option<&str>) -> Result<Brief> {
    let e = &report.experiment;
    if let Some(id) = budget {
        ensure!(
            report.cells.iter().any(|c| c.budget.id == id),
            "This evidence has no budget \"{}\". It has: {}",
            clip(id),
            clip(
                &e.budgets
                    .iter()
                    .map(|b| b.id.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        );
    }
    let mut cells: Vec<_> = report
        .cells
        .iter()
        .filter(|c| budget.is_none_or(|id| c.budget.id == id))
        .collect();
    let trials = budget.map(|_| {
        cells
            .iter()
            .flat_map(|c| c.baseline.trials.iter().chain(&c.candidate.trials))
            .map(|t| TrialResult {
                release: t.trial.variant,
                repetition: t.trial.repetition,
                outcome: t.outcome,
                reason: t.reason.clone(),
                requests: t.trial.requests,
                p95_ms: t.trial.p95_ms,
                error_rate: t.trial.error_rate,
                peak_memory_mi_b: t.trial.peak_memory_mi_b,
                oom_killed: t.trial.oom_killed,
                exit_code: t.trial.exit_code,
                error: t.trial.error.as_deref().map(clip),
            })
            .collect()
    });
    cells.sort_by_key(|c| c.outcome != CellOutcome::Regression);
    Ok(Brief {
        verdict: report.verdict.outcome,
        summary: report.verdict.summary.clone(),
        completion: e.completion,
        name: clip(&e.name),
        source: clip(&e.source),
        baseline: clip(&e.baseline),
        candidate: clip(&e.candidate),
        workload: clip(&e.workload),
        host: clip(&e.host),
        policy: e.policy.clone(),
        budgets: cells
            .into_iter()
            .map(|c| {
                let short = budget.is_none() && nothing_to_explain(c);
                let p95 = |g: &Group| g.median_trial_p95_ms.filter(|_| short);
                BudgetResult {
                    budget: clip(&c.budget.id),
                    memory_mi_b: c.budget.memory_mi_b,
                    cpu: c.budget.cpu,
                    outcome: c.outcome,
                    title: (!short).then(|| c.title.clone()),
                    baseline: (!short).then(|| release(&c.baseline)),
                    candidate: (!short).then(|| release(&c.candidate)),
                    baseline_p95_ms: p95(&c.baseline),
                    candidate_p95_ms: p95(&c.candidate),
                }
            })
            .collect(),
        trials,
        limits: report.warnings.clone(),
    })
}

#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ScriptCheck {
    pub name: String,
    pub sha256: String,
    pub imports: Vec<String>,
    pub setup: bool,
    pub teardown: bool,
}
/// A plan that passed every check that needs no Docker engine.
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PlanCheck {
    pub name: String,
    pub baseline: String,
    pub candidate: String,
    pub trials: u64,
    /// Load time of all trials together. Starting and removing containers comes on top.
    pub load_seconds: u64,
    pub scheduled_iterations: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "ScriptCheck")]
    pub script: Option<ScriptCheck>,
    /// Settings that are valid but can make the result useless.
    pub advice: Vec<String>,
    pub not_checked: String,
    pub next_step: String,
}
/// Validates a plan the way `run` does before it contacts Docker.
pub fn check(plan: &Plan) -> Result<PlanCheck> {
    runner::validate(plan)?;
    let trials = plan.budgets.len() as u64 * plan.repetitions as u64 * 2;
    let load_seconds = trials * (plan.duration_seconds + plan.warmup_seconds);
    let mut advice = vec![];
    if plan.duration_seconds < STEADY_SECONDS {
        advice.push(format!(
            "durationSeconds is {}. Docker reports about one resource sample per second, and a trial with fewer than two is inconclusive. Use {STEADY_SECONDS} or more.",
            plan.duration_seconds
        ));
    }
    if plan.repetitions == plan.policy.min_valid_trials {
        advice.push(
            "repetitions equals minValidTrials, so a single unusable trial makes its budget inconclusive."
                .into(),
        );
    }
    if plan.baseline == plan.candidate {
        advice
            .push("baseline and candidate are the same image, so this can only show noise.".into());
    }
    Ok(PlanCheck {
        name: clip(&plan.name),
        baseline: clip(&plan.baseline),
        candidate: clip(&plan.candidate),
        trials,
        load_seconds,
        scheduled_iterations: load_seconds * u64::from(plan.requests_per_second),
        script: plan.script.as_ref().map(|s: &workload::Script| ScriptCheck {
            name: clip(&s.name),
            sha256: s.sha256.clone(),
            imports: s.imports.iter().map(|i| clip(i)).collect(),
            setup: s.has_setup,
            teardown: s.has_teardown,
        }),
        advice,
        not_checked: "Docker was not contacted. Whether the images exist locally, start and answer on healthPath is not known.".into(),
        next_step: "Show the plan to the user. A run starts containers from both images, so use `resourcefitlens run <plan> --output <new file> --trust` only after they agreed to this plan.".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn evidence() -> Value {
        serde_json::from_str(include_str!("../../../fixtures/illustrative.json")).unwrap()
    }
    #[test]
    fn a_brief_repeats_the_decisions_of_the_report() {
        let report = crate::model::analyze(evidence()).unwrap();
        let brief = brief(&report, None).unwrap();
        assert_eq!(brief.verdict, report.verdict.outcome);
        assert_eq!(brief.budgets.len(), report.cells.len());
        assert_eq!(brief.budgets[0].outcome, CellOutcome::Regression);
        assert!(brief.limits[0].contains("not benchmark measurements"));
        for shown in &brief.budgets {
            let cell = report
                .cells
                .iter()
                .find(|c| c.budget.id == shown.budget)
                .unwrap();
            assert_eq!(shown.outcome, cell.outcome);
            assert_eq!(
                shown.baseline.is_none(),
                cell.outcome == CellOutcome::Stable
            );
            assert_eq!(
                shown.candidate.is_none(),
                cell.outcome == CellOutcome::Stable
            );
            if let Some(candidate) = &shown.candidate {
                assert_eq!(candidate.outcome, cell.candidate.outcome);
                assert_eq!(shown.candidate_p95_ms, None);
            } else {
                assert_eq!(shown.candidate_p95_ms, cell.candidate.median_trial_p95_ms);
                assert_eq!(shown.baseline_p95_ms, cell.baseline.median_trial_p95_ms);
            }
        }
        let short = serde_json::to_string(&brief).unwrap().len();
        assert!(short * 3 < serde_json::to_string(&report).unwrap().len());
    }
    #[test]
    fn a_stable_budget_is_short_only_when_no_trial_failed() {
        let stable = |value: Value, budget: Option<&str>| {
            let report = crate::model::analyze(value).unwrap();
            let shown = brief(&report, budget).unwrap().budgets;
            let mut stable = shown.into_iter().filter(|b| b.budget == "512-1.0");
            stable.next().unwrap()
        };
        assert!(stable(evidence(), None).candidate.is_none());
        assert!(stable(evidence(), Some("512-1.0")).candidate.is_some());

        let mut value = evidence();
        value["policy"]["allowedFailures"] = json!(1);
        let trials = value["trials"].as_array_mut().unwrap();
        let killed = trials
            .iter_mut()
            .find(|t| t["budgetId"] == "512-1.0" && t["variant"] == "candidate")
            .unwrap();
        killed["oomKilled"] = json!(true);
        let shown = stable(value, None);
        assert_eq!(shown.outcome, CellOutcome::Stable);
        assert_eq!(shown.candidate.unwrap().oom_kills, 1);
        assert!(shown.baseline.is_some());
    }
    #[test]
    fn one_budget_shows_its_trials_and_an_unknown_one_names_the_choices() {
        let mut value = evidence();
        let id = value["budgets"][0]["id"].as_str().unwrap().to_owned();
        value["trials"][0]["error"] = json!(format!("\u{202e}{}", "x".repeat(4000)));
        let report = crate::model::analyze(value).unwrap();
        let one = brief(&report, Some(&id)).unwrap();
        assert_eq!(one.budgets.len(), 1);
        let trials = one.trials.unwrap();
        assert_eq!(trials.len(), 6);
        let error = trials[0].error.as_ref().unwrap();
        assert!(error.ends_with('…') && error.chars().count() == TEXT_MAX);
        assert!(!error.contains('\u{202e}'));
        let unknown = brief(&report, Some("nope")).unwrap_err().to_string();
        assert!(unknown.contains(&id), "{unknown}");
    }
    #[test]
    fn plan_checks_count_the_work_and_warn_about_short_trials() {
        let mut plan: Plan =
            serde_json::from_str(include_str!("../../../fixtures/resourcefitlens.plan.json"))
                .unwrap();
        plan.repetitions = 4;
        let good = check(&plan).unwrap();
        assert_eq!((good.trials, good.load_seconds), (8, 96));
        assert!(good.advice.is_empty(), "{:?}", good.advice);
        plan.repetitions = 3;
        plan.duration_seconds = 3;
        plan.candidate = plan.baseline.clone();
        assert_eq!(check(&plan).unwrap().advice.len(), 3);
        plan.port = 0;
        assert!(check(&plan).is_err());
    }
    #[test]
    fn only_the_format_keyword_is_removed_from_schemas() {
        let mut schema = json!({"properties": {"format": {"type": "integer", "format": "uint"}},
            "oneOf": [{"format": "double"}]});
        standard_formats(&mut schema);
        assert_eq!(
            schema,
            json!({"properties": {"format": {"type": "integer"}}, "oneOf": [{}]})
        );
    }
}
