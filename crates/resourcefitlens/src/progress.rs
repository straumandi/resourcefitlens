//! `run --progress json`: what a run is doing, as one JSON object per line on stderr.
//! Lines report only what happened. They hold no fraction and no estimated end.
use crate::{
    model::{Budget, Completion, Experiment, TrialOutcome, Variant, evaluate},
    privacy::Redactor,
    runner::{self, Event, Stage},
};
use schemars::JsonSchema;
use serde::Serialize;
use std::{
    io::Write,
    sync::{Mutex, PoisonError},
    time::Instant,
};

/// Changes when a line changes in a way that breaks a reader. New fields and events do not.
const SCHEMA_VERSION: u32 = 1;
/// More leftovers than this stay in the ledger and are not listed.
const RESIDUAL_MAX: usize = 256;

/// One line of `resourcefitlens run --progress json`.
#[derive(Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProgressLine {
    /// Milliseconds since the command started.
    pub elapsed_ms: u64,
    #[serde(flatten)]
    pub event: ProgressEvent,
}
#[derive(Debug, Serialize, JsonSchema)]
#[serde(
    tag = "event",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ProgressEvent {
    /// The plan is valid; the engine and the images are checked next.
    Started {
        schema_version: u32,
        /// Planned trials: budgets × repetitions × 2 versions.
        total_trials: usize,
    },
    TrialStarted {
        /// Counts from 1 to `totalTrials`.
        trial: usize,
        total_trials: usize,
        budget: Budget,
        variant: Variant,
        repetition: usize,
    },
    /// The step that begins now. It lasts until the next line.
    Step {
        step: Stage,
        /// Missing before the first trial and during cleanup.
        #[serde(skip_serializing_if = "Option::is_none")]
        trial: Option<usize>,
    },
    TrialFinished {
        trial: usize,
        /// The same outcome as in the report. `invalid` also means cancelled or failed setup.
        outcome: TrialOutcome,
    },
    /// Removal of the run's own containers and network ended.
    CleanupFinished {
        /// Whether nothing remains.
        complete: bool,
        /// Resources that remain, with the reason.
        residual: Vec<String>,
        /// Why cleanup could not finish.
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    /// Always the last line, also when the run never started.
    Finished {
        /// The exit code of the command: 0 pass, 1 regression, 2 inconclusive or an error.
        #[schemars(range(max = 2))]
        exit_code: u8,
        /// How the capture ended. Missing when no experiment was started.
        #[serde(skip_serializing_if = "Option::is_none")]
        completion: Option<Completion>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
}

#[derive(Default)]
struct State {
    trial: usize,
    finished: usize,
    step: Option<Stage>,
    completion: Option<Completion>,
}
/// Turns runner events into lines. `write` receives each finished line, newline included.
pub struct Lines<W: Fn(&str) + Send + Sync> {
    started: Instant,
    total_trials: usize,
    redactor: Redactor,
    state: Mutex<State>,
    write: W,
}
/// Never fails: a reader that closed the pipe must not stop a run before its cleanup.
pub fn stderr(line: &str) {
    let _ = std::io::stderr().lock().write_all(line.as_bytes());
}
impl<W: Fn(&str) + Send + Sync> Lines<W> {
    pub fn new(write: W) -> Self {
        Self {
            started: Instant::now(),
            total_trials: 0,
            redactor: Redactor::from_env(),
            state: Mutex::default(),
            write,
        }
    }
    pub fn start(&mut self, total_trials: usize) {
        self.total_trials = total_trials;
        self.line(ProgressEvent::Started {
            schema_version: SCHEMA_VERSION,
            total_trials,
        });
    }
    pub fn finish(&self, result: &anyhow::Result<u8>) {
        let completion = self.state().completion;
        self.line(ProgressEvent::Finished {
            exit_code: *result.as_ref().unwrap_or(&2),
            completion,
            error: result.as_ref().err().map(runner::diagnostic),
        });
    }
    pub fn apply(&self, event: Event) {
        let mut state = self.state();
        match event {
            // Written to <output>.preflight.json, together with the image identities.
            Event::Pinned(_) => {}
            Event::Trial {
                mut budget,
                variant,
                repetition,
            } => {
                state.trial += 1;
                state.step = None;
                budget.id = self.text(&budget.id);
                self.line(ProgressEvent::TrialStarted {
                    trial: state.trial,
                    total_trials: self.total_trials,
                    budget,
                    variant,
                    repetition,
                });
            }
            Event::Stage(step) => {
                if state.step.replace(step) != Some(step) {
                    self.line(ProgressEvent::Step {
                        step,
                        trial: (state.trial > state.finished).then_some(state.trial),
                    });
                }
            }
            Event::Evidence(experiment) => self.evidence(&mut state, &experiment),
            Event::Cleaned { residual, error } => self.line(ProgressEvent::CleanupFinished {
                complete: residual.is_empty() && error.is_none(),
                residual: residual
                    .iter()
                    .take(RESIDUAL_MAX)
                    .map(|r| self.text(r))
                    .collect(),
                error,
            }),
        }
    }
    /// Evidence arrives more than once per trial; each trial finishes once.
    fn evidence(&self, state: &mut State, experiment: &Experiment) {
        state.completion = Some(experiment.completion);
        for trial in experiment.trials.iter().skip(state.finished) {
            state.finished += 1;
            self.line(ProgressEvent::TrialFinished {
                trial: state.finished,
                outcome: evaluate(trial, &experiment.policy).outcome,
            });
        }
    }
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
    fn text(&self, text: &str) -> String {
        crate::safe(&self.redactor.redact(text))
    }
    fn line(&self, event: ProgressEvent) {
        let line = ProgressLine {
            elapsed_ms: self.started.elapsed().as_millis() as u64,
            event,
        };
        // Plain structs with string keys and finite numbers always serialize.
        if let Ok(json) = serde_json::to_string(&line) {
            (self.write)(&(json + "\n"));
        }
    }
}
