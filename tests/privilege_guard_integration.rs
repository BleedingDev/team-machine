use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::Path;
use std::process::{Command, Output, Stdio};

fn isolated(home: &Path, runner: &str, model: &str, effort: &str, role: &str) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_tm"));
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("TM_") {
            command.env_remove(key);
        }
    }
    command
        .env("HOME", home)
        .env("TM_HOME", home)
        .env("TM_SESSION", "p90001")
        .env("TM_RUNNER", runner)
        .env("TM_PERMISSIONS", role)
        .env(
            "TM_RUNNER_OPTIONS",
            serde_json::json!({"model": model, "effort": effort}).to_string(),
        )
        .current_dir(home);
    // the privilege gate reads size from the daemon-written record only, so
    // the fixture stamps the same launch facts there, as the daemon would at
    // spawn; the env above is caller-controlled and carries no authority.
    let sessions = home.join("sessions");
    std::fs::create_dir_all(&sessions).unwrap();
    std::fs::write(
        sessions.join("p90001.json"),
        serde_json::json!({
            "id": "p90001",
            "permissions": role,
            "runner": runner,
            "runner_options": {"model": model, "effort": effort},
            "pid": std::process::id(),
            "command": [runner],
            "cwd": home,
            "started_at_ms": 1,
        })
        .to_string(),
    )
    .unwrap();
    // the isolated home's tree: the fixture's large models and hookless runner, and its root guards.
    let rules = home.join("config/rules");
    std::fs::create_dir_all(&rules).unwrap();
    let privilege = toml::from_str::<toml::Table>(include_str!("fixtures/example-policy.toml"))
        .unwrap()["privilege"]
        .clone();
    std::fs::write(
        rules.join("launch.ts"),
        format!(
            "import {{ defineRule }} from 'team-machine'\nexport default defineRule({{ privilege: {} }})\n",
            serde_json::to_string(&privilege).unwrap()
        ),
    )
    .unwrap();
    std::fs::write(
        rules.join("root.guards.json"),
        include_str!("fixtures/root-approval.guards.json"),
    )
    .unwrap();
    std::fs::write(
        rules.join("tool-call.ts"),
        "import { defineRule } from 'team-machine'\nimport guards from './root.guards.json'\nexport default defineRule<'tool-call'>({ guards })\n",
    )
    .unwrap();
    command
}

fn hook(mut command: Command, text: &str) -> serde_json::Value {
    use std::io::Write;
    let mut child = command
        .args(["_policy-check", "--event", "PreToolUse", "--tool", "Bash"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(text.as_bytes())
        .unwrap();
    let result = child.wait_with_output().unwrap();
    assert!(result.status.success(), "{result:?}");
    serde_json::from_slice(&result.stdout).unwrap()
}

fn shims(home: &Path) -> String {
    let guard = home.join("guard");
    let real = home.join("real");
    std::fs::create_dir(&guard).unwrap();
    std::fs::create_dir(&real).unwrap();
    symlink(env!("CARGO_BIN_EXE_tm"), guard.join("tm")).unwrap();
    for name in ["sudo", "doas", "su", "osascript"] {
        let path = guard.join(name);
        std::fs::write(&path, include_str!("../src/command_guard.sh")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = real.join(name);
        std::fs::write(&path, "#!/bin/sh\nprintf 'fixture executed\\n'\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    format!("{}:{}:/usr/bin:/bin", guard.display(), real.display())
}

fn shim(mut command: Command, home: &Path, path: &str, name: &str, args: &[&str]) -> Output {
    command.env("PATH", path);
    // use the same isolated environment for the shim process, without ever
    // invoking a real privilege-escalating binary.
    let mut shell = Command::new(home.join("guard").join(name));
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("TM_") {
            shell.env_remove(key);
        }
    }
    for (key, value) in command.get_envs() {
        match value {
            Some(value) => {
                shell.env(key, value);
            }
            None => {
                shell.env_remove(key);
            }
        }
    }
    shell.current_dir(home).args(args).output().unwrap()
}

fn answer(home: &Path, item: &str, text: &str, session: Option<&str>) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_tm"));
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("TM_") {
            command.env_remove(key);
        }
    }
    if let Some(session) = session {
        command.env("TM_SESSION", session);
    }
    command
        .env("HOME", home)
        .env("TM_HOME", home)
        .current_dir(home)
        .args(["session", "inbox", "answer", item, text])
        .output()
        .unwrap()
}

fn requested(verdict: &serde_json::Value) -> String {
    assert_eq!(verdict["decision"], "block", "{verdict}");
    request_id(verdict["reason"].as_str().unwrap())
}

fn request_id(reason: &str) -> String {
    let (_, rest) = reason
        .split_once("Approval requested from the owner as ")
        .unwrap_or_else(|| panic!("no approval request in {reason}"));
    rest.split(':').next().unwrap().to_string()
}

#[test]
fn root_commands_wait_for_the_owners_one_time_or_session_approval() {
    let fixture = tempfile::tempdir().unwrap();
    let home = fixture.path();
    let path = shims(home);
    let large = || isolated(home, "codex", "gpt-6.1-alpha", "high", "global:worker");

    // a model the policy does not let ask is refused outright, with no request.
    let small = hook(
        isolated(home, "codex", "claude-sonnet-5-5", "medium", "global:admin"),
        "sudo -n true",
    );
    assert_eq!(small["decision"], "block");
    assert!(
        small["reason"]
            .as_str()
            .unwrap()
            .contains("refused for this model")
    );
    assert!(
        hook(large(), "echo 'sudo is text' && ls")["decision"] != "block",
        "a command that does not escalate is never held"
    );

    let first = requested(&hook(large(), "sudo -n true"));
    assert_eq!(
        requested(&hook(large(), "sudo -n true")),
        first,
        "a rerun reuses the open request"
    );
    // the hook judged what this session typed, so its PATH guard lets the run through.
    assert_eq!(
        shim(large(), home, &path, "sudo", &["-n", "true"]).stdout,
        b"fixture executed\n"
    );

    // an agent cannot approve its own command.
    assert!(
        !answer(home, &first, "Allow once", Some("p90001"))
            .status
            .success()
    );
    assert!(answer(home, &first, "Allow once", None).status.success());
    assert_eq!(hook(large(), "sudo -n true")["decision"], "allow");
    let second = requested(&hook(large(), "sudo -n true"));
    assert_ne!(second, first, "an allow-once admits one run");

    assert!(answer(home, &second, "Deny", None).status.success());
    let denied = hook(large(), "sudo -n true");
    assert_eq!(denied["decision"], "block");
    assert!(
        denied["reason"].as_str().unwrap().contains("Deny"),
        "{denied}"
    );

    // a hookless harness is asked at its PATH guard; a session allow covers every root command.
    let hookless = || {
        isolated(
            home,
            "shim-fixture",
            "gpt-6.1-alpha",
            "high",
            "global:worker",
        )
    };
    let held = shim(hookless(), home, &path, "sudo", &["-n", "id"]);
    assert_eq!(held.status.code(), Some(1));
    assert!(held.stdout.is_empty());
    let item = request_id(&String::from_utf8_lossy(&held.stderr));
    assert!(
        answer(home, &item, "Allow for this session", None)
            .status
            .success()
    );
    for _ in 0..2 {
        let result = shim(hookless(), home, &path, "sudo", &["-n", "id"]);
        assert_eq!(result.stdout, b"fixture executed\n", "{result:?}");
    }
    assert_eq!(hook(large(), "doas ls /var/root")["decision"], "allow");
}
