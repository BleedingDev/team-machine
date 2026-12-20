use std::io::Read;
use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{federated::DaemonClient, workflow};
use crate::config_engine::ConfigScope;

#[derive(clap::Subcommand, Debug, Clone)]
pub enum WidgetCommand {
    /// Publish values from a JSON file or stdin.
    Set {
        id: String,
        #[arg(long)]
        project: Option<String>,
        #[arg(long, default_value = "-")]
        file: PathBuf,
    },
    /// Show the widget catalog or one widget's latest data.
    Show { id: Option<String> },
    /// Run a collector once on this machine.
    Run {
        id: String,
        #[arg(long)]
        publish: bool,
    },
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Publication {
    pub scope: String,
    pub widget: String,
    pub result: Result<Value, String>,
}

struct Entry {
    scope: String,
    cwd: PathBuf,
    widget: crate::tree::Widget,
}

fn catalog() -> Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut add = |scope: String,
                   cwd: PathBuf,
                   snapshot: &crate::config_engine::EffectiveConfigSnapshot,
                   kind| {
        if let Some(widgets) = snapshot.widgets.get(&kind) {
            entries.extend(widgets.iter().cloned().map(|widget| Entry {
                widget,
                scope: scope.clone(),
                cwd: cwd.clone(),
            }));
        }
    };
    let global = crate::config_engine::runtime_global_snapshot()?;
    add(
        "global".into(),
        crate::paths::login_home_dir()?,
        &global,
        ConfigScope::Global,
    );
    for project in widget_projects()? {
        let cwd = PathBuf::from(project.git_root.unwrap_or(project.cwd));
        if let Ok(snapshot) = crate::config_engine::runtime_snapshot(&cwd) {
            add(project.project_id, cwd, &snapshot, ConfigScope::Project);
        }
    }
    Ok(entries)
}

pub(crate) fn widget_projects() -> Result<Vec<crate::projects::ProjectRecord>> {
    let machine = crate::machine::Machine::load_or_init()?;
    Ok(crate::projects::configured_projects(Some(machine.id()))
        .into_iter()
        .filter(|project| {
            std::path::Path::new(project.git_root.as_ref().unwrap_or(&project.cwd))
                .join(".team-machine/widgets")
                .is_dir()
        })
        .collect())
}

pub(crate) fn validate(request: Publication) -> Result<Publication> {
    let entry = catalog()?
        .into_iter()
        .find(|entry| {
            entry.scope == request.scope && entry.widget.definition["id"] == request.widget
        })
        .context("unknown widget or scope")?;
    let result = match request.result {
        Ok(data) => Ok(crate::scripts::run_module_json(
            &crate::scripts::package_dir()?.join("src/widgets.ts"),
            json!({"data": data, "actions": entry.widget.definition["actions"], "kinds": entry.widget.kinds}),
            Duration::from_secs(5),
        )?),
        Err(error) => Err(error.chars().take(1024).collect()),
    };
    Ok(Publication { result, ..request })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ActionRequest {
    scope: String,
    widget: String,
    action: String,
    args: std::collections::BTreeMap<String, String>,
}

// a row's action runs its declared script from the widget's own tree, detached,
// so the app returns at once and the next publish shows the outcome
pub(crate) fn start_action(request: ActionRequest) -> Result<()> {
    let entry = catalog()?
        .into_iter()
        .find(|entry| {
            entry.scope == request.scope && entry.widget.definition["id"] == request.widget
        })
        .context("this machine has no checkout with that widget")?;
    let script = entry.widget.definition["actions"][&request.action]["script"]
        .as_str()
        .context("unknown widget action")?
        .to_owned();
    std::thread::spawn(move || {
        if let Err(error) = workflow::run_configured_workflow(
            Some(entry.cwd),
            &script,
            None,
            None,
            request.args.into_iter().collect(),
        ) {
            tracing::warn!(widget = %request.widget, action = %request.action, "widget action failed: {error:#}");
        }
    });
    Ok(())
}

fn collect(entry: &Entry, row: Option<&Value>, publish: bool) -> Result<Value> {
    let output = workflow::run_bun_module(
        &crate::scripts::package_dir()?.join("src/widgets.ts"),
        None,
        json!({
            "ctx": crate::scripts::script_context(&entry.cwd),
            "file": entry.widget.file,
            "kinds": entry.widget.kinds,
            "actions": entry.widget.definition["actions"],
            "previous": row.map(|row| &row["values"]),
            "publish": publish,
        }),
        &workflow::ScriptRunOptions {
            cwd: &entry.cwd,
            timeout: Duration::from_secs(entry.widget.timeout),
            env: &entry.widget.env,
            background: false,
            clean_schedule_env: true,
            scheduled_id: None,
            hook_id: None,
            hook_event: None,
            session_id: None,
        },
        None,
    )?;
    output.result.map_err(anyhow::Error::msg)
}

pub fn run(command: WidgetCommand) -> Result<i32> {
    let client = DaemonClient::load()?;
    let entries = catalog()?;
    let rows: Vec<Value> = if matches!(command, WidgetCommand::Set { .. }) {
        Vec::new()
    } else {
        client.get_json("/api/widgets")?
    };
    let row = |entry: &Entry| {
        rows.iter().find(|row| {
            row["scope"] == entry.scope && row["widget"] == entry.widget.definition["id"]
        })
    };
    let (id, project) = match &command {
        WidgetCommand::Show { id } => {
            let mut reports = Vec::new();
            for entry in &entries {
                let definition = &entry.widget.definition;
                if id.as_ref().is_some_and(|name| definition["id"] != *name) {
                    continue;
                }
                let latest = row(entry);
                let age = latest
                    .and_then(|r| r["published_at_ms"].as_u64())
                    .filter(|ms| *ms > 0)
                    .map(|ms| crate::events::now_ms().saturating_sub(ms));
                let conflict = definition["machines"]
                    .as_array()
                    .is_some_and(|machines| machines.len() > 1);
                reports.push(json!({
                    "scope": entry.scope,
                    "definition": definition,
                    "age_ms": age,
                    "multiple_publishers": conflict,
                    "row": latest,
                }));
            }
            if id.is_some() && reports.is_empty() {
                bail!("unknown widget")
            }
            println!("{}", serde_json::to_string_pretty(&reports)?);
            return Ok(0);
        }
        WidgetCommand::Run { id, .. } => (id, None),
        WidgetCommand::Set { id, project, .. } => (id, project.as_deref()),
    };
    let cwd = std::env::current_dir()?;
    let matches: Vec<_> = entries
        .iter()
        .filter(|e| e.widget.definition["id"] == *id)
        .collect();
    let entry = if let Some(project) = project {
        matches.iter().find(|e| {
            e.scope == project
                || e.cwd == std::path::Path::new(project)
                || e.cwd.file_name().is_some_and(|name| name == project)
        })
    } else {
        matches
            .iter()
            .find(|e| e.scope != "global" && cwd.starts_with(&e.cwd))
            .or_else(|| matches.iter().find(|e| e.scope == "global"))
            .or_else(|| (matches.len() == 1).then(|| &matches[0]))
    }
    .context("unknown or ambiguous widget scope")?;
    let write = |result| -> Result<()> {
        client.post_json::<_, Value>(
            "/api/widgets",
            &Publication {
                scope: entry.scope.clone(),
                widget: id.clone(),
                result,
            },
        )?;
        Ok(())
    };
    match &command {
        WidgetCommand::Set { file, .. } => {
            let reader: Box<dyn Read> = if file.as_os_str() == "-" {
                Box::new(std::io::stdin())
            } else {
                Box::new(std::fs::File::open(file)?)
            };
            let mut bytes = Vec::new();
            reader.take(32769).read_to_end(&mut bytes)?;
            if bytes.len() > 32768 {
                bail!("widget publish exceeds 32 KB")
            }
            write(Ok(serde_json::from_slice(&bytes)?))?;
        }
        WidgetCommand::Run { publish, .. } => {
            if entry.widget.definition["every"].is_null() {
                bail!("widget has no collector")
            }
            let result = collect(entry, row(entry), *publish).and_then(|data| {
                if *publish {
                    write(Ok(data.clone()))?;
                }
                Ok(data)
            });
            if *publish && let Err(error) = &result {
                write(Err(format!("{error:#}")))?;
            }
            println!("{}", serde_json::to_string_pretty(&result?)?);
        }
        WidgetCommand::Show { .. } => unreachable!(),
    }
    Ok(0)
}
