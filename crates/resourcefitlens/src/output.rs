//! What the program prints. The standard `println!` and `eprintln!` end the program with exit code
//! 101 if a write fails, so `compare --json | head` would lose the real exit code. The macros below
//! replace them in this crate.
use std::io::{ErrorKind, Result, Write};
use std::sync::atomic::{AtomicBool, Ordering};

static INCOMPLETE: AtomicBool = AtomicBool::new(false);

macro_rules! println {
    () => { crate::output::out(format_args!("\n")) };
    ($($arg:tt)*) => { crate::output::out(format_args!("{}\n", format_args!($($arg)*))) };
}
macro_rules! eprintln {
    ($($arg:tt)*) => { crate::output::err(format_args!("{}\n", format_args!($($arg)*))) };
}

/// Prints to stdout. Any failure except a reader that is gone is remembered for `exit_code`.
pub fn out(text: std::fmt::Arguments) {
    if let Some(reason) = failure(std::io::stdout().write_fmt(text))
        && !INCOMPLETE.swap(true, Ordering::Relaxed)
    {
        err(format_args!("\n  The output is incomplete: {reason}\n"));
    }
}

/// Prints to stderr. There is no other place to report a failure of this.
pub fn err(text: std::fmt::Arguments) {
    let _ = std::io::stderr().write_fmt(text);
}

/// `code`, or 2 if the output is incomplete, for example because the disk is full.
pub fn exit_code(code: u8) -> std::process::ExitCode {
    let code = if INCOMPLETE.load(Ordering::Relaxed) {
        2
    } else {
        code
    };
    std::process::ExitCode::from(code)
}

/// A reader that stops early, such as `head`, has what it wants. That is not a failure.
fn failure(result: Result<()>) -> Option<std::io::Error> {
    result.err().filter(|e| e.kind() != ErrorKind::BrokenPipe)
}
