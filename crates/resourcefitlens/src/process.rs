//! Starting child processes one at a time.
use std::{
    io,
    sync::{Mutex, PoisonError},
};
use tokio::process::{Child, Command};

static STARTING: Mutex<()> = Mutex::new(());

/// Starts `command` while no other child process is starting.
///
/// macOS cannot create a pipe that is closed in child processes from the beginning; the standard
/// library marks it right after creating it. A process that another thread starts in between
/// inherits the pipe. The stats streams run as long as the load generator does, so if one of them
/// holds the generator's pipe, the end of the input or output never arrives and the trial hangs
/// until its timeout.
pub fn spawn(command: &mut Command) -> io::Result<Child> {
    let _starting = STARTING.lock().unwrap_or_else(PoisonError::into_inner);
    command.spawn()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        process::Stdio,
        time::{Duration, Instant},
    };

    fn piped(program: &str, args: &[&str]) -> Command {
        let mut command = Command::new(program);
        command
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        command
    }

    /// Like a measured phase: two streams that keep running start next to the load generator.
    /// The pipe can only leak within a few microseconds, so the test tries many distances.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_running_stream_never_holds_a_pipe_of_the_load_generator() {
        for round in 0..300 {
            let stream =
                || tokio::spawn(async { spawn(&mut piped("/bin/sleep", &["60"])).unwrap() });
            let streams = [stream(), stream()];
            let distance = Duration::from_micros(round % 15 * 3);
            let started = Instant::now();
            while started.elapsed() < distance {
                std::hint::spin_loop();
            }
            let mut generator = spawn(&mut piped("/bin/cat", &[])).unwrap();
            drop(generator.stdin.take());
            tokio::time::timeout(Duration::from_secs(10), generator.wait_with_output())
                .await
                .unwrap_or_else(|_| panic!("round {round}: a stream holds a pipe of the generator"))
                .unwrap();
            for stream in streams {
                stream.await.unwrap().kill().await.unwrap();
            }
        }
    }
}
