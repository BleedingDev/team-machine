//! the owner's answer to an `approval` guard rule (`tm_policy::set_approver`).
//!
//! a firing rule posts the exact command as an inbox question the owner answers
//! from any app. `approvals/<session>.json` lists what a session asked, so a
//! rerun finds the answer again (the inbox keeps a settlement after it evicts
//! the row) and an allow-once is spent by the one run it admits.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tm_policy::{Approval, ApprovalAsk};

use crate::inbox::{self, ApprovalRequest, InboxKind, InboxPayload, InboxQuestionOption};

pub(crate) const ALLOW_ONCE: &str = "Allow once";
pub(crate) const ALLOW_SESSION: &str = "Allow for this session";
const DENY: &str = "Deny";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Asked {
    item: String,
    command: String,
    #[serde(default)]
    spent: bool,
}

#[derive(Debug, PartialEq, Eq)]
enum Answer {
    Pending,
    Said(String),
    /// withdrawn or gone: the question no longer decides anything.
    Void,
}

pub(crate) fn decide(ask: &ApprovalAsk<'_>) -> Result<Approval> {
    let dir = crate::paths::state_dir()?.join("approvals");
    std::fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    let name: String = ask
        .principal
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let path = dir.join(format!("{name}.json"));
    let _lock = tm_machine::session_id::FileLock::acquire(&dir.join(format!("{name}.lock")))?;
    let mut asked: Vec<Asked> = match std::fs::read(&path) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).with_context(|| format!("decode {}", path.display()))?
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(error).with_context(|| format!("read {}", path.display())),
    };
    let decision = match next(&mut asked, ask.command, answer_of) {
        Some(decision) => decision,
        None => {
            let item = post(ask)?;
            asked.push(Asked {
                item: item.clone(),
                command: ask.command.to_string(),
                spent: false,
            });
            Approval::Asked(item)
        }
    };
    tm_machine::paths::atomic_write_private(&path, &serde_json::to_vec(&asked)?)?;
    Ok(decision)
}

/// `None` means nothing on record decides this command, so the owner is asked.
fn next(
    asked: &mut [Asked],
    command: &str,
    answer: impl Fn(&str) -> Result<Answer>,
) -> Option<Approval> {
    for entry in asked.iter() {
        if matches!(answer(&entry.item), Ok(Answer::Said(said)) if said == ALLOW_SESSION) {
            return Some(Approval::Allowed);
        }
    }
    for entry in asked
        .iter_mut()
        .filter(|entry| entry.command == command && !entry.spent)
    {
        match answer(&entry.item) {
            Ok(Answer::Pending) => return Some(Approval::Asked(entry.item.clone())),
            Ok(Answer::Said(said)) if said == ALLOW_ONCE => {
                entry.spent = true;
                return Some(Approval::Allowed);
            }
            Ok(Answer::Said(said)) if said == ALLOW_SESSION => return Some(Approval::Allowed),
            Ok(Answer::Said(said)) => {
                return Some(Approval::Refused {
                    item: entry.item.clone(),
                    answer: said,
                });
            }
            Ok(Answer::Void) | Err(_) => entry.spent = true,
        }
    }
    None
}

fn answer_of(item_id: &str) -> Result<Answer> {
    let Some(item) = inbox::load_item_or_settled(item_id)? else {
        return Ok(Answer::Void);
    };
    Ok(match (item.withdrawn, item.answer) {
        (Some(_), _) => Answer::Void,
        (None, Some(answer)) => Answer::Said(answer),
        (None, None) => Answer::Pending,
    })
}

fn post(ask: &ApprovalAsk<'_>) -> Result<String> {
    let host = tm_machine::machine::hostname()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let fence = "`".repeat(
        ask.command
            .split(|c| c != '`')
            .map(str::len)
            .max()
            .unwrap_or(0)
            .max(2)
            + 1,
    );
    let body = format!(
        "{fence}sh\n{}\n{fence}\n\n{}\n\nIn `{}` on {host}.",
        ask.command,
        ask.reason,
        ask.cwd.display()
    );
    let item = inbox::post(inbox::NewInboxItem {
        kind: Some(InboxKind::Question),
        title: "Allow this command?".into(),
        body,
        session_id: Some(ask.principal.to_string()),
        payload: InboxPayload {
            options: [ALLOW_ONCE, ALLOW_SESSION, DENY]
                .map(|label| InboxQuestionOption {
                    label: label.into(),
                })
                .to_vec(),
            approval_request: Some(ApprovalRequest {
                command: ask.command.to_string(),
                cwd: ask.cwd.display().to_string(),
            }),
            ..InboxPayload::default()
        },
        ..inbox::NewInboxItem::default()
    })?;
    if crate::commands::inbox::publish_to_reader(&item)?
        == crate::commands::inbox::ReaderDelivery::Queued
    {
        eprintln!("queued {} for the owner's inbox", item.item_id);
    }
    crate::commands::inbox::deliver(&item)?;
    Ok(item.item_id)
}
