//! Docker boundary validation. Read-only until the explicitly trusted k6 version probe.
use crate::runner::{Plan, docker};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const K6_IMAGE: &str =
    "grafana/k6@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279";
pub const K6_VERSION: &str = "1.0.0";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImageIdentity {
    pub id: String,
    pub repo_digests: Vec<String>,
    pub architecture: String,
    pub os: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preflight {
    pub context: String,
    pub endpoint: String,
    pub daemon_id: String,
    pub engine_version: String,
    pub api_version: String,
    pub operating_system: String,
    pub kernel: String,
    pub architecture: String,
    pub cgroup_version: String,
    pub cgroup_driver: String,
    pub cpus: u64,
    pub memory_bytes: u64,
    pub memory_limit: bool,
    pub swap_limit: bool,
    pub cpu_cfs_quota: bool,
    pub cpu_cfs_period: bool,
    pub baseline: ImageIdentity,
    pub candidate: ImageIdentity,
    pub generator: ImageIdentity,
    pub k6_version: String,
}
fn text<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    let text = v[key]
        .as_str()
        .with_context(|| format!("Docker omitted {key}"))?;
    ensure!(
        !text.is_empty() && text.len() <= 1024 && !crate::privacy::has_control(text),
        "Invalid Docker {key}"
    );
    Ok(text)
}
fn arch(value: &str) -> Result<&str> {
    match value {
        "aarch64" | "arm64" => Ok("arm64"),
        "x86_64" | "amd64" => Ok("amd64"),
        _ => anyhow::bail!("Unsupported Docker architecture {value}"),
    }
}
fn digest(value: &str) -> bool {
    value
        .strip_prefix("sha256:")
        .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}
pub fn image(value: &Value, architecture: &str) -> Result<ImageIdentity> {
    let id = text(value, "Id")?;
    ensure!(digest(id), "Invalid immutable Docker image ID");
    let os = text(value, "Os")?;
    ensure!(os == "linux", "Only Linux images are supported");
    let image_arch = arch(text(value, "Architecture")?)?;
    ensure!(
        image_arch == architecture,
        "Image architecture differs from daemon; emulation is unsupported"
    );
    let repo_digests = value["RepoDigests"]
        .as_array()
        .context("Docker omitted image RepoDigests")?;
    ensure!(
        repo_digests.len() <= 32,
        "Too many image repository digests"
    );
    let repo_digests = repo_digests
        .iter()
        .map(|v| {
            let s = v.as_str().context("Invalid repository digest")?;
            ensure!(
                s.len() <= 1024
                    && !crate::privacy::has_control(s)
                    && s.rsplit_once('@').is_some_and(|(_, d)| digest(d)),
                "Invalid repository digest"
            );
            Ok(s.to_owned())
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(ImageIdentity {
        id: id.into(),
        repo_digests,
        architecture: image_arch.into(),
        os: os.into(),
    })
}
pub fn capabilities(info: &Value, version: &Value, plan: &Plan) -> Result<()> {
    ensure!(
        text(info, "OSType")? == "linux",
        "Only a local Linux Docker engine or Docker Desktop Linux VM is supported"
    );
    let major = text(version, "Version")?
        .split('.')
        .next()
        .and_then(|n| n.parse::<u32>().ok())
        .context("Invalid Engine version")?;
    ensure!(
        (24..=29).contains(&major),
        "Unsupported Engine version; validated boundary supports Docker 24–29"
    );
    let api = text(version, "ApiVersion")?
        .strip_prefix("1.")
        .and_then(|n| n.parse::<u32>().ok())
        .context("Invalid Engine API version")?;
    ensure!(
        (43..=56).contains(&api),
        "Unsupported Engine API; expected 1.43–1.56"
    );
    ensure!(
        matches!(text(info, "CgroupVersion")?, "1" | "2"),
        "Unsupported cgroup version"
    );
    for field in ["MemoryLimit", "SwapLimit", "CpuCfsQuota", "CpuCfsPeriod"] {
        ensure!(
            info[field].as_bool() == Some(true),
            "Docker cannot enforce required capability {field}"
        );
    }
    ensure!(
        !info["SecurityOptions"]
            .as_array()
            .context("Missing Engine security capabilities")?
            .iter()
            .any(|v| v.as_str().is_some_and(|s| s.contains("rootless"))),
        "Rootless enforcement is not validated; use a supported local engine"
    );
    let cpus = info["NCPU"]
        .as_u64()
        .context("Missing Docker CPU capacity")?;
    let memory = info["MemTotal"]
        .as_u64()
        .context("Missing Docker memory capacity")?;
    ensure!(
        cpus >= 2 && memory >= 512 * 1024 * 1024,
        "Insufficient Docker host/VM capacity"
    );
    for b in &plan.budgets {
        ensure!(
            b.cpu <= (cpus - 1) as f64 && b.memory_mi_b * 1024 * 1024 <= memory / 4 * 3,
            "Budget exceeds Docker host/VM capacity with generator headroom; increase Desktop resources or lower the budget"
        );
    }
    Ok(())
}
pub async fn selected() -> Result<(String, String)> {
    for name in [
        "DOCKER_HOST",
        "DOCKER_API_VERSION",
        "DOCKER_DEFAULT_PLATFORM",
        "DOCKER_TLS_VERIFY",
        "DOCKER_CERT_PATH",
    ] {
        ensure!(
            std::env::var_os(name).is_none_or(|v| v.is_empty()),
            "{name} override is unsupported; select an explicit local Docker context"
        );
    }
    let context = docker(&["context", "show"]).await?.trim().to_owned();
    ensure!(
        !context.is_empty()
            && context.len() <= 128
            && context
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_.-".contains(&c))
            && !context.starts_with('-'),
        "Invalid Docker context name"
    );
    let value: Value = serde_json::from_str(
        &docker(&["context", "inspect", &context, "--format", "{{json .}} "]).await?,
    )?;
    let endpoint = text(&value["Endpoints"]["docker"], "Host")?.to_owned();
    ensure!(
        endpoint.starts_with("unix:///") && !endpoint.contains(['?', '#', '\n']),
        "Remote Docker contexts are unsupported; select a local Unix-socket context"
    );
    Ok((context, endpoint))
}
pub async fn inspect(plan: &Plan, context: String, endpoint: String) -> Result<Preflight> {
    let info: Value = serde_json::from_str(&docker(&["info", "--format", "{{json .}}"]).await?)?;
    let version: Value =
        serde_json::from_str(&docker(&["version", "--format", "{{json .Server}}"]).await?)?;
    capabilities(&info, &version, plan)?;
    let architecture = arch(text(&info, "Architecture")?)?.to_owned();
    async fn resolve(reference: &str, architecture: &str) -> Result<ImageIdentity> {
        let value: Value = serde_json::from_str(&docker(&["image", "inspect", reference, "--format", "{{json .}}"]).await.with_context(|| format!("Local image {reference} unavailable; provision it explicitly before running (no automatic pull)"))?)?;
        image(&value, architecture)
    }
    let baseline = resolve(&plan.baseline, &architecture).await?;
    let candidate = resolve(&plan.candidate, &architecture).await?;
    let generator = resolve(K6_IMAGE, &architecture).await?;
    Ok(Preflight {
        context,
        endpoint,
        daemon_id: text(&info, "ID")?.into(),
        engine_version: text(&version, "Version")?.into(),
        api_version: text(&version, "ApiVersion")?.into(),
        operating_system: text(&info, "OperatingSystem")?.into(),
        kernel: text(&info, "KernelVersion")?.into(),
        architecture,
        cgroup_version: text(&info, "CgroupVersion")?.into(),
        cgroup_driver: text(&info, "CgroupDriver")?.into(),
        cpus: info["NCPU"].as_u64().unwrap(),
        memory_bytes: info["MemTotal"].as_u64().unwrap(),
        memory_limit: true,
        swap_limit: true,
        cpu_cfs_quota: true,
        cpu_cfs_period: true,
        baseline,
        candidate,
        generator,
        k6_version: K6_VERSION.into(),
    })
}
pub async fn verify_daemon(expected: &Preflight) -> Result<()> {
    let info: Value = serde_json::from_str(&docker(&["info", "--format", "{{json .}}"]).await?)?;
    ensure!(
        text(&info, "ID")? == expected.daemon_id,
        "Docker daemon changed; stop and review the ownership ledger before cleanup"
    );
    Ok(())
}
