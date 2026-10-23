use crate::{api::ApiError, model::Report};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use serde_json::Value;
use std::{path::PathBuf, sync::Arc};
use tower_http::services::ServeDir;
#[derive(Clone)]
struct Session {
    token: String,
    host: String,
    report: Arc<Report>,
}
pub fn workspace() -> PathBuf {
    std::env::var_os("APP_ASSETS")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
}
pub async fn serve(report: Report, port: u16, no_browser: bool) -> Result<()> {
    let dist = workspace().join("apps/web/dist");
    anyhow::ensure!(
        dist.join("index.html").is_file(),
        "Build the UI first: pnpm build:web"
    );
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let host = listener.local_addr()?.to_string();
    let token = uuid::Uuid::new_v4().to_string();
    let state = Session {
        token: token.clone(),
        host: host.clone(),
        report: Arc::new(report),
    };
    let api = Router::new()
        .route("/report", get(current))
        .route("/compare", post(compare))
        .layer(DefaultBodyLimit::max(8 * 1024 * 1024))
        .route_layer(middleware::from_fn_with_state(state.clone(), authorize));
    let app = Router::new()
        .nest("/api", api)
        .fallback_service(ServeDir::new(dist))
        .layer(middleware::from_fn(headers))
        .with_state(state);
    let url = format!("http://{host}/#session={token}");
    println!(
        "\n  ResourceFitLens · local evidence inspector\n\n  {url}\n\n  Read-only evidence. No commands run by the browser.\n  Ctrl+C closes the session.\n"
    );
    if !no_browser {
        open(&url);
    }
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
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
            error: message.to_string(),
        }),
    )
}
async fn current(State(s): State<Session>) -> Json<Report> {
    Json((*s.report).clone())
}
async fn compare(Json(value): Json<Value>) -> Result<Json<Report>, Rejection> {
    crate::model::analyze(value).map(Json).map_err(|e| {
        rejection(
            StatusCode::UNPROCESSABLE_ENTITY,
            crate::safe(&e.to_string()),
        )
    })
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
    if let Some(origin) = r.headers().get(header::ORIGIN)
        && origin.to_str().ok() != Some(format!("http://{}", s.host).as_str())
    {
        return Err(denied(
            StatusCode::FORBIDDEN,
            "Cross-origin request blocked",
        ));
    }
    if r.headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        != Some(format!("Bearer {}", s.token).as_str())
    {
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
    response
}
