mod api;
mod assets;
mod model;
mod preflight;
mod privacy;
mod runner;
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
#[derive(Subcommand)]
enum Commands {
    /// Analyze a versioned evidence bundle without running its contents
    Compare {
        input: PathBuf,
        #[arg(long)]
        json: bool,
        #[arg(long)]
        open: bool,
        #[arg(long)]
        output: Option<PathBuf>,
        #[arg(long)]
        html: bool,
        #[arg(long)]
        no_browser: bool,
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Open clearly labeled illustrative data
    Demo {
        #[arg(long)]
        no_browser: bool,
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Validate a Docker/k6 plan without starting anything
    Plan { config: PathBuf },
    /// Experimental: execute a trusted plan against a local Docker engine
    Run {
        config: PathBuf,
        #[arg(long)]
        output: PathBuf,
        #[arg(long)]
        trust: bool,
    },
    /// Recover only resources with matching names and ownership labels
    Cleanup {
        #[arg(long)]
        ledger: PathBuf,
    },
    /// Emit a JSON Schema for frontend and tooling contracts
    Schema {
        /// `report` is the portable report format; `api` covers local API payloads
        #[arg(long, default_value = "report", value_parser = ["report", "api"])]
        contract: String,
    },
}
#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Cli::parse()).await {
        Ok(code) => std::process::ExitCode::from(code),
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
            let schema = if contract == "api" {
                schemars::schema_for!(api::ApiContract)
            } else {
                schemars::schema_for!(model::Report)
            };
            println!("{}", serde_json::to_string_pretty(&schema)?);
            Ok(0)
        }
        Commands::Demo { no_browser, port } => {
            let r = model::analyze(read(&assets::Assets::locate()?.sample)?)?;
            server::serve(r, port, no_browser, false).await?;
            Ok(0)
        }
        Commands::Compare {
            input,
            json,
            open,
            output,
            html,
            no_browser,
            port,
        } => {
            let report = model::analyze(read(&input)?)?;
            if let Some(path) = output {
                write_report(&report, &path, html)?;
            }
            if json {
                println!("{}", serde_json::to_string_pretty(&report)?)
            } else {
                render(&report);
            }
            let code = report.verdict.exit_code;
            if open {
                // With --json, stdout holds only the report; the session link goes to stderr.
                server::serve(report, port, no_browser, json).await?;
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
                    &serde_json::json!({"status":"validated (no Docker operations)","totalTrials":p.budgets.len()*p.repetitions*2,"work":runner::work_summary(&p),"plan":p,"limits":"CPU quotas, not dedicated cores. One HTTP target per trial; no supporting services. A workload script runs only after run --trust."})
                )?
            );
            Ok(0)
        }
        Commands::Run {
            config,
            output,
            trust,
        } => {
            anyhow::ensure!(
                trust,
                "Review the plan and local images, then use --trust to allow Docker execution"
            );
            let mut p: runner::Plan = serde_json::from_value(read(&config)?)?;
            runner::load_workload(&mut p, &config)?;
            let e = runner::run(p, &output).await?;
            let report = model::analyze(serde_json::to_value(e)?)?;
            render(&report);
            Ok(report.verdict.exit_code)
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
