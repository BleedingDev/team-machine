//! durable session slugs: the addressable handle for a session id, stored in
//! `~/.team-machine/slugs.json`. current handles win an exact collision; every shadowed
//! historical owner gets a deterministic suffixed alias and stays addressable.

use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};

use crate::paths;

/// generated slugs are durable: they keep exited sessions addressable.
pub fn register_slug(base_slug: &str, session_id: &str) -> Result<String> {
    paths::validate_session_id(session_id)?;
    let base = safe_generated_slug(base_slug)?;
    register_canonical_slug(&base, session_id, false, false, None)
}

/// explicit names are strict: reserved query names and canonical-id-like values are
/// rejected instead of rewritten.
pub fn register_explicit_slug(slug: &str, session_id: &str) -> Result<String> {
    paths::validate_session_id(session_id)?;
    validate_explicit_slug(slug)?;
    let ended_elsewhere = fleet_ended_holder(slug, &[session_id], fleet_reports_ended)?;
    register_canonical_slug(slug, session_id, true, false, ended_elsewhere.as_deref())
}

pub(crate) const EXACT_LAUNCH_SLUG_ENV: &str = "TM_EXACT_LAUNCH_SLUG";

pub(crate) fn pin_launch_slug(
    record: &mut crate::session::SessionRecord,
    explicit: Option<&str>,
) -> Result<()> {
    let canonical = if let Some(raw) = explicit {
        let slug = crate::title::slugify_explicit(raw)
            .with_context(|| format!("`--slug {raw}` has no usable slug characters"))?;
        validate_explicit_slug(&slug)?;
        crate::note!("phase record_slug_claim");
        let ended_elsewhere = fleet_ended_holder(&slug, &[&record.id], fleet_reports_ended)?;
        register_canonical_slug(
            &slug,
            &record.id,
            true,
            std::env::var_os(EXACT_LAUNCH_SLUG_ENV).is_some(),
            ended_elsewhere.as_deref(),
        )?
    } else if record.slug.is_none()
        && let Some(agent) = record.agent.as_deref()
    {
        let profile = agent.split_once(':').map_or(agent, |(_, name)| name);
        let workspace = crate::scope::project_name(crate::session::config_resolution_cwd(record));
        let workspace = crate::title::slugify_explicit(&workspace);
        let profile = crate::title::slugify_explicit(profile);
        let workspace = workspace.as_deref().unwrap_or("workspace");
        let profile = profile.as_deref().unwrap_or("profile");
        let budget = crate::title::SESSION_SLUG_MAX_CHARS - 1;
        let profile_max = budget.saturating_sub(workspace.len()).max(budget / 2);
        let profile = profile[..profile.len().min(profile_max)].trim_end_matches('-');
        let workspace =
            workspace[..workspace.len().min(budget - profile.len())].trim_end_matches('-');
        crate::note!("phase record_slug_claim");
        register_slug(&format!("{workspace}-{profile}"), &record.id)?
    } else {
        return Ok(());
    };

    record.slug = Some(canonical.clone());
    if record.title.as_deref().is_none_or(str::is_empty) {
        record.title = Some(canonical.clone());
    }
    record.slug_pinned = true;
    crate::note!("phase record_slug_write");
    crate::session::mutate_record(&record.id, |durable| {
        durable.slug = Some(canonical.clone());
        if durable.title.as_deref().is_none_or(str::is_empty) {
            durable.title = record.title.clone();
        }
        durable.slug_pinned = true;
    })
    .with_context(|| format!("persist launch slug for `{}`", record.id))?;
    crate::note!("phase record_slug_published");
    Ok(())
}

fn launch_slug_lock_path(slug: &str) -> Result<PathBuf> {
    validate_explicit_slug(slug)?;
    Ok(paths::state_dir()?
        .join("launch-slugs")
        .join(format!("{slug}.lock")))
}

pub(crate) fn try_reserve_launch_slug(slug: &str) -> Result<Option<crate::session_id::FileLock>> {
    crate::session_id::FileLock::try_acquire(&launch_slug_lock_path(slug)?)
}

pub(crate) fn launch_slug_is_reserved(slug: &str) -> Result<bool> {
    let path = launch_slug_lock_path(slug)?;
    Ok(path.exists() && crate::session_id::FileLock::try_acquire(&path)?.is_none())
}

pub(crate) fn refuse_held_launch_slug(slug: &str) -> Result<()> {
    let ended_elsewhere = fleet_ended_holder(slug, &[], fleet_reports_ended)?;
    if let Some(holder) = read_registry_shared(&slugs_path()?)?.current.get(slug)
        && !holder_has_ended(holder, ended_elsewhere.as_deref())
    {
        bail!(
            "slug `{slug}` is held by session `{holder}`; use another slug or `tm session respawn {holder}`"
        );
    }
    Ok(())
}

/// explicit slugs allow one character; generated slugs keep a 2-character floor so
/// prompt noise never becomes an address.
pub fn validate_explicit_slug(slug: &str) -> Result<()> {
    validate_slug_with_min(slug, 1)
}

fn register_canonical_slug(
    base: &str,
    session_id: &str,
    explicit: bool,
    exact: bool,
    ended_elsewhere: Option<&str>,
) -> Result<String> {
    let path = slugs_path()?;
    let _lock = NamesLock::acquire(&path.with_extension("lock"))?;
    // each note follows completed work, so a stalled claim's last line names the operation
    // that did not finish (the spawn silence watchdog reads it).
    if explicit {
        crate::note!("names lock_held");
    }
    let shared = read_registry_shared(&path)?;
    if explicit {
        crate::note!("names registry_read");
    }
    let mut registry = (*shared).clone();
    let mut candidate = base.to_string();
    let mut attempt = 1usize;
    loop {
        match registry.current.get(&candidate).map(String::as_str) {
            Some(existing) if existing == session_id => break,
            Some(existing) if explicit && holder_has_ended(existing, ended_elsewhere) => {
                let existing = existing.to_string();
                registry.current.remove(&candidate);
                add_historical_claim(&mut registry, &candidate, &existing);
                break;
            }
            Some(existing) if exact => {
                bail!(
                    "slug `{base}` is held by session `{existing}`; use another slug or `tm session respawn {existing}`"
                );
            }
            Some(_) => {
                attempt += 1;
                candidate = suffixed_slug(base, session_id, attempt);
            }
            None => break,
        }
    }

    let prior = registry
        .current
        .iter()
        .filter(|(slug, owner)| owner.as_str() == session_id && slug.as_str() != candidate)
        .map(|(slug, _)| slug.clone())
        .collect::<Vec<_>>();
    for slug in prior {
        registry.current.remove(&slug);
        add_historical_claim(&mut registry, &slug, session_id);
    }

    if let Some(owners) = registry.historical.get(&candidate).cloned() {
        for owner in owners {
            ensure_suffixed_historical_alias(&mut registry, &candidate, &owner);
        }
    }
    registry
        .current
        .insert(candidate.clone(), session_id.to_string());
    if explicit {
        crate::note!("names claim_selected");
    }
    // re-registering an already-held slug is the common case; skip rewriting the whole registry.
    if registry != *shared {
        write_registry_traced(&path, &registry, explicit)?;
    }
    Ok(candidate)
}

/// an unknown record counts as live, so a name is never taken on a guess; a holder that runs
/// elsewhere has ended only when the fleet reported it (`ended_elsewhere`).
fn holder_has_ended(session_id: &str, ended_elsewhere: Option<&str>) -> bool {
    match crate::session::load_record(session_id) {
        Ok(record) => !crate::session::is_record_live(&record),
        Err(_) => ended_elsewhere == Some(session_id),
    }
}

/// the holder of `slug` when it has no record here and the fleet reports it ended. read before
/// the names lock, so the lock never waits on the network.
fn fleet_ended_holder(
    slug: &str,
    skip: &[&str],
    fleet_ended: impl Fn(&str) -> bool,
) -> Result<Option<String>> {
    let holder = read_registry_shared(&slugs_path()?)?
        .current
        .get(slug)
        .cloned();
    Ok(holder.filter(|id| {
        !skip.contains(&id.as_str()) && crate::session::load_record(id).is_err() && fleet_ended(id)
    }))
}

fn fleet_reports_ended(session_id: &str) -> bool {
    let timeout = std::time::Duration::from_secs(3);
    crate::commands::federated::DaemonClient::load_fleet_with_timeout(Some(timeout))
        .and_then(|client| {
            crate::commands::federated::get_session_view_with_client_and_timeout(
                &client, session_id, None, timeout,
            )
        })
        .is_ok_and(|view| view.get("state").and_then(|state| state.as_str()) == Some("exited"))
}

/// move `slug` from `predecessor` to its committed `successor`. the registry must name the
/// predecessor, the successor on replay, or a holder that has ended; a live holder keeps it.
pub fn transfer_slug_to_successor(
    slug: &str,
    predecessor: &str,
    successor: &str,
) -> Result<Option<String>> {
    transfer_slug(slug, predecessor, successor, fleet_reports_ended)
}

fn transfer_slug(
    slug: &str,
    predecessor: &str,
    successor: &str,
    fleet_ended: impl Fn(&str) -> bool,
) -> Result<Option<String>> {
    validate_explicit_slug(slug)?;
    let ended_elsewhere = fleet_ended_holder(slug, &[predecessor, successor], fleet_ended)?;
    let path = slugs_path()?;
    let _lock = NamesLock::acquire(&path.with_extension("lock"))?;
    let shared = read_registry_shared(&path)?;
    let holder = shared.current.get(slug).map(String::as_str);
    let displaced = match holder {
        Some(owner) if owner == successor => return Ok(Some(slug.to_string())),
        Some(owner)
            if owner == predecessor || holder_has_ended(owner, ended_elsewhere.as_deref()) =>
        {
            owner.to_string()
        }
        _ => return Ok(None),
    };
    let mut registry = (*shared).clone();
    registry.current.remove(slug);
    add_historical_claim(&mut registry, slug, &displaced);
    ensure_suffixed_historical_alias(&mut registry, slug, &displaced);
    let prior = registry
        .current
        .iter()
        .filter(|(_, owner)| owner.as_str() == successor)
        .map(|(slug, _)| slug.clone())
        .collect::<Vec<_>>();
    for prior in prior {
        registry.current.remove(&prior);
        add_historical_claim(&mut registry, &prior, successor);
    }
    if let Some(owners) = registry.historical.get(slug).cloned() {
        for owner in owners {
            ensure_suffixed_historical_alias(&mut registry, slug, &owner);
        }
    }
    registry
        .current
        .insert(slug.to_string(), successor.to_string());
    if registry != *shared {
        write_registry_traced(&path, &registry, true)?;
    }
    Ok(Some(slug.to_string()))
}

/// frees slugs of a session that failed to start.
pub fn unregister_session_slugs(session_id: &str) -> Result<()> {
    paths::validate_session_id(session_id)?;
    let path = slugs_path()?;
    let _lock = NamesLock::acquire(&path.with_extension("lock"))?;
    let mut registry = read_registry(&path)?;
    registry.current.retain(|_, owner| owner != session_id);
    for owners in registry.historical.values_mut() {
        owners.retain(|owner| owner != session_id);
    }
    registry.historical.retain(|_, owners| !owners.is_empty());
    write_registry(&path, &registry)?;
    Ok(())
}

/// the alias `session_id` already holds for `base_slug`, claiming nothing. unlike
/// [`register_slug`] it never creates or moves an entry, so rebuilding a derived read
/// model leaves the registry byte-identical; a missing registry file resolves to `None`
/// without creating it, because taking the lock would write.
pub fn claimed_alias_for(session_id: &str, base_slug: &str) -> Option<String> {
    let base = safe_generated_slug(base_slug).ok()?;
    let path = paths::state_dir().ok()?.join("slugs.json");
    if !path.exists() {
        return None;
    }
    let registry = read_registry_shared(&path).ok()?;
    let current = registry
        .current
        .iter()
        .find_map(|(slug, owner)| (owner == session_id).then(|| slug.clone()))?;
    (current == base || current.starts_with(&format!("{base}-"))).then_some(current)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlugResolution {
    pub session_id: String,
    pub current_slug: Option<String>,
    pub historical: bool,
}

/// current slugs starting with `prefix`, ordered by slug. reads the registry directly
/// instead of parsing every durable session record.
pub fn resolve_slug_prefix(prefix: &str) -> Result<Vec<(String, String)>> {
    let path = slugs_path()?;
    let _lock = NamesLock::acquire(&path.with_extension("lock"))?;
    let registry = read_registry_shared(&path)?;
    Ok(registry
        .current
        .range(prefix.to_string()..)
        .take_while(|(slug, _)| slug.starts_with(prefix))
        .map(|(slug, session_id)| (slug.clone(), session_id.clone()))
        .collect())
}

/// resolve with current-handle precedence; a historical collision with no current owner is
/// ambiguous and names the suffixed aliases.
pub fn resolve_slug(slug: &str) -> Result<Option<SlugResolution>> {
    if validate_generated_slug(slug).is_err() {
        return Ok(None);
    }
    let path = slugs_path()?;
    let _lock = NamesLock::acquire(&path.with_extension("lock"))?;
    let registry = read_registry_shared(&path)?;
    if let Some(session_id) = registry.current.get(slug) {
        return Ok(Some(SlugResolution {
            session_id: session_id.clone(),
            current_slug: Some(slug.to_string()),
            historical: false,
        }));
    }
    let Some(owners) = registry.historical.get(slug) else {
        return Ok(None);
    };
    if owners.len() > 1 {
        let alternatives = owners
            .iter()
            .map(|owner| {
                (2..=10_000)
                    .find_map(|attempt| {
                        let alias = suffixed_slug(slug, owner, attempt);
                        registry
                            .historical
                            .get(&alias)
                            .is_some_and(|alias_owners| alias_owners.contains(owner))
                            .then_some(alias)
                    })
                    .ok_or_else(|| {
                        anyhow::anyhow!(
                            "slug registry is missing the disambiguated alias for `{slug}` owner `{owner}`"
                        )
                    })
            })
            .collect::<Result<Vec<_>>>()?
            .join(", ");
        bail!("historical slug `{slug}` is ambiguous; use one of: {alternatives}");
    }
    let session_id = owners[0].clone();
    let current_slug = registry
        .current
        .iter()
        .find_map(|(current, owner)| (owner == &session_id).then_some(current.clone()));
    Ok(Some(SlugResolution {
        session_id,
        current_slug,
        historical: true,
    }))
}

#[cfg(test)]
pub fn lookup_slug(slug: &str) -> Result<Option<String>> {
    Ok(resolve_slug(slug)?.map(|resolved| resolved.session_id))
}

fn slugs_path() -> Result<PathBuf> {
    let dir = paths::state_dir()?;
    fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    Ok(dir.join("slugs.json"))
}

fn is_reserved_slug(slug: &str) -> bool {
    matches!(slug, "latest" | "all")
}

fn safe_generated_slug(base_slug: &str) -> Result<String> {
    let mut slug = base_slug.trim().to_ascii_lowercase();
    if is_reserved_slug(&slug) {
        slug.push_str("-session");
    }
    if slug.starts_with("ab-") || crate::session_id::parse(&slug).is_some() {
        slug = format!("s-{slug}");
    }
    validate_generated_slug(&slug)?;
    Ok(slug)
}

fn validate_generated_slug(slug: &str) -> Result<()> {
    validate_slug_with_min(slug, 2)
}

fn validate_slug_with_min(slug: &str, min: usize) -> Result<()> {
    if slug.len() < min || slug.len() > 40 {
        bail!("slug must be {min}..=40 characters");
    }
    if slug.starts_with("ab-") {
        bail!("slug must not start with `ab-`");
    }
    if crate::session_id::parse(slug).is_some() {
        bail!("slug must not look like a compact session id");
    }
    if is_reserved_slug(slug) {
        bail!("slug `{slug}` is reserved");
    }
    if !slug
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    {
        bail!("slug may only contain lowercase letters, digits, and `-`");
    }
    Ok(())
}

fn suffixed_slug(base: &str, session_id: &str, attempt: usize) -> String {
    let mut suffix = session_id
        .rsplit('-')
        .find(|part| !part.is_empty())
        .unwrap_or(session_id)
        .to_string();
    if attempt > 2 {
        suffix.push('-');
        suffix.push_str(&attempt.to_string());
    }
    let max_base = 40usize.saturating_sub(suffix.len() + 1).max(1);
    let mut stem = base.chars().take(max_base).collect::<String>();
    stem = stem.trim_end_matches('-').to_string();
    if stem.is_empty() {
        stem = "session".to_string();
    }
    format!("{stem}-{suffix}")
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct SlugRegistry {
    current: BTreeMap<String, String>,
    historical: BTreeMap<String, Vec<String>>,
}

fn add_historical_claim(registry: &mut SlugRegistry, slug: &str, session_id: &str) {
    let owners = registry.historical.entry(slug.to_string()).or_default();
    if !owners.iter().any(|owner| owner == session_id) {
        owners.push(session_id.to_string());
        owners.sort();
    }
    if owners.len() > 1 {
        for owner in owners.clone() {
            ensure_suffixed_historical_alias(registry, slug, &owner);
        }
    }
}

fn ensure_suffixed_historical_alias(registry: &mut SlugRegistry, base: &str, session_id: &str) {
    let mut attempt = 2;
    loop {
        let candidate = suffixed_slug(base, session_id, attempt);
        let current_conflict = registry
            .current
            .get(&candidate)
            .is_some_and(|owner| owner != session_id);
        let history_conflict = registry
            .historical
            .get(&candidate)
            .is_some_and(|owners| owners.iter().any(|owner| owner != session_id));
        if !current_conflict && !history_conflict {
            let owners = registry.historical.entry(candidate).or_default();
            if !owners.iter().any(|owner| owner == session_id) {
                owners.push(session_id.to_string());
            }
            return;
        }
        attempt += 1;
    }
}

/// parsed registry for read-only lookups, reused while the file is unchanged. the cache
/// key includes the inode: [`write_registry`] always renames a fresh file into place, so
/// any write is a miss even inside one mtime tick.
fn read_registry_shared(path: &std::path::Path) -> Result<std::sync::Arc<SlugRegistry>> {
    use std::os::unix::fs::MetadataExt;
    use std::sync::{Arc, Mutex, OnceLock};

    type Fingerprint = (u64, u64, i64, i64);
    type Entry = (PathBuf, Fingerprint, Arc<SlugRegistry>);
    static CACHE: OnceLock<Mutex<Option<Entry>>> = OnceLock::new();
    let fingerprint = match fs::metadata(path) {
        Ok(meta) => Some((meta.ino(), meta.len(), meta.mtime(), meta.mtime_nsec())),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => None,
        Err(err) => return Err(err).with_context(|| format!("stat {}", path.display())),
    };
    let cache = CACHE.get_or_init(|| Mutex::new(None));
    if let Some(fingerprint) = fingerprint
        && let Some((cached_path, cached_fingerprint, registry)) =
            cache.lock().expect("slug registry cache poisoned").as_ref()
        && cached_path == path
        && *cached_fingerprint == fingerprint
    {
        return Ok(Arc::clone(registry));
    }
    // keyed on the pre-read fingerprint: a racing write changes the inode and costs only a miss.
    let registry = Arc::new(read_registry(path)?);
    if let Some(fingerprint) = fingerprint {
        *cache.lock().expect("slug registry cache poisoned") =
            Some((path.to_path_buf(), fingerprint, Arc::clone(&registry)));
    }
    Ok(registry)
}

fn read_registry(path: &std::path::Path) -> Result<SlugRegistry> {
    match fs::read(path) {
        Ok(bytes) if bytes.trim_ascii().is_empty() => Ok(SlugRegistry::default()),
        Ok(bytes) => serde_json::from_slice(&bytes)
            .with_context(|| format!("parse names registry {}", path.display())),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(SlugRegistry::default()),
        Err(err) => Err(err).with_context(|| format!("read {}", path.display())),
    }
}

fn write_registry(path: &std::path::Path, registry: &SlugRegistry) -> Result<()> {
    write_registry_traced(path, registry, false)
}

fn write_registry_traced(
    path: &std::path::Path,
    registry: &SlugRegistry,
    trace: bool,
) -> Result<()> {
    let parent = path
        .parent()
        .with_context(|| format!("names path has no parent: {}", path.display()))?;
    fs::create_dir_all(parent).with_context(|| format!("create {}", parent.display()))?;
    let tmp = parent.join(".names.json.tmp");
    {
        let mut f = fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&tmp)
            .with_context(|| format!("open tmp {}", tmp.display()))?;
        let body = serde_json::to_vec_pretty(registry).context("serialize names registry")?;
        f.write_all(&body)
            .with_context(|| format!("write {}", tmp.display()))?;
    }
    if trace {
        crate::note!("names registry_file_synced");
    }
    fs::rename(&tmp, path)
        .with_context(|| format!("rename {} -> {}", tmp.display(), path.display()))?;
    if trace {
        crate::note!("names registry_renamed");
    }
    Ok(())
}

struct NamesLock(File);

impl NamesLock {
    fn acquire(path: &std::path::Path) -> Result<Self> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)
            .with_context(|| format!("open {}", path.display()))?;
        #[cfg(unix)]
        {
            use std::os::fd::AsRawFd;
            if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) } != 0 {
                return Err(std::io::Error::last_os_error())
                    .with_context(|| format!("lock {}", path.display()));
            }
        }
        Ok(Self(file))
    }
}

impl Drop for NamesLock {
    fn drop(&mut self) {
        #[cfg(unix)]
        {
            use std::os::fd::AsRawFd;
            unsafe {
                libc::flock(self.0.as_raw_fd(), libc::LOCK_UN);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_home<F: FnOnce()>(test: F) {
        with_home_path(|_| test());
    }

    fn with_home_path<F: FnOnce(&std::path::Path)>(test: F) {
        crate::test_env::with_temp_team_machine_home(test);
    }

    #[test]
    fn successor_takes_a_name_from_a_holder_that_ended_on_another_machine() {
        with_home(|| {
            // a session that ran elsewhere still holds the name here and has no record here
            register_explicit_slug("landing-owner", "m167985").unwrap();
            let live = transfer_slug("landing-owner", "r402538", "s355541", |_| false).unwrap();
            assert_eq!(live, None);
            assert_eq!(
                lookup_slug("landing-owner").unwrap().as_deref(),
                Some("m167985")
            );

            let ended = transfer_slug("landing-owner", "r402538", "s355541", |id| id == "m167985");
            assert_eq!(ended.unwrap().as_deref(), Some("landing-owner"));
            assert_eq!(
                lookup_slug("landing-owner").unwrap().as_deref(),
                Some("s355541")
            );
        });
    }

    #[test]
    fn slug_claims_keep_durable_identity_and_reject_reserved_names() {
        {
            with_home(|| {
                let first = register_slug("testflight-ci-signing-fix", "ab-old-11111").unwrap();
                let second = register_slug("testflight-ci-signing-fix", "ab-new-22222").unwrap();
                assert_eq!(first, "testflight-ci-signing-fix");
                assert_eq!(second, "testflight-ci-signing-fix-22222");
                assert_eq!(
                    lookup_slug("testflight-ci-signing-fix").unwrap().as_deref(),
                    Some("ab-old-11111")
                );
                assert_eq!(
                    lookup_slug("testflight-ci-signing-fix-22222")
                        .unwrap()
                        .as_deref(),
                    Some("ab-new-22222")
                );
            });
        }

        {
            with_home(|| {
                let record = |id: &str, agent: Option<&str>| {
                    let mut record: crate::session::SessionRecord =
                    serde_json::from_value(serde_json::json!({
                        "id": id, "pid": std::process::id(), "command": ["codex"],
                        "cwd": "/tmp/proj", "scope": "rsi", "harness": "codex",
                        "started_at_ms": 1700000000000u64,
                        "socket_path": "/tmp/canonicalized.sock", "pty_log_path": "/tmp/ab.pty.log",
                        "events_path": "/tmp/ab.events.jsonl", "summary_path": "/tmp/ab.md"
                    }))
                    .expect("record");
                    record.agent = agent.map(str::to_string);
                    crate::session::write_record(&record).expect("write record");
                    crate::paths::socket_path(id).unwrap()
                };
                let old = record("ab-old-11111", Some("global:rsi"));
                record("ab-new-22222", Some("global:rsi"));
                let other = record("ab-other-33333", None);
                for socket in [&old, &other] {
                    let listener = std::os::unix::net::UnixListener::bind(socket).expect("bind");
                    std::thread::spawn(move || {
                        use std::io::{BufRead, BufReader, Write};
                        for mut stream in listener.incoming().flatten() {
                            let mut probe = String::new();
                            let _ = BufReader::new(&stream).read_line(&mut probe);
                            let _ = stream.write_all(b"ok\n");
                        }
                    });
                }
                assert!(crate::session::is_record_live(
                    &crate::session::load_record("ab-old-11111").unwrap()
                ));
                assert_eq!(
                    register_explicit_slug("rsi", "ab-old-11111").unwrap(),
                    "rsi"
                );

                assert_eq!(
                    register_explicit_slug("rsi", "ab-other-33333").unwrap(),
                    "rsi-33333"
                );
                assert_eq!(
                    register_explicit_slug("rsi", "ab-new-22222").unwrap(),
                    "rsi-22222"
                );
                assert_eq!(lookup_slug("rsi").unwrap().as_deref(), Some("ab-old-11111"));
                assert_eq!(
                    transfer_slug_to_successor("rsi", "ab-old-11111", "ab-new-22222")
                        .unwrap()
                        .as_deref(),
                    Some("rsi")
                );
                assert_eq!(lookup_slug("rsi").unwrap().as_deref(), Some("ab-new-22222"));
                assert_eq!(
                    lookup_slug("rsi-11111").unwrap().as_deref(),
                    Some("ab-old-11111")
                );
            });
        }

        {
            with_home(|| {
                let ended: crate::session::SessionRecord = serde_json::from_str(
                    r#"{
                    "id": "ab-old-11111",
                    "pid": 4242,
                    "command": ["claude"],
                    "cwd": "/tmp/proj",
                    "scope": "proj",
                    "harness": "claude",
                    "started_at_ms": 1700000000000,
                    "socket_path": "/tmp/tm-names-test-no-listener.sock",
                    "pty_log_path": "/tmp/ab.pty.log",
                    "events_path": "/tmp/ab.events.jsonl",
                    "summary_path": "/tmp/ab.md"
                }"#,
                )
                .expect("record");
                crate::session::write_record(&ended).expect("write record");
                assert_eq!(
                    register_explicit_slug("fleet-sync", "ab-old-11111").unwrap(),
                    "fleet-sync"
                );

                assert_eq!(
                    register_explicit_slug("fleet-sync", "ab-new-22222").unwrap(),
                    "fleet-sync"
                );
                assert_eq!(
                    lookup_slug("fleet-sync").unwrap().as_deref(),
                    Some("ab-new-22222")
                );
                assert_eq!(
                    lookup_slug("fleet-sync-11111").unwrap().as_deref(),
                    Some("ab-old-11111")
                );
            });
        }

        {
            with_home(|| {
                assert!(register_explicit_slug("latest", "ab-new-12345").is_err());
                assert!(register_explicit_slug("all", "ab-new-12345").is_err());
                assert_eq!(
                    register_explicit_slug("coordinator", "ab-new-12345").unwrap(),
                    "coordinator"
                );
                assert_eq!(
                    register_explicit_slug("manager", "ab-new-23456").unwrap(),
                    "manager"
                );
                assert!(register_explicit_slug("ab-something", "ab-new-12345").is_err());
                assert!(register_explicit_slug("p000", "ab-new-12345").is_err());
            });
        }
    }
}
