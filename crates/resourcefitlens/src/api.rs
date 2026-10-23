//! Payloads that cross the local HTTP API. `resourcefitlens schema --contract api` emits their
//! JSON Schema, the source for the browser types and runtime validators in packages/contracts.
use crate::model::{Experiment, Report};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ApiError {
    #[schemars(length(max = 4096))]
    pub error: String,
}
/// Schema root that names every API payload so generators emit each one. `experiment` is the
/// imported evidence bundle the browser checks before sending it to `/api/compare`.
#[allow(dead_code)]
#[derive(JsonSchema)]
pub struct ApiContract {
    pub report: Report,
    pub experiment: Experiment,
    pub error: ApiError,
}
