---
title: Privacy Policy
description: What Team Machine collects, what stays on your devices, and how permissions are used.
order: 99
---

_Last updated: December 10, 2026_

Tamagui LLC publishes Team Machine, a client for the Team Machine daemon you run on
your own computers. The app shows and controls AI coding agent sessions on the machines
you pair with. Your code, transcripts, and credentials stay under your control.

## What the app collects

All session data (transcripts, summaries, task status, code diffs, and terminal output)
lives on the machines you pair and travels directly between your device and your own daemon
over the route you choose: your local network, your own Tailscale tailnet, or a tunnel you
configure. If you opt in to Cloud Sync to reach your daemon away from home, payloads are
end-to-end encrypted between your paired devices using keys stored only on your devices.

The Android pairing scanner uses Google ML Kit to read QR codes on your device.
ML Kit sends Google app and device information, an installation identifier, and scanner
diagnostics over HTTPS. [Google ML Kit data disclosure](https://developers.google.com/ml-kit/android-data-disclosure)

## Support subscription

The optional Support subscription is sold and billed by Apple; we never see your payment
details or Apple ID. These reach us only when you choose to send them:

- **GitHub username**: if you ask for access to the setup repository, we store your
  username with your purchase's transaction ID so we can invite you to it.
- **Supporter credits**: if you opt in, that username appears in the app's public supporter list
  until you opt out or the subscription ends.
- **Priority bug reports**: the text you write, plus your app, OS and daemon versions.
  Reports never include session transcripts, code, credentials or the diagnostics log.

## What stays on your device

- **Pairing credentials**: daemon URLs, access tokens, optional send PINs, and encryption
  keys are stored in the iOS Keychain or in storage protected by Android Keystore.
- **Local cache**: session metadata and recent views are cached locally on your device so
  screens open immediately, and can be cleared at any time in Settings.

Remove a saved connection in Settings → Connection. Clear the local cache in Settings →
About. Your paired daemon stores its own session history. For deletion of information you
sent to Support, use the contact below.

## Device permissions

Every permission is optional and requested only when you use the feature that needs it:

- **Camera**: scans the pairing QR code printed by `tm app connect` on your Mac. Images are
  not saved or transmitted.
- **Local Network**: connects directly to the Team Machine daemon running on your Mac over
  LAN or Tailscale.
- **Face ID**: verifies your identity locally before unlocking a saved Mac login for remote
  screen viewing. Biometric data never leaves iOS.
- **Microphone and Speech Recognition**: transcribes voice dictation into your session
  composer. iOS can use on-device Apple Speech. Android system dictation uses the device's
  speech recognition service, which may process audio remotely. Daemon transcription sends
  audio to your paired machine.
- **Photo Library**: attaches images you explicitly select to a session message, or saves
  images and videos you choose to export from a session.

## App store diagnostics

If you install Team Machine through TestFlight or the App Store, Apple may collect crash
logs and usage diagnostics and share them with us according to your iOS settings and
[Apple's privacy policy](https://www.apple.com/legal/privacy/). That data does not include
your session content, code, or credentials.

If you install from Google Play and opt in to Android usage and diagnostics, Google may
provide us with crash and app responsiveness reports through Android vitals.
[Google Play crash reporting](https://support.google.com/googleplay/android-developer/answer/9859174)

## Your agents' providers

Team Machine wraps CLI coding agents (Claude Code, Codex, Gemini, and others) that you
install and authenticate yourself. Those tools talk to their own providers under the terms
you agreed to with them; Team Machine does not add any data sharing of its own.

## Changes and contact

If this policy changes, the update will appear on this page with a new date.

Questions or concerns: **nate@tamagui.dev**, or open an issue on the Team Machine
repository.
