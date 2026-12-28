//! The project folder of the MCP server.
//!
//! Some clients start a server in the home folder instead of the open project, for example VS
//! Code for a server that was installed for all projects. If the person did not choose a folder,
//! the server asks the client which folders are open. An agent has no say in this: the folder
//! comes from the client or from the person who registered the server, never from a tool call.
use anyhow::{Context, Result, ensure};
use percent_encoding::percent_decode_str;
#[allow(deprecated)]
use rmcp::model::ListRootsResult;
use rmcp::{
    RoleServer,
    model::{
        CallToolRequestParams, CallToolResponse, InputRequest, InputRequiredResult, ProtocolVersion,
    },
    service::RequestContext,
};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    time::Duration,
};

#[derive(Clone)]
pub struct Folder {
    /// Canonical: the chosen folder, or the one in which the server was started.
    pub path: PathBuf,
    chosen: bool,
    /// Antigravity starts the server in the folder of the plugin, which can lie in the project.
    in_plugin: bool,
}
impl Folder {
    /// `path` is `None` when the person did not choose a folder.
    pub fn new(path: Option<&Path>) -> Result<Self> {
        let given = path.unwrap_or(Path::new("."));
        let shown = given.display().to_string().replace(char::is_control, "");
        let folder = given
            .canonicalize()
            .with_context(|| format!("Project folder {shown} could not be opened"))?;
        ensure!(folder.is_dir(), "{shown} is not a folder.");
        Ok(Self {
            in_plugin: std::env::var_os("PLUGIN_ROOT")
                .and_then(|plugin| Path::new(&plugin).canonicalize().ok())
                .is_some_and(|plugin| folder.starts_with(plugin)),
            path: folder,
            chosen: path.is_some(),
        })
    }
    /// Which folders are open is asked for every call, because a person can open another folder
    /// while the server runs. A client that can't answer leaves the server in the folder in which
    /// it was started.
    // MCP plans to remove this question, but clients that start servers elsewhere still answer it.
    fn offered(&self, call: &RequestContext<RoleServer>) -> bool {
        !self.chosen
            && call
                .client_capabilities()
                .is_some_and(|client| client.roots.is_some())
    }
    /// Since MCP 2026-07-28 a server can't send a question. It answers the call with the question,
    /// and the client repeats the call with the answer, which is kept here for `open`.
    #[allow(deprecated)]
    pub fn ask(
        &self,
        request: &CallToolRequestParams,
        call: &mut RequestContext<RoleServer>,
    ) -> Option<CallToolResponse> {
        if !self.offered(call) || !answers_with_questions(call) {
            return None;
        }
        // The state comes back even if the client has no answer, so it is asked only once.
        if request.request_state.is_none() && request.input_responses.is_none() {
            let question = InputRequest::ListRoots(Default::default());
            return Some(
                InputRequiredResult::new(
                    Some(BTreeMap::from([(QUESTION.into(), question)])),
                    Some(QUESTION.into()),
                )
                .into(),
            );
        }
        let answer = request.input_responses.as_ref()?.get(QUESTION)?;
        if let Ok(answer) = serde_json::from_value::<ListRootsResult>(answer.clone()) {
            call.extensions.insert(answer);
        }
        None
    }
    #[allow(deprecated)]
    pub async fn open(&self, call: &RequestContext<RoleServer>) -> Result<PathBuf, String> {
        if !self.offered(call) {
            return Ok(self.path.clone());
        }
        let answer = if answers_with_questions(call) {
            call.extensions.get::<ListRootsResult>().cloned()
        } else {
            tokio::time::timeout(Duration::from_secs(5), call.peer.list_roots())
                .await
                .ok()
                .and_then(Result::ok)
        };
        match answer {
            Some(answer) => choose(
                &self.path,
                self.in_plugin,
                answer.roots.iter().filter_map(|root| local(&root.uri)),
            ),
            None => Ok(self.path.clone()),
        }
    }
}

const QUESTION: &str = "open-folders";

fn answers_with_questions(call: &RequestContext<RoleServer>) -> bool {
    call.protocol_version()
        .is_some_and(|version| version >= ProtocolVersion::V_2026_07_28)
}

/// The canonical folder of a `file:` address on this computer.
fn local(uri: &str) -> Option<PathBuf> {
    let path = uri.strip_prefix("file://")?;
    let path = path.strip_prefix("localhost").unwrap_or(path);
    let path = percent_decode_str(path).decode_utf8().ok()?;
    let path = Path::new(&*path);
    let folder = path.is_absolute().then(|| path.canonicalize().ok())??;
    folder.is_dir().then_some(folder)
}

/// The folder in which the server was started wins if it belongs to an open one, because it can
/// be a package that the person selected. The folder of a plugin is never that.
fn choose(
    started: &Path,
    in_plugin: bool,
    open: impl Iterator<Item = PathBuf>,
) -> Result<PathBuf, String> {
    let mut open: Vec<_> = open.collect();
    open.sort();
    open.dedup();
    if !in_plugin && open.iter().any(|folder| started.starts_with(folder)) {
        return Ok(started.into());
    }
    match &open[..] {
        [] => Ok(started.into()),
        [folder] => Ok(folder.clone()),
        _ => Err("Several folders are open, and this server reads only one. Ask the user to register it with the path of the project (`mcp --help` shows the option).".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_open_folder_is_used_only_when_it_is_clear() {
        let pick = |started: &str, open: &[&str]| {
            choose(Path::new(started), false, open.iter().map(PathBuf::from))
        };
        let ok = |path: &str| Ok(PathBuf::from(path));
        assert_eq!(pick("/home/a", &[]), ok("/home/a"));
        assert_eq!(pick("/home/a", &["/home/a/app"]), ok("/home/a/app"));
        assert_eq!(
            pick("/home/a", &["/home/a/app", "/home/a/app"]),
            ok("/home/a/app")
        );
        assert_eq!(
            pick("/app/packages/web", &["/app"]),
            ok("/app/packages/web")
        );
        assert_eq!(pick("/app", &["/app", "/lib"]), ok("/app"));
        assert!(pick("/home/a", &["/app", "/lib"]).is_err());
        // A name that only starts the same is another folder.
        assert_eq!(pick("/app-old", &["/app"]), ok("/app"));
    }
    #[test]
    fn only_folders_on_this_computer_count() {
        let base = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("open folder-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&base).unwrap();
        std::fs::write(base.join("file"), "").unwrap();
        let uri = base.to_str().unwrap().replace(' ', "%20");
        assert_eq!(local(&format!("file://{uri}")), Some(base.clone()));
        assert_eq!(local(&format!("file://localhost{uri}")), Some(base.clone()));
        for other in [
            format!("file://{uri}/file"),
            format!("file://{uri}/missing"),
            format!("file://server{uri}"),
            format!("https://{uri}"),
            uri,
        ] {
            assert_eq!(local(&other), None, "{other}");
        }
        std::fs::remove_dir_all(base).unwrap();
    }
}
