//! timing admission samples the host without requiring a daemon placement cache.
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

fn isolated_tm(home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_tm"));
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("TM_") || key == "LINUX_BUILD_SCOPE" {
            command.env_remove(key);
        }
    }
    command
        .env("HOME", home)
        .env("TM_HOME", home.join("state"))
        .current_dir(home)
        .stdin(Stdio::null());
    command
}

#[test]
fn quiet_waits_for_foreign_cpu_and_releases_contended_admission() {
    let home = tempfile::tempdir().unwrap();
    let state = home.path().join("state");
    fs::create_dir_all(state.join("config")).unwrap();
    fs::write(
        state.join("settings.json"),
        r#"{"machines":{"defaults":{"quiet_patience_secs":1}}}"#,
    )
    .unwrap();
    let sentinel = home.path().join("must-not-start");
    // this sibling has no grant in the disposable state. even --min-idle 0
    // must not turn an empty registry into evidence that its host is quiet.
    let mut foreign = Command::new("/bin/sh")
        .args(["-c", "while :; do :; done"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let quiet = isolated_tm(home.path())
        .args([
            "run",
            "--window",
            "quiet",
            "--param",
            "min_idle=0",
            "--wait-timeout",
            "8s",
            "--max",
            "2s",
            "--",
            "/usr/bin/touch",
        ])
        .arg(&sentinel)
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let registry = state.join("windows/state.json");
    let until = Instant::now() + Duration::from_secs(5);
    let queued = loop {
        if fs::read(&registry)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            .is_some_and(|windows| windows["pending"][0]["kind"] == "quiet")
        {
            break true;
        }
        if Instant::now() >= until {
            break false;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    // the first build can take the noise-yield turn. the second waits behind quiet.
    let builds: Vec<_> = (0..2)
        .map(|_| {
            isolated_tm(home.path())
                .args([
                    "run",
                    "--window",
                    "heavy",
                    "--here",
                    "--cores",
                    "1",
                    "--wait-timeout",
                    "8s",
                    "--",
                    "/usr/bin/true",
                ])
                .stderr(Stdio::piped())
                .spawn()
                .unwrap()
        })
        .collect();
    let output = quiet.wait_with_output();
    let _ = foreign.kill();
    foreign.wait().unwrap();
    for build in builds {
        let result = build.wait_with_output().unwrap();
        assert!(result.status.success(), "{result:?}");
    }
    let output = output.unwrap();
    assert!(queued, "{output:?}");
    assert_eq!(output.status.code(), Some(75), "{output:?}");
    assert!(
        !sentinel.exists(),
        "foreign work must drain before command start"
    );
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("outside-tree"),
        "quiet admission requires an outside-tree sample: {output:?}"
    );
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("Removed a pending quiet request"),
        "a quiet request blocked by noise must give later builds their turn: {output:?}"
    );
    assert!(!state.join("placement_cache.json").exists());
    let windows: serde_json::Value = serde_json::from_slice(&fs::read(registry).unwrap()).unwrap();
    assert_eq!(windows["grants"], serde_json::json!([]));
    assert_eq!(windows["pending"], serde_json::json!([]));
}

#[test]
fn window_run_resolves_pinned_tool_under_project_cwd_across_admission_modes() {
    use std::os::unix::fs::PermissionsExt;

    let home = tempfile::tempdir().unwrap();
    let state = home.path().join("state");
    fs::create_dir(&state).unwrap();

    let project = home.path().join("project");
    fs::create_dir(&project).unwrap();
    fs::write(project.join(".tool-pinned-version"), "v24.16.0\n").unwrap();

    // Mock mise shim in $HOME/.local/share/mise/shims
    let shims_dir = home.path().join(".local/share/mise/shims");
    fs::create_dir_all(&shims_dir).unwrap();
    let shim = shims_dir.join("pinned-node");
    fs::write(
        &shim,
        r#"#!/bin/sh
if [ -f "$PWD/.tool-pinned-version" ]; then
    cat "$PWD/.tool-pinned-version"
    exit 0
fi
echo "v-default"
"#,
    )
    .unwrap();
    let mut perms = fs::metadata(&shim).unwrap().permissions();
    perms.set_mode(0o755);
    fs::set_permissions(&shim, perms).unwrap();

    // Competing wrong-version executable in another directory placed on PATH
    let competing_dir = home.path().join("competing-bin");
    fs::create_dir_all(&competing_dir).unwrap();
    let competing = competing_dir.join("pinned-node");
    fs::write(
        &competing,
        r#"#!/bin/sh
echo "v25.9.0"
"#,
    )
    .unwrap();
    let mut perms = fs::metadata(&competing).unwrap().permissions();
    perms.set_mode(0o755);
    fs::set_permissions(&competing, perms).unwrap();

    let base_path = format!("{}:/usr/bin:/bin", competing_dir.display());

    // 1. Negative control: running pinned-node with base_path directly resolves the wrong version
    let neg = Command::new(&competing).output().unwrap();
    assert_eq!(String::from_utf8_lossy(&neg.stdout).trim(), "v25.9.0");

    // 2. an admitted heavy child uses the same pinned-tool environment as quiet.
    let child_out = isolated_tm(home.path())
        .env("PATH", &base_path)
        .current_dir(&project)
        .args([
            "run",
            "--window",
            "heavy",
            "--here",
            "--wait-timeout",
            "2s",
            "--max",
            "2s",
            "--",
            "pinned-node",
        ])
        .output()
        .unwrap();
    assert!(
        child_out.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&child_out.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&child_out.stdout).trim(),
        "v24.16.0",
        "admitted child path should resolve pinned tool via mise shims over competing PATH"
    );

    // 3. a real live ancestor grant authorizes the inherited exec path.
    let exec_out = isolated_tm(home.path())
        .env("PATH", &base_path)
        .current_dir(&project)
        .args([
            "run",
            "--window",
            "heavy",
            "--here",
            "--wait-timeout",
            "2s",
            "--max",
            "2s",
            "--",
            env!("CARGO_BIN_EXE_tm"),
            "run",
            "--window",
            "heavy",
            "--here",
            "--",
            "pinned-node",
        ])
        .output()
        .unwrap();
    assert!(
        exec_out.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&exec_out.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&exec_out.stdout).trim(),
        "v24.16.0",
        "inherited admission exec path should resolve pinned tool via mise shims over competing PATH"
    );
}
