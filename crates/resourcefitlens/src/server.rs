use crate::{
    api::{ApiError, PlanPreview, RunList, RunStatus, SessionInfo, StartRun},
    model::Report,
    runs::{Refusal, Runs},
};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State, rejection::JsonRejection},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use serde_json::Value;
use std::{io::Write, sync::Arc};
use tower_http::services::ServeDir;
#[derive(Clone)]
struct Session {
    token: String,
    host: String,
    report: Arc<Report>,
    runs: Arc<Runs>,
}
/// `banner_on_stderr` keeps stdout machine-readable when the report was printed as JSON.
pub async fn serve(
    report: Report,
    runs: Arc<Runs>,
    port: u16,
    no_browser: bool,
    banner_on_stderr: bool,
) -> Result<()> {
    let assets = crate::assets::Assets::locate()?;
    let dist = assets.web_ui()?.to_path_buf();
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let host = listener.local_addr()?.to_string();
    let token = uuid::Uuid::new_v4().to_string();
    let state = Session {
        token: token.clone(),
        host: host.clone(),
        report: Arc::new(report),
        runs: runs.clone(),
    };
    let api = Router::new()
        .route("/report", get(current))
        .route("/compare", post(compare))
        .route("/session", get(session))
        .route("/plans/{id}", get(plan))
        .route(
            "/runs",
            get(list)
                .post(start)
                .layer(DefaultBodyLimit::max(START_LIMIT)),
        )
        .route("/runs/{id}", get(status))
        .route("/runs/{id}/evidence", get(evidence))
        .route("/runs/{id}/cancel", post(cancel))
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .route_layer(middleware::from_fn_with_state(state.clone(), authorize));
    let app = Router::new()
        .nest("/api", api)
        .fallback_service(ServeDir::new(dist))
        .layer(middleware::from_fn(headers))
        .with_state(state);
    let url = format!("http://{host}/#session={token}");
    let banner = if runs.info().capability == crate::api::Capability::Experiments {
        format!(
            "\n  ResourceFitLens · local experiment session\n\n  {url}\n{}",
            runs.banner()
        )
    } else {
        format!(
            "\n  ResourceFitLens · local evidence inspector\n\n  {url}\n\n  Read-only evidence. No commands run by the browser.\n{}  Ctrl+C closes the session.\n",
            runs.banner()
        )
    };
    // Unlike println! and eprintln!, these do not end the session if nobody reads the message.
    let _ = if banner_on_stderr {
        writeln!(std::io::stderr(), "{banner}")
    } else {
        writeln!(std::io::stdout(), "{banner}")
    };
    if !no_browser {
        open(&url);
    }
    axum::serve(listener, app)
        // Requests keep being served while an active run cancels and cleans up.
        .with_graceful_shutdown(async move {
            let signal = crate::runner::interrupted().await;
            runs.shutdown(signal).await;
        })
        .await
        .context("Local inspector stopped")?;
    Ok(())
}
fn open(url: &str) {
    #[cfg(target_os = "macos")]
    let mut c = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut c = {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", ""]);
        c
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut c = std::process::Command::new("xdg-open");
    let _ = c
        .arg(url)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}
type Rejection = (StatusCode, Json<ApiError>);
fn rejection(status: StatusCode, message: impl ToString) -> Rejection {
    (
        status,
        Json(ApiError {
            error: bounded_error(&message.to_string()),
        }),
    )
}
// Error bodies have the same 4096 UTF-16-unit bound as the generated API contract.
fn bounded_error(message: &str) -> String {
    let message = crate::safe(message);
    let mut units = 0;
    message
        .chars()
        .take_while(|c| {
            units += c.len_utf16();
            units <= 4096
        })
        .collect()
}
async fn current(State(s): State<Session>) -> Json<Report> {
    Json((*s.report).clone())
}
/// Evidence bundles above this size are refused before parsing, matching the CLI file limit.
const BODY_LIMIT: usize = 8 * 1024 * 1024;
/// Run requests name an approved plan; they never carry plans, paths or commands.
const START_LIMIT: usize = 16 * 1024;
/// Maps body rejections to the API error contract instead of axum's plain-text bodies.
fn rejected(r: JsonRejection) -> Rejection {
    let status = r.status();
    let message = match status {
        StatusCode::PAYLOAD_TOO_LARGE => {
            format!("Evidence exceeds {} MiB", BODY_LIMIT / 1024 / 1024)
        }
        StatusCode::UNSUPPORTED_MEDIA_TYPE => "Send evidence as application/json".to_owned(),
        _ => format!(
            "Evidence is not valid JSON: {}",
            crate::safe(&r.body_text())
                .chars()
                .take(512)
                .collect::<String>()
        ),
    };
    rejection(status, message)
}
async fn compare(value: Result<Json<Value>, JsonRejection>) -> Result<Json<Report>, Rejection> {
    let Json(value) = value.map_err(rejected)?;
    crate::model::analyze(value).map(Json).map_err(|e| {
        rejection(
            StatusCode::UNPROCESSABLE_ENTITY,
            crate::safe(&e.to_string()),
        )
    })
}
fn refused(r: Refusal) -> Rejection {
    let status = match r {
        Refusal::AnalysisOnly => StatusCode::FORBIDDEN,
        Refusal::NoConsent => StatusCode::BAD_REQUEST,
        Refusal::UnknownPlan | Refusal::UnknownRun | Refusal::NoEvidence => StatusCode::NOT_FOUND,
        Refusal::DigestMismatch
        | Refusal::Busy
        | Refusal::AlreadyFinished
        | Refusal::ShuttingDown => StatusCode::CONFLICT,
    };
    rejection(status, r)
}
async fn session(State(s): State<Session>) -> Json<SessionInfo> {
    Json(s.runs.info())
}
async fn plan(
    State(s): State<Session>,
    Path(id): Path<String>,
) -> Result<Json<PlanPreview>, Rejection> {
    s.runs.plan(&id).map(Json).map_err(refused)
}
async fn list(State(s): State<Session>) -> Json<RunList> {
    Json(s.runs.list())
}
async fn start(
    State(s): State<Session>,
    request: Result<Json<StartRun>, JsonRejection>,
) -> Result<(StatusCode, Json<RunStatus>), Rejection> {
    let Json(request) = request.map_err(|r| {
        let status = r.status();
        match status {
            StatusCode::PAYLOAD_TOO_LARGE => {
                rejection(status, "Run requests are limited to 16 KiB")
            }
            StatusCode::UNSUPPORTED_MEDIA_TYPE => {
                rejection(status, "Send the run request as application/json")
            }
            _ => rejection(
                status,
                format!(
                    "The run request is not valid: {}",
                    crate::safe(&r.body_text())
                        .chars()
                        .take(512)
                        .collect::<String>()
                ),
            ),
        }
    })?;
    s.runs
        .start(request)
        .map(|status| (StatusCode::ACCEPTED, Json(status)))
        .map_err(refused)
}
async fn status(
    State(s): State<Session>,
    Path(id): Path<String>,
) -> Result<Json<RunStatus>, Rejection> {
    s.runs.status(&id).map(Json).map_err(refused)
}
/// The evidence recorded so far, analyzed. While a run is active its completion reads
/// `failed`, as the checkpoint would after a crash; the run's phase says it is still going.
async fn evidence(
    State(s): State<Session>,
    Path(id): Path<String>,
) -> Result<Json<Report>, Rejection> {
    let experiment = s.runs.evidence(&id).map_err(refused)?;
    serde_json::to_value(experiment)
        .map_err(anyhow::Error::from)
        .and_then(crate::model::analyze)
        .map(Json)
        .map_err(|e| rejection(StatusCode::INTERNAL_SERVER_ERROR, e))
}
async fn cancel(
    State(s): State<Session>,
    Path(id): Path<String>,
) -> Result<Json<RunStatus>, Rejection> {
    s.runs.cancel(&id).map(Json).map_err(refused)
}
async fn authorize(
    State(s): State<Session>,
    r: Request,
    next: Next,
) -> Result<Response, Rejection> {
    let denied = rejection;
    if r.headers().get(header::HOST).and_then(|v| v.to_str().ok()) != Some(s.host.as_str()) {
        return Err(denied(StatusCode::FORBIDDEN, "Invalid session host"));
    }
    let cross_origin = r
        .headers()
        .get(header::ORIGIN)
        .is_some_and(|origin| origin.as_bytes() != format!("http://{}", s.host).as_bytes());
    // Fetch Metadata: browsers label requests started by another site, even without Origin.
    let cross_site = r
        .headers()
        .get("sec-fetch-site")
        .is_some_and(|site| site != "same-origin" && site != "none");
    if cross_origin || cross_site {
        return Err(denied(
            StatusCode::FORBIDDEN,
            "Cross-origin request blocked",
        ));
    }
    let given = r
        .headers()
        .get(header::AUTHORIZATION)
        .map_or(&[][..], |v| v.as_bytes());
    if !same_secret(given, format!("Bearer {}", s.token).as_bytes()) {
        return Err(denied(
            StatusCode::UNAUTHORIZED,
            "Open the session link from the CLI",
        ));
    }
    Ok(next.run(r).await)
}
async fn headers(r: Request, next: Next) -> Response {
    let mut response = next.run(r).await;
    let h = response.headers_mut();
    h.insert(header::CONTENT_SECURITY_POLICY,HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"));
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(
        "cross-origin-opener-policy",
        HeaderValue::from_static("same-origin"),
    );
    h.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    response
}
/// Compares credentials without exiting at the first differing byte.
fn same_secret(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |diff, (a, b)| diff | (a ^ b))
            == 0
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn credentials_compare_whole_values() {
        assert!(same_secret(b"Bearer abc", b"Bearer abc"));
        assert!(!same_secret(b"Bearer abd", b"Bearer abc"));
        assert!(!same_secret(b"Bearer ab", b"Bearer abc"));
        assert!(!same_secret(b"", b"Bearer abc"));
    }
}
