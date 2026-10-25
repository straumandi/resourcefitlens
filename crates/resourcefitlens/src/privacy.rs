//! Redaction and display safety for text produced by Docker, k6 or imported evidence.

/// Environment names whose values are treated as secrets when they appear in tool output.
const SECRET_NAME_PARTS: [&str; 10] = [
    "TOKEN",
    "SECRET",
    "PASSWORD",
    "PASSWD",
    "API_KEY",
    "APIKEY",
    "PRIVATE_KEY",
    "CREDENTIAL",
    "ACCESS_KEY",
    "AUTH",
];
/// Shorter values are too likely to collide with ordinary words to be redacted.
const MIN_SECRET_LEN: usize = 8;
pub const SECRET_PLACEHOLDER: &str = "[redacted]";

/// Replaces secret environment values and the home directory in captured diagnostics.
pub struct Redactor {
    secrets: Vec<String>,
    home: Option<String>,
}
impl Redactor {
    /// Redactor using this process's environment and home directory.
    pub fn from_env() -> Self {
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(|h| h.to_string_lossy().into_owned());
        let secrets = std::env::vars_os().filter_map(|(name, value)| {
            let name = name.to_string_lossy().to_ascii_uppercase();
            SECRET_NAME_PARTS
                .iter()
                .any(|part| name.contains(part))
                .then(|| value.to_string_lossy().into_owned())
        });
        Self::new(home.as_deref(), secrets)
    }
    pub fn new(home: Option<&str>, secrets: impl IntoIterator<Item = String>) -> Self {
        let mut secrets: Vec<String> = secrets
            .into_iter()
            .filter(|s| s.chars().count() >= MIN_SECRET_LEN)
            .collect();
        // Longest first, so a secret that contains another is removed whole.
        secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
        secrets.dedup();
        let home = home
            .map(|h| h.trim_end_matches(['/', '\\']).to_owned())
            .filter(|h| h.len() > 1);
        Self { secrets, home }
    }
    pub fn redact_value(&self, value: &mut serde_json::Value) {
        match value {
            serde_json::Value::String(text) => *text = self.redact(text),
            serde_json::Value::Array(values) => {
                values.iter_mut().for_each(|v| self.redact_value(v))
            }
            serde_json::Value::Object(values) => {
                values.values_mut().for_each(|v| self.redact_value(v))
            }
            _ => {}
        }
    }
    pub fn redact(&self, text: &str) -> String {
        let mut text = text.to_owned();
        for secret in &self.secrets {
            text = text.replace(secret.as_str(), SECRET_PLACEHOLDER);
        }
        if let Some(home) = &self.home {
            text = replace_path(&text, home, "~");
        }
        text
    }
}

fn name_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '@' | '+')
}
/// Replaces `path` only where it is a whole path prefix, so `/home/al` leaves `/home/alex` alone.
fn replace_path(text: &str, path: &str, replacement: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut consumed = 0;
    while let Some(index) = text[consumed..].find(path).map(|i| consumed + i) {
        let end = index + path.len();
        let whole = !text[..index].chars().next_back().is_some_and(name_char)
            && !text[end..].chars().next().is_some_and(name_char);
        out.push_str(&text[consumed..index]);
        out.push_str(if whole { replacement } else { path });
        consumed = end;
    }
    out.push_str(&text[consumed..]);
    out
}

/// Characters that reorder or hide displayed text (Unicode bidirectional controls).
fn reorders_text(c: char) -> bool {
    matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}
/// Removes control characters (keeping newlines and tabs) and bidirectional overrides.
pub fn terminal_safe(value: &str) -> String {
    value
        .chars()
        .filter(|c| (!c.is_control() || *c == '\n' || *c == '\t') && !reorders_text(*c))
        .collect()
}
/// True when a single-line identifier contains characters that could disguise it.
pub fn has_control(value: &str) -> bool {
    value.chars().any(|c| c.is_control() || reorders_text(c))
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn home_and_secrets_are_redacted_at_boundaries() {
        let r = Redactor::new(Some("/home/al"), ["s3cr3t-value-123".to_string()]);
        assert_eq!(
            r.redact("open /home/al/.docker/config.json: s3cr3t-value-123"),
            "open ~/.docker/config.json: [redacted]"
        );
        assert_eq!(
            r.redact("/home/alex/x /mnt/home/al/x"),
            "/home/alex/x /mnt/home/al/x"
        );
    }
    #[test]
    fn terminal_text_drops_escapes_and_reordering() {
        assert_eq!(
            terminal_safe("\u{1b}[2Jname\u{202E}gpj.exe\u{7}\n\tok"),
            "[2Jnamegpj.exe\n\tok"
        );
        assert!(has_control("a\u{2066}b"));
        assert!(!has_control("candidate v2"));
    }
    proptest! {
        #[test]
        fn terminal_safe_never_emits_controls(input in any::<String>()) {
            let out = terminal_safe(&input);
            prop_assert!(out.chars().all(|c| c == '\n' || c == '\t' || !(c.is_control() || reorders_text(c))));
        }
        #[test]
        fn redaction_never_leaves_a_secret(prefix in ".{0,40}", suffix in ".{0,40}", secret in "[A-Za-z0-9]{8,32}") {
            prop_assume!(!SECRET_PLACEHOLDER.contains(&secret));
            let r = Redactor::new(None, [secret.clone()]);
            let out = r.redact(&format!("{prefix}{secret}{suffix}"));
            prop_assert!(!out.contains(&secret), "{out}");
        }
    }
}
