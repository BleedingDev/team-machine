//! `tm app secret <name>`: ask the owner for a secret, or show them one with `--show`.
//!
//! Asking posts a question carrying a one-time X25519 public key. The owner's
//! app answers `sealed:` + base64url(device key | nonce | ciphertext),
//! XChaCha20-Poly1305 under HMAC-SHA256(shared, context), so the answer that
//! syncs and persists through the inbox is useless without this process's
//! private key, which never leaves memory.
//!
//! Showing keeps the value in an owner-only file on this machine, named by the
//! inbox item that announces it, until it expires. Apps fetch it on demand from
//! `/api/sessions/{session}/secrets/{item}`; no row, message or log holds it.

use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rand::TryRngCore;
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::commands::inbox::{ReaderDelivery, deliver, publish_to_reader, wait_for_answer};
use crate::inbox::{
    self, InboxItem, InboxKind, InboxPayload, NewInboxItem, SecretRequest, SecretShown,
};

const SEALED_PREFIX: &str = "sealed:";
const KEY_CONTEXT: &[u8] = b"tm-secret-v1";
const DEFAULT_TTL_MS: u64 = 15 * 60 * 1000;
const MAX_TTL_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(clap::Args, Debug, Clone)]
pub struct SecretGetRequest {
    #[arg(
        value_name = "NAME",
        help = "The secret's name, shown as the card title"
    )]
    pub name: String,
    #[arg(
        long,
        value_name = "TEXT",
        help = "What the secret is for, shown on the card"
    )]
    pub reason: Option<String>,
    #[arg(
        long,
        value_name = "URL",
        help = "A sign-in or setup page, shown on the card as a button"
    )]
    pub url: Option<String>,
    #[arg(
        long,
        conflicts_with = "timeout_seconds",
        help = "Show the owner the value read from stdin instead of asking for one"
    )]
    pub show: bool,
    #[arg(
        long,
        value_name = "DURATION",
        requires = "show",
        help = "How long a shown value stays available (default 15m, at most 24h)"
    )]
    pub ttl: Option<String>,
    #[arg(
        long = "timeout",
        value_name = "SECONDS",
        default_value_t = 300,
        help = "Give up asking after this long"
    )]
    pub timeout_seconds: u64,
}

pub fn run(request: SecretGetRequest) -> Result<i32> {
    if let Some(session) = crate::authorization::current_session()
        && crate::access::shared(&session)?
    {
        bail!("secret requests are disabled in shared chats")
    }
    let name = request.name.trim().to_string();
    if name.is_empty() {
        bail!("tm app secret needs a name");
    }
    let url = request.url.as_deref().map(str::trim).map(str::to_string);
    if let Some(url) = url.as_deref()
        && !(url.starts_with("https://") || url.starts_with("http://"))
    {
        bail!("--url must be an http(s) link");
    }
    let reason = request.reason.unwrap_or_default();
    if request.show {
        let ttl_ms = match request.ttl.as_deref() {
            Some(ttl) => tm_machine::time::parse_duration_ms(ttl)?,
            None => DEFAULT_TTL_MS,
        };
        if ttl_ms == 0 || ttl_ms > MAX_TTL_MS {
            bail!("--ttl must be between 1s and 24h");
        }
        let mut value = Zeroizing::new(String::new());
        std::io::stdin()
            .read_to_string(&mut value)
            .context("read the secret from stdin")?;
        let trimmed = value
            .strip_suffix("\r\n")
            .or_else(|| value.strip_suffix('\n'))
            .unwrap_or(&value);
        if trimmed.is_empty() {
            bail!("tm app secret --show reads the value from stdin, and stdin was empty");
        }
        let value = Zeroizing::new(trimmed.to_string());
        return show(name, reason, url, ttl_ms, value);
    }
    ask(name, reason, url, request.timeout_seconds)
}

fn ask(name: String, reason: String, url: Option<String>, timeout_seconds: u64) -> Result<i32> {
    let mut private_key = Zeroizing::new([0u8; 32]);
    rand::rngs::OsRng
        .try_fill_bytes(private_key.as_mut())
        .expect("operating-system CSPRNG failed");
    let public_key = tm_machine::crypto::x25519_public(&private_key)?;

    let item = inbox::post(NewInboxItem {
        kind: Some(InboxKind::Question),
        title: name.clone(),
        body: reason,
        payload: InboxPayload {
            awaiting_answer: Some(true),
            secret_request: Some(SecretRequest {
                name: name.clone(),
                public_key: URL_SAFE_NO_PAD.encode(public_key),
                url,
            }),
            ..InboxPayload::default()
        },
        ..NewInboxItem::default()
    })?;
    let waiter = inbox::acquire_waiter_lock(&item.item_id)?;
    announce(&item)?;

    let answered = wait_for_answer(&item.item_id, timeout_seconds)?;
    let Some(answer) = answered.answer.as_deref() else {
        inbox::stop_waiting(&item.item_id)?;
        waiter.finish();
        eprintln!("no answer for \u{201c}{name}\u{201d} after {timeout_seconds}s");
        return Ok(1);
    };
    waiter.finish();
    let Some(sealed) = answer.strip_prefix(SEALED_PREFIX) else {
        eprintln!("the owner declined to share \u{201c}{name}\u{201d}");
        return Ok(1);
    };
    let secret = open(&private_key, &public_key, &item.item_id, sealed)?;
    println!("{}", secret.as_str());
    Ok(0)
}

fn show(
    name: String,
    reason: String,
    url: Option<String>,
    ttl_ms: u64,
    value: Zeroizing<String>,
) -> Result<i32> {
    let dir = shown_dir()?;
    let now = crate::session::now_ms();
    prune_expired(&dir, now);
    let expires_at_ms = now.saturating_add(ttl_ms);
    let item = inbox::post(NewInboxItem {
        kind: Some(InboxKind::Update),
        title: name.clone(),
        body: reason,
        payload: InboxPayload {
            secret_shown: Some(SecretShown {
                name,
                url,
                expires_at_ms,
            }),
            ..InboxPayload::default()
        },
        ..NewInboxItem::default()
    })?;
    let Some(session_id) = item.session_id.clone() else {
        bail!("tm app secret --show runs inside a Team Machine session");
    };
    let stored = Zeroizing::new(serde_json::to_vec(&Shown {
        session_id,
        value: value.as_str().to_string(),
        expires_at_ms,
    })?);
    std::fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    tm_machine::paths::atomic_write_private(&shown_path(&dir, &item.item_id)?, &stored)?;
    announce(&item)?;
    println!("<Secret id=\"{}\" />", item.item_id);
    Ok(0)
}

fn announce(item: &InboxItem) -> Result<()> {
    if publish_to_reader(item)? == ReaderDelivery::Queued {
        eprintln!(
            "queued {} for the owner's inbox; it has not confirmed it yet and is retried every 15s",
            item.item_id
        );
    }
    deliver(item)
}

#[derive(Serialize, Deserialize)]
struct Shown {
    session_id: String,
    value: String,
    expires_at_ms: u64,
}

fn shown_dir() -> Result<PathBuf> {
    Ok(crate::paths::state_dir()?.join("secrets"))
}

fn shown_path(dir: &Path, item_id: &str) -> Result<PathBuf> {
    if item_id.is_empty()
        || item_id.starts_with('.')
        || !item_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        bail!("invalid secret id");
    }
    Ok(dir.join(format!("{item_id}.json")))
}

fn prune_expired(dir: &Path, now: u64) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let expired = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Shown>(&Zeroizing::new(bytes)).ok())
            .is_none_or(|shown| shown.expires_at_ms <= now);
        if expired {
            let _ = std::fs::remove_file(&path);
        }
    }
}

/// a shown secret's value for the owner's app, or `None` once it expired (deleting it) or when it was never shown from `session_id` on this machine.
pub(crate) fn read_shown(session_id: &str, item_id: &str) -> Result<Option<Zeroizing<String>>> {
    read_shown_in(&shown_dir()?, session_id, item_id, crate::session::now_ms())
}

/// the owner-facing answer for a shown secret, identical on this machine and across the peer link: `value` is null once the secret is gone.
pub(crate) fn shown_payload(session_id: &str, item_id: &str) -> Result<serde_json::Value> {
    let value = read_shown(session_id, item_id)?;
    Ok(serde_json::json!({ "value": value.as_deref().map(String::as_str) }))
}

fn read_shown_in(
    dir: &Path,
    session_id: &str,
    item_id: &str,
    now: u64,
) -> Result<Option<Zeroizing<String>>> {
    let path = shown_path(dir, item_id)?;
    let bytes = match std::fs::read(&path) {
        Ok(bytes) => Zeroizing::new(bytes),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error).with_context(|| format!("read {}", path.display())),
    };
    let shown: Shown = serde_json::from_slice(&bytes).context("parse a shown secret")?;
    let value = Zeroizing::new(shown.value);
    if shown.expires_at_ms <= now {
        let _ = std::fs::remove_file(&path);
        return Ok(None);
    }
    Ok((shown.session_id == session_id).then_some(value))
}

fn open(
    private_key: &[u8; 32],
    public_key: &[u8; 32],
    item_id: &str,
    sealed: &str,
) -> Result<Zeroizing<String>> {
    let bytes = URL_SAFE_NO_PAD
        .decode(sealed.trim())
        .context("the sealed answer is not base64url")?;
    if bytes.len() < 32 + 24 + 16 {
        bail!("the sealed answer is too short");
    }
    let (phone_key, rest) = bytes.split_at(32);
    let (nonce, ciphertext) = rest.split_at(24);
    let phone_key: [u8; 32] = phone_key.try_into().expect("split at 32");
    let shared = Zeroizing::new(tm_machine::crypto::x25519_shared(private_key, &phone_key)?);
    let mut context = KEY_CONTEXT.to_vec();
    context.extend_from_slice(&phone_key);
    context.extend_from_slice(public_key);
    let key = Zeroizing::new(crate::cloud_devices::hmac_sha256(shared.as_ref(), &context));
    let nonce: &[u8; 24] = nonce.try_into().expect("split at 24");
    let plaintext =
        crate::crypto::xchacha20_poly1305(false, &key, nonce, ciphertext, item_id.as_bytes())
            .map_err(|_| anyhow::anyhow!("the sealed answer did not decrypt for this request"))?;
    Ok(Zeroizing::new(
        String::from_utf8(plaintext).context("the password is not UTF-8")?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    // sealed by the phone's sealSecret (gui/features/tm/secrets/sealSecret.ts)
    // for the request key of private [3; 32], item `i-1`, password `hunter2`,
    // with a phone key of [7; 32] and a nonce of [9; 24].
    const PHONE_SEALED: &str = "E75P6uryBMf9M1j8nAByGIHRdCeBKCJ-xnTzf3_pe20JCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkfs8MgoAT3pnGplZCOcOBC4puNuZt0vg";

    #[test]
    fn opens_only_the_phone_answer_sealed_to_its_own_request() {
        let private_key = [3u8; 32];
        let public_key = x25519_dalek::x25519(private_key, x25519_dalek::X25519_BASEPOINT_BYTES);
        assert_eq!(
            open(&private_key, &public_key, "i-1", PHONE_SEALED)
                .unwrap()
                .as_str(),
            "hunter2"
        );
        assert!(open(&private_key, &public_key, "i-2", PHONE_SEALED).is_err());
        assert!(open(&[4u8; 32], &public_key, "i-1", PHONE_SEALED).is_err());
    }

    #[test]
    fn a_shown_secret_reads_only_for_its_session_until_it_expires() {
        let dir = tempfile::tempdir().unwrap();
        let shown = Shown {
            session_id: "s-1".into(),
            value: "K7QF-29XD".into(),
            expires_at_ms: 1_000,
        };
        let path = shown_path(dir.path(), "i-7").unwrap();
        tm_machine::paths::atomic_write_private(&path, &serde_json::to_vec(&shown).unwrap())
            .unwrap();

        let read = |session: &str, id: &str, now| read_shown_in(dir.path(), session, id, now);
        assert_eq!(
            read("s-1", "i-7", 999)
                .unwrap()
                .as_deref()
                .map(String::as_str),
            Some("K7QF-29XD")
        );
        assert!(read("s-2", "i-7", 999).unwrap().is_none());
        assert!(read("s-1", "../i-7", 999).is_err());
        assert!(read("s-1", "i-7", 1_000).unwrap().is_none());
        assert!(!path.exists());
    }
}
