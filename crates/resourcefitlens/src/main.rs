// First, so that its macros apply to every module.
#[macro_use]
mod output;
mod api;
mod assets;
mod brief;
mod folder;
mod mcp;
mod model;
mod preflight;
mod privacy;
mod process;
mod progress;
mod runner;
mod runs;
mod server;
mod stats;
mod workload;
include!("common.rs");
use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::path::PathBuf;
#[derive(Parser)]
#[command(
    version,
    about = "Compare releases under explicit resource budgets.",
    after_help = "Start: resourcefitlens demo\nSample data is illustrative. The experimental Docker runner is opt-in and needs Docker plus the local grafana/k6:1.0.0 image.\n\nEXIT CODES (compare, run)\n  0  pass: every budget decided, no regression\n  1  regression: a budget where the baseline passed and the candidate failed\n  2  inconclusive evidence, an incomplete or cancelled run, invalid input, or an operational failure\n     (inconclusive wins over regression; see verdict in --json)"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}
#[derive(Clone, Copy, PartialEq, Eq, clap::ValueEnum)]
enum ProgressFormat {
    /// One line per trial, for people
    Text,
    /// Every trial and every step, for programs
    Json,
}
#[derive(Subcommand)]
enum Commands {
    /// Analyze a versioned evidence bundle without running its contents
    Compare {
        /// Experiment evidence, for example the file `run --output` saved
        input: PathBuf,
        /// Print the report as JSON on stdout (schema: `resourcefitlens schema`)
        #[arg(long)]
        json: bool,
        /// Print a short JSON answer without single trials (schema: `resourcefitlens schema
        /// --contract brief`)
        #[arg(long, conflicts_with_all = ["json", "open"])]
        brief: bool,
        /// With --brief, show only this budget, together with its trials
        #[arg(long, requires = "brief", value_name = "ID")]
        budget: Option<String>,
        /// Then serve the report in the local inspector
        #[arg(long)]
        open: bool,
        /// Also save the report to this new file; existing files are never replaced
        #[arg(long)]
        output: Option<PathBuf>,
        /// Save --output as a self-contained HTML document instead of JSON
        #[arg(long)]
        html: bool,
        /// With --open, print the session link instead of opening a browser
        #[arg(long)]
        no_browser: bool,
        /// With --open, the local port (0 picks a free one)
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Open clearly labeled illustrative data
    Demo {
        /// Print the session link instead of opening a browser
        #[arg(long)]
        no_browser: bool,
        /// The local port (0 picks a free one)
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Validate a Docker/k6 plan without starting anything
    Plan {
        /// Plan file (schema: `resourcefitlens schema --contract plan`)
        config: PathBuf,
    },
    /// Experimental: execute a trusted plan against a local Docker engine
    Run {
        /// Plan file; check it first with `resourcefitlens plan`
        config: PathBuf,
        /// New file for the experiment evidence; read it with `resourcefitlens compare`
        #[arg(long)]
        output: PathBuf,
        /// Confirm that you reviewed the plan: its images and workload will run
        #[arg(long)]
        trust: bool,
        /// What to print on stderr while it runs. `json` prints one JSON object per line
        /// (schema: `resourcefitlens schema --contract progress`)
        #[arg(long, value_enum, default_value_t = ProgressFormat::Text)]
        progress: ProgressFormat,
    },
    /// Serve the inspector with reviewed plans; with --allow-runs the browser may start them
    Session {
        /// A plan to offer; repeat for up to 16. Read and validated once, now.
        #[arg(long = "plan", required = true)]
        plans: Vec<PathBuf>,
        /// Existing folder that receives each run's evidence, ledger and checkpoint
        #[arg(long)]
        output_dir: PathBuf,
        /// Let the browser start these plans after per-plan consent (runs local images)
        #[arg(long)]
        allow_runs: bool,
        /// Print the session link instead of opening a browser
        #[arg(long)]
        no_browser: bool,
        /// The local port (0 picks a free one)
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Recover only resources with matching names and ownership labels
    Cleanup {
        /// The <output>.owned.json file an interrupted run left behind
        #[arg(long)]
        ledger: PathBuf,
    },
    /// Serve read-only tools to a coding agent over MCP (stdin and stdout)
    #[command(
        after_help = "Example:\n  claude mcp add resourcefitlens -- resourcefitlens mcp\n  codex mcp add resourcefitlens -- resourcefitlens mcp\n\nThe tools check plans and compare saved evidence inside the project folder. They never contact Docker and cannot run a plan."
    )]
    Mcp {
        /// Project folder. Files outside it are never read. Without it: the folder that is open
        /// in the client if it says so, otherwise the current folder
        #[arg(long, env = "CLAUDE_PROJECT_DIR")]
        root: Option<PathBuf>,
    },
    /// Emit a JSON Schema for frontend and tooling contracts
    Schema {
        /// `report` is the portable report format; `api` covers local API payloads;
        /// `plan` is the input of `plan`, `run` and `session`; `brief` is `compare --brief`;
        /// `progress` is one line of `run --progress json`
        #[arg(long, default_value = "report", value_parser = ["report", "api", "plan", "brief", "progress"])]
        contract: String,
    },
}
#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Cli::parse()).await {
        Ok(code) => output::exit_code(code),
        Err(e) => {
            eprintln!(
                "\n  ResourceFitLens couldn't complete this request.\n\n  {}\n",
                safe(&format!("{e:#}"))
            );
            std::process::ExitCode::from(2)
        }
    }
}
async fn run(cli: Cli) -> Result<u8> {
    match cli.command {
        Commands::Schema { contract } => {
            let schema = match contract.as_str() {
                "api" => schemars::schema_for!(api::ApiContract),
                "brief" | "progress" => {
                    let mut schema = if contract == "brief" {
                        schemars::schema_for!(brief::Brief)
                    } else {
                        schemars::schema_for!(progress::ProgressLine)
                    }
                    .to_value();
                    brief::standard_formats(&mut schema);
                    println!("{}", serde_json::to_string_pretty(&schema)?);
                    return Ok(0);
                }
                "plan" => schemars::schema_for!(runner::Plan),
                _ => schemars::schema_for!(model::Report),
            };
            println!("{}", serde_json::to_string_pretty(&schema)?);
            Ok(0)
        }
        Commands::Mcp { root } => {
            mcp::serve(root.as_deref()).await?;
            Ok(0)
        }
        Commands::Demo { no_browser, port } => {
            let r = model::analyze(read(&assets::Assets::locate()?.sample)?)?;
            server::serve(r, runs::Runs::analysis_only(), port, no_browser, false).await?;
            Ok(0)
        }
        Commands::Session {
            plans,
            output_dir,
            allow_runs,
            no_browser,
            port,
        } => {
            let runs = runs::Runs::load(&plans, &output_dir, allow_runs).await?;
            // The inspector opens on the illustrative sample until a run records evidence.
            let r = model::analyze(read(&assets::Assets::locate()?.sample)?)?;
            server::serve(r, runs, port, no_browser, false).await?;
            Ok(0)
        }
        Commands::Compare {
            input,
            json,
            brief: short,
            budget,
            open,
            output,
            html,
            no_browser,
            port,
        } => {
            let report = model::analyze(read(&input)?)?;
            // Before anything is saved: an unknown budget must not leave a report behind.
            let short = short
                .then(|| brief::brief(&report, budget.as_deref()))
                .transpose()?;
            if let Some(path) = output {
                let shown = safe(&path.display().to_string());
                write_report(&report, &path, html).map_err(|e| {
                    let exists = e.downcast_ref::<std::io::Error>().map(std::io::Error::kind)
                        == Some(std::io::ErrorKind::AlreadyExists);
                    if exists {
                        anyhow::anyhow!(
                            "{shown} already exists. Existing files are never replaced; choose a new --output path."
                        )
                    } else {
                        e.context(format!("The report could not be saved to {shown}"))
                    }
                })?;
                // stdout stays free for the comparison or its JSON.
                eprintln!("  Report saved to {shown}");
            }
            if let Some(short) = short {
                println!("{}", serde_json::to_string_pretty(&short)?)
            } else if json {
                println!("{}", serde_json::to_string_pretty(&report)?)
            } else {
                render(&report);
            }
            let code = report.verdict.exit_code;
            if open {
                // With --json, stdout holds only the report; the session link goes to stderr.
                server::serve(report, runs::Runs::analysis_only(), port, no_browser, json).await?;
            }
            Ok(code)
        }
        Commands::Plan { config } => {
            let mut p: runner::Plan = serde_json::from_value(read(&config)?)?;
            runner::load_workload(&mut p, &config)?;
            runner::validate(&p)?;
            println!(
                "{}",
                serde_json::to_string_pretty(
                    &serde_json::json!({"status":"validated (no Docker operations)","totalTrials":p.total_trials(),"work":runner::work_summary(&p),"plan":p,"limits":"CPU quotas, not dedicated cores. One HTTP target per trial; no supporting services. A workload script runs only after run --trust."})
                )?
            );
            Ok(0)
        }
        Commands::Run {
            config,
            output,
            trust,
            progress: ProgressFormat::Text,
        } => {
            let p = trusted_plan(&config, trust)?;
            execute(p, &output, &terminal_progress).await
        }
        Commands::Run {
            config,
            output,
            trust,
            progress: ProgressFormat::Json,
        } => {
            let mut lines = progress::Lines::new(progress::stderr);
            let result = match trusted_plan(&config, trust) {
                Ok(p) => {
                    lines.start(p.total_trials());
                    execute(p, &output, &|event| lines.apply(event)).await
                }
                Err(e) => Err(e),
            };
            // The last line carries the error, so stderr stays JSON to the end.
            lines.finish(&result);
            Ok(result.unwrap_or(2))
        }
        Commands::Cleanup { ledger } => {
            let value: runner::Ledger =
                serde_json::from_value(read(&ledger).with_context(|| {
                    format!(
                        "Ownership ledger {} could not be read",
                        safe(&ledger.display().to_string())
                    )
                })?)
                .context("The ownership ledger is not valid; inspect resources manually")?;
            let report = runner::cleanup(&value).await?;
            println!("\n  ResourceFitLens · cleanup for run {}\n", value.run_id);
            for item in &report.removed {
                println!("  removed   {item}");
            }
            for item in &report.absent {
                println!("  absent    {item}");
            }
            for item in &report.residual {
                println!("  REMAINS   {item}");
            }
            if let Some(name) = &value.checkpoint {
                let partial = ledger.with_file_name(name);
                if partial.is_file() {
                    println!(
                        "\n  Partial evidence from the interrupted run: {}\n  It is inconclusive by design. Inspect it with: resourcefitlens compare {}",
                        safe(&partial.display().to_string()),
                        safe(&partial.display().to_string())
                    );
                }
            }
            if report.complete() {
                println!(
                    "\n  No owned resources remain. The ledger was retained for review; delete it when done.\n"
                );
                Ok(0)
            } else {
                eprintln!(
                    "\n  Some resources were not removed (see REMAINS). Nothing outside this run was touched. Resolve them, then repeat this command.\n"
                );
                Ok(2)
            }
        }
    }
}
fn trusted_plan(config: &std::path::Path, trust: bool) -> Result<runner::Plan> {
    anyhow::ensure!(
        trust,
        "Review the plan and local images, then use --trust to allow Docker execution"
    );
    let mut p: runner::Plan = serde_json::from_value(read(config)?)?;
    runner::load_workload(&mut p, config)?;
    runner::validate(&p)?;
    Ok(p)
}
async fn execute(
    p: runner::Plan,
    output: &std::path::Path,
    progress: runner::Progress<'_>,
) -> Result<u8> {
    let e = runner::run(p, output, runner::interrupted(), progress).await?;
    let report = model::analyze(serde_json::to_value(e)?)?;
    render(&report);
    Ok(report.verdict.exit_code)
}
/// The terminal view of a CLI run's progress; stdout stays reserved for the summary.
fn terminal_progress(event: runner::Event) {
    match event {
        runner::Event::Pinned(c) => eprintln!(
            "  Docker context: {} · {} · Engine {} / API {} · {} CPUs / {} bytes · {} · cgroup {}",
            safe(&c.context),
            safe(&privacy::Redactor::from_env().redact(&c.endpoint)),
            c.engine_version,
            c.api_version,
            c.cpus,
            c.memory_bytes,
            c.architecture,
            c.cgroup_version
        ),
        runner::Event::Trial {
            budget,
            variant,
            repetition,
        } => eprintln!(
            "  {} MiB / {} CPU · {variant} · repetition {repetition}",
            budget.memory_mi_b, budget.cpu
        ),
        _ => {}
    }
}
fn render(r: &model::Report) {
    use std::io::IsTerminal;
    let color = std::io::stdout().is_terminal() && std::env::var_os("NO_COLOR").is_none();
    let accent = if color { "\x1b[38;5;117m" } else { "" };
    let reset = if color { "\x1b[0m" } else { "" };
    println!(
        "\n  {accent}▥ ResourceFitLens{reset} · release budget comparison\n\n  {}\n  Source: {}\n",
        safe(&r.experiment.name),
        safe(&r.experiment.source)
    );
    if r.experiment.completion != model::Completion::Complete {
        println!(
            "  Capture {}: {} repetitions were planned per version and budget.\n",
            r.experiment.completion, r.experiment.planned_repetitions
        );
    }
    for c in &r.cells {
        println!(
            "  {:>4} MiB / {:>3} CPU  {:<13} → {:<13}\n  {}\n",
            c.budget.memory_mi_b, c.budget.cpu, c.baseline.outcome, c.candidate.outcome, c.title
        );
        // Terminal target evidence (OOM kills, failed exits) without needing --json.
        for (variant, g) in [("baseline", &c.baseline), ("candidate", &c.candidate)] {
            let oom = g
                .trials
                .iter()
                .filter(|t| t.trial.oom_killed == Some(true))
                .count();
            let exited = g
                .trials
                .iter()
                .filter(|t| {
                    t.trial.oom_killed != Some(true) && t.trial.exit_code.is_some_and(|x| x != 0)
                })
                .count();
            if oom + exited > 0 {
                println!(
                    "    {variant}: {} of {} trials OOM-killed, {} exited unsuccessfully",
                    oom,
                    g.trials.len(),
                    exited
                );
            }
        }
        if c.outcome == model::CellOutcome::Inconclusive {
            for (variant, g) in [("baseline", &c.baseline), ("candidate", &c.candidate)] {
                if g.outcome == model::GroupOutcome::Inconclusive {
                    println!("    {variant}: {}", g.reason);
                }
            }
            println!();
        }
    }
    println!(
        "  {accent}Verdict: {}{reset} (exit {})\n  {}\n",
        r.verdict.outcome, r.verdict.exit_code, r.verdict.summary
    );
    println!(
        "  Policy: {} valid trials, ≤{} failures, p95 ≤{}ms, error rate ≤{}%\n",
        r.experiment.policy.min_valid_trials,
        r.experiment.policy.allowed_failures,
        r.experiment.policy.p95_max_ms,
        r.experiment.policy.error_rate_max * 100.
    );
    for w in &r.warnings {
        println!("  {}", safe(w));
    }
    println!();
}
