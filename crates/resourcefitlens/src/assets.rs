//! Locates the browser UI and bundled examples relative to the installed executable, never
//! relative to the machine that compiled it.
//!
//! Release archive layout (see docs/RELEASING.md):
//!
//! ```text
//! bin/resourcefitlens
//! share/resourcefitlens/web/index.html
//! share/resourcefitlens/examples/illustrative.json
//! share/resourcefitlens/examples/resourcefitlens.plan.json
//! ```
//!
//! A source checkout (`target/<profile>/resourcefitlens`) uses `apps/web/dist` and `fixtures/`.
use anyhow::{Result, bail};
use std::path::{Path, PathBuf};

/// Explicit override: a share directory or a source checkout root.
pub const ENV: &str = "APP_ASSETS";
const NAME: &str = "resourcefitlens";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    Installed,
    Checkout,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Assets {
    pub layout: Layout,
    pub web: PathBuf,
    /// The clearly illustrative sample opened by `demo`.
    pub sample: PathBuf,
}
impl Assets {
    fn installed(share: &Path) -> Self {
        Self {
            layout: Layout::Installed,
            web: share.join("web"),
            sample: share.join("examples/illustrative.json"),
        }
    }
    fn checkout(root: &Path) -> Self {
        Self {
            layout: Layout::Checkout,
            web: root.join("apps/web/dist"),
            sample: root.join("fixtures/illustrative.json"),
        }
    }
    fn at(dir: &Path) -> Option<Self> {
        if dir.join("examples/illustrative.json").is_file() {
            Some(Self::installed(dir))
        } else if dir.join("fixtures/illustrative.json").is_file()
            && dir.join("pnpm-workspace.yaml").is_file()
        {
            Some(Self::checkout(dir))
        } else {
            None
        }
    }
    pub fn locate() -> Result<Self> {
        let exe = std::env::current_exe()
            .and_then(|p| p.canonicalize())
            .map_err(|e| anyhow::anyhow!("Cannot determine the executable path: {e}"))?;
        Self::find(&exe, std::env::var_os(ENV).map(PathBuf::from).as_deref())
    }
    /// Search order: `APP_ASSETS` (a share directory, otherwise treated as a checkout root),
    /// `<exe>/../share/resourcefitlens`, then a source checkout containing `target/<profile>/<exe>`.
    pub fn find(exe: &Path, explicit: Option<&Path>) -> Result<Self> {
        if let Some(dir) = explicit {
            return Ok(Self::at(dir).unwrap_or_else(|| Self::checkout(dir)));
        }
        let bin = exe.parent().unwrap_or(exe);
        let share = bin.parent().unwrap_or(bin).join("share").join(NAME);
        if let Some(assets) = Self::at(&share) {
            return Ok(assets);
        }
        if let Some(root) = bin
            .ancestors()
            .skip(1)
            .take(3)
            .find(|dir| dir.file_name().is_some_and(|n| n == "target"))
            .and_then(Path::parent)
            && let Some(assets) = Self::at(root)
        {
            return Ok(assets);
        }
        bail!(
            "ResourceFitLens assets were not found next to {}.\n\n  Expected {}. Reinstall from a complete release archive, or set {ENV} to the share directory.",
            exe.display(),
            share.display()
        )
    }
    /// The production browser UI, or an error that says how to get one.
    pub fn web_ui(&self) -> Result<&Path> {
        if !self.web.join("index.html").is_file() {
            match self.layout {
                Layout::Checkout => bail!(
                    "Build the UI first: pnpm build:web (expected {})",
                    self.web.display()
                ),
                Layout::Installed => bail!(
                    "The browser UI is missing from {}; reinstall the release archive.",
                    self.web.display()
                ),
            }
        }
        Ok(&self.web)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }
    fn temp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("{NAME} assets ü {name} {}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    #[test]
    fn installed_layout_is_found_next_to_the_executable() {
        let root = temp("installed");
        touch(&root.join("share/resourcefitlens/examples/illustrative.json"));
        let assets = Assets::find(&root.join("bin/resourcefitlens"), None).unwrap();
        assert_eq!(assets.layout, Layout::Installed);
        assert!(
            assets
                .web_ui()
                .unwrap_err()
                .to_string()
                .contains("reinstall")
        );
        touch(&root.join("share/resourcefitlens/web/index.html"));
        assert!(assets.web_ui().is_ok());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn checkout_layout_is_found_from_target_profiles() {
        let root = temp("checkout");
        touch(&root.join("pnpm-workspace.yaml"));
        touch(&root.join("fixtures/illustrative.json"));
        for exe in [
            "target/debug/x",
            "target/release/x",
            "target/aarch64-apple-darwin/release/x",
        ] {
            let assets = Assets::find(&root.join(exe), None).unwrap();
            assert_eq!(
                assets.sample,
                root.join("fixtures/illustrative.json"),
                "{exe}"
            );
            assert!(
                assets
                    .web_ui()
                    .unwrap_err()
                    .to_string()
                    .contains("pnpm build:web")
            );
        }
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn missing_assets_name_the_expected_location() {
        let root = temp("missing");
        let error = Assets::find(&root.join("bin/resourcefitlens"), None)
            .unwrap_err()
            .to_string();
        assert!(error.contains("share/resourcefitlens"), "{error}");
        let explicit = Assets::find(&root.join("bin/x"), Some(&root)).unwrap();
        assert_eq!(explicit.layout, Layout::Checkout);
        fs::remove_dir_all(root).unwrap();
    }
}
