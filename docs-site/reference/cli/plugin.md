---
title: "tm plugin"
description: "Set, inspect or run plugins, whose widgets the apps show"
order: 11
---

```text
Set, inspect or run plugins, whose widgets the apps show

Usage: tm plugin <COMMAND>

Commands:
  run   Run a plugin's collector once on this machine
  set   Set one of a plugin's values, as JSON, keeping its other values
  show  Show the plugin catalog or one plugin's latest values
  help  Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
```

## tm plugin run

```text
Run a plugin's collector once on this machine

Usage: tm plugin run [OPTIONS] <PLUGIN>

Arguments:
  <PLUGIN>

Options:
      --publish
  -h, --help     Print help
```

## tm plugin set

```text
Set one of a plugin's values, as JSON, keeping its other values

Usage: tm plugin set [OPTIONS] <PLUGIN> <KEY> <VALUE>

Arguments:
  <PLUGIN>
  <KEY>
  <VALUE>   The value as JSON; `-` reads it from stdin

Options:
      --project <PROJECT>
  -h, --help               Print help
```

## tm plugin show

```text
Show the plugin catalog or one plugin's latest values

Usage: tm plugin show [PLUGIN]

Arguments:
  [PLUGIN]

Options:
  -h, --help  Print help
```
