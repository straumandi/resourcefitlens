//! The k6 workload contract. A plan either uses the built-in GET workload or names one
//! user-supplied k6 script. The script is validated before any Docker operation and is
//! executed only inside the owned generator container; the runner owns scenarios, rate,
//! duration, phase tags and the summary, so both variants receive the same bounded load.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// Largest accepted script. Bundles and dependencies are not supported.
pub const SCRIPT_MAX: usize = 64 * 1024;
/// The only modules a script may import: k6 built-ins that need no files or network fetch.
pub const MODULES: &[&str] = &[
    "k6",
    "k6/http",
    "k6/metrics",
    "k6/crypto",
    "k6/encoding",
    "k6/execution",
    "k6/data",
];
/// Exports the runner provides itself; a script that defines them is refused.
const RUNNER_OWNED: &[&str] = &["options", "handleSummary"];

#[derive(Clone, Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkloadSpec {
    /// Path to the k6 script, relative to the plan file.
    #[schemars(length(min = 1))]
    pub script: String,
}

/// A validated script: its bytes as read at validation time and their identity.
#[derive(Clone, Debug)]
pub struct Script {
    pub name: String,
    pub source: String,
    pub sha256: String,
    pub bytes: usize,
    pub imports: Vec<String>,
    pub has_setup: bool,
    pub has_teardown: bool,
}

/// Resolves the script beside the plan; it must be a regular file inside the plan's folder.
pub fn locate(plan: &Path, spec: &WorkloadSpec) -> Result<PathBuf> {
    let relative = Path::new(&spec.script);
    ensure!(
        !spec.script.is_empty()
            && relative.is_relative()
            && relative
                .components()
                .all(|c| matches!(c, std::path::Component::Normal(_))),
        "workload.script must be a relative path inside the plan's folder"
    );
    let base = plan
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
        .canonicalize()?;
    let path = base.join(relative);
    let meta = std::fs::symlink_metadata(&path)
        .with_context(|| format!("Workload script {} was not found", spec.script))?;
    ensure!(
        meta.is_file(),
        "Workload script {} must be a regular file (symlinks are refused)",
        spec.script
    );
    ensure!(
        path.canonicalize()?.starts_with(&base),
        "Workload script must stay inside the plan's folder"
    );
    Ok(path)
}

pub fn read(path: &Path) -> Result<Script> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take(SCRIPT_MAX as u64 + 1)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() <= SCRIPT_MAX,
        "Workload script exceeds {} KiB; bundles are not supported",
        SCRIPT_MAX / 1024
    );
    let source = String::from_utf8(bytes).context("Workload script must be UTF-8 text")?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    validate(&name, source)
}

/// `import … from 'x'`, `import 'x'` and dynamic `import('x')`/`require('x')` targets.
fn imports(source: &str) -> Vec<String> {
    let mut found = Vec::new();
    for marker in ["from", "import", "require("] {
        let mut rest = source;
        while let Some(i) = rest.find(marker) {
            let before = rest[..i].chars().last();
            rest = &rest[i + marker.len()..];
            if before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '$' || c == '.') {
                continue;
            }
            let trimmed = rest.trim_start().trim_start_matches('(').trim_start();
            if let Some(quote) = trimmed
                .chars()
                .next()
                .filter(|c| matches!(c, '\'' | '"' | '`'))
                && let Some(end) = trimmed[1..].find(quote)
            {
                found.push(trimmed[1..1 + end].to_owned());
            }
        }
    }
    found.sort();
    found.dedup();
    found
}
fn exports(source: &str, name: &str) -> bool {
    let patterns = [
        format!("export const {name}"),
        format!("export let {name}"),
        format!("export var {name}"),
        format!("export function {name}"),
        format!("export async function {name}"),
    ];
    patterns.iter().any(|p| source.contains(p.as_str()))
        || source.contains("export {")
            && source.split("export {").skip(1).any(|block| {
                block.split('}').next().is_some_and(|names| {
                    names
                        .split(',')
                        .any(|n| n.split_whitespace().last() == Some(name))
                })
            })
}

/// Checks the supported contract. This is a conservative text check, not a JavaScript parser:
/// anything it cannot confirm is refused with the rule that applies.
pub fn validate(name: &str, source: String) -> Result<Script> {
    ensure!(
        !source
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t')),
        "Workload script contains control characters"
    );
    let imports = imports(&source);
    for module in &imports {
        if !MODULES.contains(&module.as_str()) {
            bail!(
                "Workload script imports \"{}\". Supported imports are k6 built-ins only ({}); remote URLs, local files and npm packages are not.",
                crate::safe(module),
                MODULES.join(", ")
            );
        }
    }
    for owned in RUNNER_OWNED {
        ensure!(
            !exports(&source, owned),
            "Workload script exports `{owned}`. ResourceFitLens sets options (rate, duration, phases) and the summary itself so both versions receive the same load; remove that export."
        );
    }
    ensure!(
        exports(&source, "default") || source.contains("export default"),
        "Workload script needs `export default function` (one iteration)"
    );
    for scheme in ["http://", "https://", "ws://", "wss://"] {
        ensure!(
            !source.contains(scheme),
            "Workload script contains a hardcoded {scheme} URL. Address the target as `${{__ENV.TARGET}}/path`; the runner injects the target for each variant."
        );
    }
    ensure!(
        source.contains("__ENV.TARGET"),
        "Workload script never uses __ENV.TARGET, so it cannot reach the variant under test"
    );
    for (pattern, rule) in [
        (
            "open(",
            "reads files with open(); data files are not supported",
        ),
        ("__ENV.K6_", "reads k6 configuration variables"),
    ] {
        ensure!(
            !source.contains(pattern),
            "Workload script {rule}. Embed small data in the script instead."
        );
    }
    let sha256 = Sha256::digest(source.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Ok(Script {
        name: crate::safe(name).chars().take(256).collect(),
        bytes: source.len(),
        has_setup: exports(&source, "setup"),
        has_teardown: exports(&source, "teardown"),
        imports,
        sha256,
        source,
    })
}

/// Thresholds that make k6 emit `scenario:measured` submetrics. They never fail; they exist so
/// setup()/teardown() traffic, which carries no scenario tag, stays out of measured counters.
pub fn measured_thresholds() -> serde_json::Value {
    json!({
        "http_reqs{scenario:measured}": ["count>=0"],
        "iterations{scenario:measured}": ["count>=0"],
        "http_req_duration{scenario:measured}": ["p(95)>=0"],
        "http_req_failed{scenario:measured}": ["rate>=0"],
        "checks{scenario:measured}": ["rate>=0"],
    })
}
/// The full module sent to k6: the user's script followed by runner-owned options and summary.
pub fn compose(script: &Script, rate: u32, seconds: u64) -> String {
    let options = json!({
        "scenarios": {"measured": {
            "executor": "constant-arrival-rate", "rate": rate, "timeUnit": "1s",
            "duration": format!("{seconds}s"), "preAllocatedVUs": 20, "maxVUs": 50
        }},
        "thresholds": measured_thresholds(),
        "summaryTrendStats": ["p(95)", "avg", "min", "max"],
        "setupTimeout": "30s",
        "teardownTimeout": "30s",
    });
    format!(
        "{}\n;\n// --- ResourceFitLens runner-owned options and summary ---\nexport const options = {options};\nexport function handleSummary(data) {{ return {{ stdout: JSON.stringify(data) }}; }}\n",
        script.source
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    const OK: &str = "import http from 'k6/http';\nimport { check } from 'k6';\nexport function setup() { http.post(`${__ENV.TARGET}/reset`); }\nexport default function () {\n  const r = http.get(`${__ENV.TARGET}/work`);\n  check(r, { ok: (x) => x.status === 200 });\n}\n";
    fn check(source: &str) -> Result<Script> {
        validate("w.js", source.to_owned())
    }
    #[test]
    fn accepts_the_supported_shape_and_records_identity() {
        let s = check(OK).unwrap();
        assert_eq!(s.imports, ["k6", "k6/http"]);
        assert!(s.has_setup && !s.has_teardown);
        assert_eq!(s.sha256.len(), 64);
        assert_eq!(
            s.sha256,
            "df8e8ed40dce9b9ac0d64df5239557987bddf95851f29e5a2cfe21d54b37e1b0"
        );
        assert_eq!(s.bytes, OK.len());
        let composed = compose(&s, 10, 5);
        assert!(composed.starts_with(OK));
        assert!(composed.contains("\"http_reqs{scenario:measured}\""));
        assert!(composed.contains("\"duration\":\"5s\""));
    }
    #[test]
    fn refuses_everything_outside_the_contract() {
        for (bad, rule) in [
            (OK.replace("'k6'", "'https://jslib.k6.io/x.js'"), "imports"),
            (OK.replace("'k6'", "'./lib.js'"), "imports"),
            (OK.replace("'k6'", "'lodash'"), "imports"),
            (OK.to_owned() + "const m = require('fs');", "imports"),
            (OK.to_owned() + "const m = import('k6/x/sql');", "imports"),
            (
                OK.to_owned() + "export const options = {vus: 999};",
                "options",
            ),
            (
                OK.to_owned() + "export function handleSummary() {}",
                "handleSummary",
            ),
            (
                OK.to_owned() + "const o = {}; export { o as options };",
                "options",
            ),
            (
                OK.replace("export default function", "function"),
                "export default",
            ),
            (
                OK.replace("${__ENV.TARGET}/work", "http://prod.example.com/work"),
                "hardcoded",
            ),
            (OK.replace("__ENV.TARGET", "__ENV.HOST"), "__ENV.TARGET"),
            (OK.to_owned() + "const d = open('./users.csv');", "open("),
            (OK.to_owned() + "\u{1b}[2J", "control"),
        ] {
            let error = check(&bad).unwrap_err().to_string();
            assert!(error.contains(rule), "{rule}: {error}");
        }
        let big = OK.to_owned() + &"//".repeat(SCRIPT_MAX);
        let dir = std::env::temp_dir().join(format!("rfl-w-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("big.js"), big).unwrap();
        assert!(
            read(&dir.join("big.js"))
                .unwrap_err()
                .to_string()
                .contains("exceeds")
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn script_paths_stay_beside_the_plan() {
        let dir = std::env::temp_dir().join(format!("rfl-w-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("w")).unwrap();
        std::fs::write(dir.join("w/ok.js"), OK).unwrap();
        let plan = dir.join("plan.json");
        let at = |s: &str| locate(&plan, &WorkloadSpec { script: s.into() });
        assert!(at("w/ok.js").is_ok());
        for bad in [
            "",
            "../ok.js",
            "/etc/passwd",
            "w/../../x.js",
            "w/missing.js",
            "w",
        ] {
            assert!(at(bad).is_err(), "{bad}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("w/ok.js"), dir.join("link.js")).unwrap();
            assert!(at("link.js").is_err());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}
