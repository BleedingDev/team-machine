use std::io::Read;
use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{federated::DaemonClient, workflow};
use crate::config_engine::ConfigScope;

#[derive(clap::Subcommand, Debug, Clone)]
pub enum PluginCommand {
    /// Set one of a plugin's values, as JSON, keeping its other values.
    Set {
        plugin: String,
        key: String,
        /// The value as JSON; `-` reads it from stdin.
        value: String,
        #[arg(long)]
        project: Option<String>,
    },
    /// Show the plugin catalog or one plugin's latest values.
    Show { plugin: Option<String> },
    /// Run a plugin's collector once on this machine.
    Run {
        plugin: String,
        #[arg(long)]
        publish: bool,
    },
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Publication {
    pub scope: String,
    pub plugin: String,
    // a single value set from the command line, merged into the plugin's other values
    #[serde(default)]
    pub key: Option<String>,
    pub result: Result<Value, String>,
}

struct Entry {
    scope: String,
    cwd: PathBuf,
    plugin: crate::tree::Plugin,
}

fn catalog() -> Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut add = |scope: String,
                   cwd: PathBuf,
                   snapshot: &crate::config_engine::EffectiveConfigSnapshot,
                   kind| {
        if let Some(plugins) = snapshot.plugins.get(&kind) {
            entries.extend(plugins.iter().cloned().map(|plugin| Entry {
                plugin,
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
    for project in plugin_projects()? {
        let scope = crate::projects::fleet_project_id(&project);
        let cwd = PathBuf::from(project.git_root.unwrap_or(project.cwd));
        if let Ok(snapshot) = crate::config_engine::runtime_snapshot(&cwd) {
            add(scope, cwd, &snapshot, ConfigScope::Project);
        }
    }
    Ok(entries)
}

pub(crate) fn plugin_projects() -> Result<Vec<crate::projects::ProjectRecord>> {
    let machine = crate::machine::Machine::load_or_init()?;
    Ok(crate::projects::configured_projects(Some(machine.id()))
        .into_iter()
        .filter(|project| {
            std::path::Path::new(project.git_root.as_ref().unwrap_or(&project.cwd))
                .join(".team-machine/plugins")
                .is_dir()
        })
        .collect())
}

pub(crate) fn validate(request: Publication) -> Result<Publication> {
    let entry = catalog()?
        .into_iter()
        .find(|entry| {
            entry.scope == request.scope && entry.plugin.definition["id"] == request.plugin
        })
        .context("unknown plugin or scope")?;
    let result = match request.result {
        Ok(data) => Ok(crate::scripts::run_module_json(
            &crate::scripts::package_dir()?.join("src/plugins.ts"),
            json!({"data": data, "actions": entry.plugin.definition["actions"], "kinds": entry.plugin.kinds}),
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
    plugin: String,
    action: String,
    args: std::collections::BTreeMap<String, String>,
}

// a row's action runs its declared script from the plugin's own tree, detached,
// so the app returns at once and the next publish shows the outcome
pub(crate) fn start_action(request: ActionRequest) -> Result<()> {
    let entry = catalog()?
        .into_iter()
        .find(|entry| {
            entry.scope == request.scope && entry.plugin.definition["id"] == request.plugin
        })
        .context("this machine has no checkout with that plugin")?;
    let script = entry.plugin.definition["actions"][&request.action]["script"]
        .as_str()
        .context("unknown plugin action")?
        .to_owned();
    std::thread::spawn(move || {
        if let Err(error) = workflow::run_configured_workflow(
            Some(entry.cwd),
            &script,
            None,
            None,
            request.args.into_iter().collect(),
        ) {
            tracing::warn!(plugin = %request.plugin, action = %request.action, "plugin action failed: {error:#}");
        }
    });
    Ok(())
}

fn collect(entry: &Entry, row: Option<&Value>, publish: bool) -> Result<Value> {
    let output = workflow::run_bun_module(
        &crate::scripts::package_dir()?.join("src/plugins.ts"),
        None,
        json!({
            "ctx": crate::scripts::script_context(&entry.cwd),
            "file": entry.plugin.file,
            "kinds": entry.plugin.kinds,
            "actions": entry.plugin.definition["actions"],
            "previous": row.map(|row| &row["values"]),
            "publish": publish,
        }),
        &workflow::ScriptRunOptions {
            cwd: &entry.cwd,
            timeout: Duration::from_secs(entry.plugin.timeout),
            env: &entry.plugin.env,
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

pub fn run(command: PluginCommand) -> Result<i32> {
    let client = DaemonClient::load()?;
    let entries = catalog()?;
    let rows: Vec<Value> = if matches!(command, PluginCommand::Set { .. }) {
        Vec::new()
    } else {
        client.get_json("/api/plugins")?
    };
    let row = |entry: &Entry| {
        rows.iter().find(|row| {
            row["scope"] == entry.scope && row["plugin"] == entry.plugin.definition["id"]
        })
    };
    let (id, project) = match &command {
        PluginCommand::Show { plugin } => {
            let mut reports = Vec::new();
            for entry in &entries {
                let definition = &entry.plugin.definition;
                if plugin
                    .as_ref()
                    .is_some_and(|name| definition["id"] != *name)
                {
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
            if plugin.is_some() && reports.is_empty() {
                bail!("unknown plugin")
            }
            println!("{}", serde_json::to_string_pretty(&reports)?);
            return Ok(0);
        }
        PluginCommand::Run { plugin, .. } => (plugin, None),
        PluginCommand::Set {
            plugin, project, ..
        } => (plugin, project.as_deref()),
    };
    let cwd = std::env::current_dir()?;
    let matches: Vec<_> = entries
        .iter()
        .filter(|e| e.plugin.definition["id"] == *id)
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
    .context("unknown or ambiguous plugin scope")?;
    let write = |key: Option<String>, result| -> Result<()> {
        client.post_json::<_, Value>(
            "/api/plugins",
            &Publication {
                scope: entry.scope.clone(),
                plugin: id.clone(),
                key,
                result,
            },
        )?;
        Ok(())
    };
    match &command {
        PluginCommand::Set { key, value, .. } => {
            let mut text = value.clone();
            if text == "-" {
                text.clear();
                std::io::stdin().take(32769).read_to_string(&mut text)?;
            }
            if text.len() > 32768 {
                bail!("plugin value exceeds 32 KB")
            }
            let value: Value = serde_json::from_str(&text).context("the value must be JSON")?;
            write(Some(key.clone()), Ok(json!({ "values": { key: value } })))?;
        }
        PluginCommand::Run { publish, .. } => {
            if entry.plugin.definition["every"].is_null() {
                bail!("plugin has no collector")
            }
            let result = collect(entry, row(entry), *publish).and_then(|data| {
                if *publish {
                    write(None, Ok(data.clone()))?;
                }
                Ok(data)
            });
            if *publish && let Err(error) = &result {
                write(None, Err(format!("{error:#}")))?;
            }
            println!("{}", serde_json::to_string_pretty(&result?)?);
        }
        PluginCommand::Show { .. } => unreachable!(),
    }
    Ok(0)
}
