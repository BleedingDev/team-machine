---
title: "tm app"
description: "The phone and desktop apps: connect, relay, alert, secret, messenger, open"
order: 3
---

```text
The phone and desktop apps: connect, relay, alert, secret, messenger, open

Usage: tm app <COMMAND>

Commands:
  access     Invite people and manage shared chats
  alert      Alert the user in connected apps; --strong also uses system notifications
  connect    Pair the Team Machine phone app to this machine and print a QR and link
  messenger  Manage connected Slack and Telegram bots
  open       Open the web app, or start its dev server from a source build
  relay      Manage relay access and phone pairing
  secret     Ask the owner for a secret, or show them one with --show
  help       Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app access

```text
Invite people and manage shared chats

Usage: tm app access <COMMAND>

Commands:
  grant
  invite
  join
  list
  revoke
  show
  help    Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app alert

```text
Alert the user in connected apps; --strong also uses system notifications

Usage: tm app alert [OPTIONS] [MESSAGE]

Arguments:
  [MESSAGE]  [default: "Agent needs your attention"]

Options:
      --title <TITLE>     Notification title [default: "Team Machine"]
      --severity <LEVEL>  How much response this needs. warn and critical forward to the coordinator and are what triage reads; inbox rules match on it [possible values: info, warn, critical]
      --strong            Use a system notification in addition to the in-app alert
      --subtle            Sound only, no system notification, whatever the severity implies
      --ref <URL>         A run, issue, or dashboard URL, handed to whoever triages this
      --require <WHAT>    Require scheduled handling, or accepted for durable coordinator receipt [possible values: handled, accepted]
      --no-local          Only broadcast to connected Team Machine apps
      --agents            Machine housekeeping for agents: mail the configured machine owner instead of the user's inbox and phone
      --json              Emit the delivery result as JSON
  -h, --help              Print help
```

## tm app connect

```text
Pair the Team Machine phone app to this machine and print a QR and link

Usage: tm app connect [OPTIONS]

Options:
      --simulator <UDID>  Pair the Dev (or else Release) app on an explicit booted simulator without printing credentials
      --setup             First make the daemon phone-reachable (rebind + token) via `daemon install`
      --bind <BIND>       Bind address to use with --setup (default 0.0.0.0 = LAN + tailnet) [default: 0.0.0.0]
      --token <HEX>       Token to use with --setup (auto-generated if omitted)
      --url <URL>         Override the embedded daemon URL (skip interface auto-detect)
      --tailnet           Only advertise the tailnet (Tailscale) address
      --lan               Only advertise the LAN address
      --no-qr             Suppress the terminal QR render
  -h, --help              Print help
```

## tm app messenger

```text
Manage connected Slack and Telegram bots

Usage: tm app messenger <COMMAND>

Commands:
  bind    Change the Team Machine target for a configured bot
  list    List configured messenger identities without secrets
  post    Post through the network host for a fleet channel, or reply to a local route
  remove  Remove a configured messenger identity
  status  Show bridge and account connection state
  help    Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app messenger bind

```text
Change the Team Machine target for a configured bot

Usage: tm app messenger bind [OPTIONS] <ID> <SESSION>

Arguments:
  <ID>
  <SESSION>

Options:
      --channel <CHANNEL>    Bind only this Slack channel to SESSION; other channels keep the account's binding
      --mention <HANDLE>     Receive @handle mentions and thread replies in this channel
      --allow-channel-posts  Allow this binding to post in this channel
      --post-only            Grant a live fleet session posting only, without routing inbound messages
  -h, --help                 Print help
```

## tm app messenger list

```text
List configured messenger identities without secrets

Usage: tm app messenger list [OPTIONS]

Options:
      --json  Emit JSON
  -h, --help  Print help
```

## tm app messenger post

```text
Post through the network host for a fleet channel, or reply to a local route

Usage: tm app messenger post [OPTIONS] <ID> [TEXT]...

Arguments:
  <ID>
  [TEXT]...  Message text to post

Options:
      --route <MESSAGE_ID>    Accepted inbound route to reply to in its own channel thread
      --channel <CHANNEL_ID>  Slack channel where this binding may post
      --thread <TS>           Reply in the thread whose parent message has this ts (with --channel)
      --reuse-parent          Reuse a recent parent with this exact text or create it on the host
      --text-stdin            Read post text from stdin
  -h, --help                  Print help
```

## tm app messenger remove

```text
Remove a configured messenger identity

Usage: tm app messenger remove [OPTIONS] <ID>

Arguments:
  <ID>

Options:
      --channel <CHANNEL>  Remove a mention or post-only binding from this channel
      --mention <HANDLE>
      --poster <SESSION>   Revoke a post-only binding by session ID
  -h, --help               Print help
```

## tm app messenger status

```text
Show bridge and account connection state

Usage: tm app messenger status [OPTIONS]

Options:
      --json  Emit JSON
  -h, --help  Print help
```

## tm app open

```text
Open the web app, or start its dev server from a source build

Usage: tm app open [-- <ARGS>...]

Arguments:
  [ARGS]...  Extra arguments forwarded to `bun run dev`

Options:
  -h, --help  Print help
```

## tm app relay

```text
Manage relay access and phone pairing

Usage: tm app relay <COMMAND>

Commands:
  command  Read an existing command receipt on its requesting machine without replaying it
  device   Approve or deny a phone's pending device pairing
  off      Turn off the relay across all machines
  on       Turn on the relay across all machines
  pair     Arm a short window so the designated phone can finish pairing remotely
  status   Show relay status for this machine and the fleet
  writer   Start, stop, or repair the local relay writer
  help     Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app relay command

```text
Read an existing command receipt on its requesting machine without replaying it

Usage: tm app relay command [OPTIONS] <COMMAND_ID>

Arguments:
  <COMMAND_ID>

Options:
      --json
  -h, --help  Print help
```

## tm app relay device

```text
Approve or deny a phone's pending device pairing

Usage: tm app relay device <COMMAND>

Commands:
  approve  Trust a pending device key after comparing its fingerprint with the phone
  deny     Reject a pending device key and clear the request
  revoke   Untrust an approved device so it can no longer read fleet data or refresh credentials
  help     Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app relay device approve

```text
Trust a pending device key after comparing its fingerprint with the phone

Usage: tm app relay device approve <REQUEST-ID>

Arguments:
  <REQUEST-ID>

Options:
  -h, --help  Print help
```

## tm app relay device deny

```text
Reject a pending device key and clear the request

Usage: tm app relay device deny <REQUEST-ID>

Arguments:
  <REQUEST-ID>

Options:
  -h, --help  Print help
```

## tm app relay device revoke

```text
Untrust an approved device so it can no longer read fleet data or refresh credentials

Usage: tm app relay device revoke [OPTIONS] <DEVICE-ID>

Arguments:
  <DEVICE-ID>

Options:
      --yes   Skip the confirmation prompt
  -h, --help  Print help
```

## tm app relay off

```text
Turn off the relay across all machines

Usage: tm app relay off

Options:
  -h, --help  Print help
```

## tm app relay on

```text
Turn on the relay across all machines

Usage: tm app relay on

Options:
  -h, --help  Print help
```

## tm app relay pair

```text
Arm a short window so the designated phone can finish pairing remotely

Usage: tm app relay pair <COMMAND>

Commands:
  close  Close the pairing window immediately
  open   Let the designated phone pair over the tunnel, without a second approval
  help   Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app relay pair close

```text
Close the pairing window immediately

Usage: tm app relay pair close

Options:
  -h, --help  Print help
```

## tm app relay pair open

```text
Let the designated phone pair over the tunnel, without a second approval

Usage: tm app relay pair open

Options:
  -h, --help  Print help
```

## tm app relay status

```text
Show relay status for this machine and the fleet

Usage: tm app relay status [OPTIONS]

Options:
      --local  Show the local relay writer and supervisor
      --json   Emit structured relay policy and state
  -h, --help   Print help
```

## tm app relay writer

```text
Start, stop, or repair the local relay writer

Usage: tm app relay writer <COMMAND>

Commands:
  drop-unowned           Remove pending rows this machine cannot publish (rows owned by another machine), keeping every other queued row. The prior log is preserved
  rotate-sequence-epoch  Force a new sequence-numbering generation: discards the pending queue, restarts the edge's cursor for this machine, and rebuilds the projection from durable state. The prior log is preserved first
  start
  stop
  help                   Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm app relay writer drop-unowned

```text
Remove pending rows this machine cannot publish (rows owned by another machine), keeping every other queued row. The prior log is preserved

Usage: tm app relay writer drop-unowned

Options:
  -h, --help  Print help
```

## tm app relay writer rotate-sequence-epoch

```text
Force a new sequence-numbering generation: discards the pending queue, restarts the edge's cursor for this machine, and rebuilds the projection from durable state. The prior log is preserved first

Usage: tm app relay writer rotate-sequence-epoch

Options:
  -h, --help  Print help
```

## tm app secret

```text
Ask the owner for a secret, or show them one, without it passing through chat, shares or logs.

Asking posts a card where the owner types the value (or, on the phone, uses one saved behind Face ID). The answer is sealed to this one command, which prints it to stdout; a decline or timeout prints nothing and exits 1. Use it inline so the value stays out of your transcript: `OPENAI_API_KEY="$(tm app secret openai-key --reason 'Run the evals')" bun run eval`.

`--show` reads a value from stdin, keeps it on this machine until `--ttl`, and posts a card where the owner reveals, copies or opens it: `printf %s "$code" | tm app secret "Codex device code" --show --url https://auth.openai.com/codex/device`. It prints a `<Secret id="…" />` tag that shows the same card inside a Markdown share.

Usage: tm app secret [OPTIONS] <NAME>

Arguments:
  <NAME>
          The secret's name, shown as the card title

Options:
      --reason <TEXT>
          What the secret is for, shown on the card

      --url <URL>
          A sign-in or setup page, shown on the card as a button

      --show
          Show the owner the value read from stdin instead of asking for one

      --ttl <DURATION>
          How long a shown value stays available (default 15m, at most 24h)

      --timeout <SECONDS>
          Give up asking after this long

          [default: 300]

  -h, --help
          Print help (see a summary with '-h')
```
