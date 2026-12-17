//! owner approval checks the fingerprint shown on the phone. a captured terminal also requires Touch ID.

use std::io::{IsTerminal, Write};

use anyhow::{Result, bail, ensure};

use crate::cloud_devices::{self, ActiveDeviceV1, PendingDeviceV1};

pub fn approve(request_id: &str) -> Result<i32> {
    let pending = begin(request_id)?;
    let active = cloud_devices::approve(&pending.request_id, crate::session::now_ms())?;
    report_approved(&active);
    Ok(0)
}

pub(crate) fn approve_from_app(
    request_id: &str,
    fingerprint: &str,
    pin: Option<&str>,
) -> Result<()> {
    let cloud_devices::DeviceRecord::Pending(pending) =
        cloud_devices::status(request_id, crate::session::now_ms())?
    else {
        bail!("this pairing request has already been approved");
    };
    ensure!(
        pending.key_fingerprint == fingerprint,
        "the phone fingerprint changed"
    );
    let verified = if cfg!(target_os = "macos") {
        crate::human_auth::authenticate_owner(&approval_reason(fingerprint), true) == Some(true)
    } else if let Some(pin) = pin {
        crate::human_auth::load_pin()?
            .is_some_and(|record| crate::human_auth::verify_pin(pin, &record))
    } else {
        false
    };
    ensure!(verified, "owner verification was not completed");
    cloud_devices::approve(&pending.request_id, crate::session::now_ms())?;
    Ok(())
}

/// denying grants nothing, so it needs no fingerprint check and an agent may clear its own pending request.
pub fn deny(request_id: &str) -> Result<i32> {
    if !cloud_devices::valid_request_id(request_id) {
        bail!("`{request_id}` is not a pairing request id");
    }
    let denied = cloud_devices::deny(request_id, crate::session::now_ms())?;
    println!();
    println!("denied pairing request {}", denied.request_id);
    println!(
        "rotate the daemon bearer before starting another pairing — whoever sent this request \
         still holds the one it used:"
    );
    println!("  tm daemon install --token <new-hex>");
    Ok(0)
}

pub fn revoke(device_id: &str, yes: bool) -> Result<i32> {
    let Some(device) = cloud_devices::active_device(device_id)? else {
        bail!("`{device_id}` is not an approved device on this machine");
    };
    println!("approved device {}", device.device_id);
    println!(
        "  fingerprint: {}",
        display_fingerprint(&device.key_fingerprint)
    );
    println!();
    println!("Revoking removes its key from this machine's trusted-device registry. That one");
    println!("removal stops it reading fleet data, stops the writer wrapping new content keys");
    println!("to it, stops it refreshing its cloud credentials, and publishes the revocation");
    println!("to the rest of the fleet in the next signed membership snapshot.");
    println!("Pairing it again needs a fresh QR scan.");
    if !yes {
        confirm("Revoke this device? type `yes` to continue: ")?;
    }
    let revoked = cloud_devices::revoke(&device.device_id, crate::session::now_ms())?;
    println!();
    println!(
        "revoked {} ({})",
        revoked.device_id,
        display_fingerprint(&revoked.key_fingerprint)
    );
    Ok(0)
}

fn begin(request_id: &str) -> Result<PendingDeviceV1> {
    if !cloud_devices::valid_request_id(request_id) {
        bail!("`{request_id}` is not a pairing request id");
    }
    let pending = match cloud_devices::status(request_id, crate::session::now_ms())? {
        cloud_devices::DeviceRecord::Pending(pending) => pending,
        cloud_devices::DeviceRecord::Active(active) => {
            report_already_active(&active);
            bail!("that request is already an active pairing");
        }
    };

    println!("pairing request {}", pending.request_id);
    println!("  network:     {}", pending.network_id);
    println!("  device:      {}", pending.device_id);
    // printed in full: a prefix comparison is what a key-substituting attacker wants.
    println!(
        "  fingerprint: {}",
        display_fingerprint(&pending.key_fingerprint)
    );
    println!();
    println!("Compare that fingerprint with the one shown on the phone. They must match exactly.");

    confirm("Approve this device? type `yes` to continue: ")?;
    verify_wrapped_pairing(&approval_reason(&pending.key_fingerprint))?;
    Ok(pending)
}

// macOS shows this as "<process> is trying to <reason>"
fn approval_reason(fingerprint: &str) -> String {
    format!(
        "let the phone {} use Team Machine on this Mac",
        display_fingerprint(fingerprint)
    )
}

fn report_approved(active: &ActiveDeviceV1) {
    println!();
    println!(
        "paired {} ({})",
        active.device_id,
        display_fingerprint(&active.key_fingerprint)
    );
    println!("the phone's poll will report this pairing as active on its next attempt.");
}

fn report_already_active(active: &ActiveDeviceV1) {
    println!("pairing request {} is already active", active.request_id);
    println!("  device:      {}", active.device_id);
    println!(
        "  fingerprint: {}",
        display_fingerprint(&active.key_fingerprint)
    );
}

fn display_fingerprint(value: &str) -> String {
    let mut displayed = String::with_capacity(value.len() + value.len() / 4);
    for (index, character) in value.chars().enumerate() {
        if index > 0 && index % 4 == 0 {
            displayed.push(' ');
        }
        displayed.push(character);
    }
    displayed
}

fn verify_wrapped_pairing(reason: &str) -> Result<()> {
    if std::env::var_os("TM_SESSION").is_some()
        && (!std::io::stdin().is_terminal() || crate::human_auth::try_touchid(reason) != Some(true))
    {
        bail!("device pairing in a Team Machine terminal requires Touch ID on this Mac");
    }
    Ok(())
}

fn confirm(prompt: &str) -> Result<()> {
    let stdin = std::io::stdin();
    // a piped `yes` is not a human comparing two fingerprints.
    if !stdin.is_terminal() {
        bail!("device pairing needs an interactive terminal to confirm the fingerprint");
    }
    print!("{prompt}");
    std::io::stdout().flush()?;
    let mut answer = String::new();
    stdin.read_line(&mut answer)?;
    if answer.trim() != "yes" {
        bail!("cancelled");
    }
    Ok(())
}

pub fn pair_open() -> Result<i32> {
    verify_wrapped_pairing("open Team Machine pairing for your phone")?;
    let window = cloud_devices::open_pairing_window(crate::session::now_ms())?;
    let minutes = window
        .expires_at_ms
        .saturating_sub(window.opened_at_ms)
        .div_ceil(60_000);
    println!("pairing is open for the next {minutes} minutes.");
    println!();
    println!("while it is open, on this machine only:");
    println!(
        "  - a registration from the designated phone pairs immediately, instead of waiting \
         for `tm app relay device approve`"
    );
    println!("  - any other device is still refused, exactly as before");
    println!("  - the route is unchanged: pairing still requires the LAN or the tailnet");
    println!();
    println!("the window closes as soon as one device pairs. To close it now:");
    println!("  tm app relay pair close");
    Ok(0)
}

/// closing only removes permission, so it runs anywhere, including a captured session.
pub fn pair_close() -> Result<i32> {
    cloud_devices::close_pairing_window()?;
    println!(
        "pairing is closed. A registration from the designated phone waits for \
         `tm app relay device approve` again."
    );
    Ok(0)
}
