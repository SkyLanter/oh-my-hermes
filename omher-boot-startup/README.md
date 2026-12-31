# omher-boot-startup

Authenticated, private omher startup after a NUC 1 reboot with **no interactive Windows sign-in**
(Backlog 38). The crate is the std-only Rust startup contract: it validates a `StartupPlan` JSON
document, renders the Windows Task Scheduler 1.3 task XML and the owner-only `remote.env` plus
page-safe app env, produces ordered rollback notes, and replays scenario fixtures. It is a plan,
policy and renderer crate — it does not register tasks, write the registry, touch Winlogon, open
firewall ports, or reboot anything. PR and rollback notes only; no live changes.

- Design and threat model: [`DESIGN.md`](DESIGN.md)
- Rollback procedure (RB-01 … RB-07): [`ROLLBACK.md`](ROLLBACK.md)

## Rust-only rule

All fleet code is **Rust**. Python is allowed only as the thinnest zero-logic hook where
OMH/Hermes itself requires it; nothing in this PR may ship logic in Python. This crate has
`[dependencies]` empty (std only, no crates.io deps, `--offline`), no `build.rs`, no Python and no
JavaScript. JS/Node appears in the design only as the existing omher runtime component
(`remote/server.mjs`) that the rendered task launches on the target machine — this crate never
implements or modifies it.

## Layout

| Path | Purpose |
|---|---|
| `Cargo.toml` | Package `omher-boot-startup`, edition 2021, empty `[dependencies]`; lib + `omher-boot-startup` binary. |
| `src/json.rs` | std-only deterministic JSON parser/value (`Value`). |
| `src/model.rs` | `StartupPlan` and enums (`TriggerKind`, `LogonType`, `RunLevel`, `AccessMode`, `ExposureKind`); JSON round-trip. |
| `src/policy.rs` | `Finding`, `check(&plan)`, `check_task_xml`, `check_env_file`, `all_codes()`. |
| `src/render.rs` | `render_task_xml`, `render_env_file`, `render_page_safe_app_env`, `rollback_steps`, `render_rollback`. |
| `src/main.rs` | CLI: `check`, `render`, `rollback`, `replay`, `help`. |
| `fixtures/` | `valid_plan.json`, invalid per-family plans, `replay.json` cases. |
| `tests/contract.rs` | Contract tests (CLI + policy/render/fixture expectations). |
| `DESIGN.md`, `ROLLBACK.md`, `README.md` | Design, rollback notes, this file. |

## Build and test

Run from the crate directory. rustc 1.100.1; no network access is needed.

```sh
cargo build --offline
cargo test --offline
```

Observed test results are recorded in the PR body / run artifacts, not in this file and not
assumed here.

## CLI

```sh
omher-boot-startup check --plan FILE
omher-boot-startup render --plan FILE --out-dir DIR
omher-boot-startup rollback --plan FILE
omher-boot-startup replay --fixture FILE
omher-boot-startup help
```

- **`check --plan FILE`** — parse the `StartupPlan` JSON and run `policy::check`. Prints the
  findings as JSON; exits 0 if and only if there are no findings (empty list = PASS).
- **`render --plan FILE --out-dir DIR`** — only when the plan passes policy: writes `task.xml`
  (Task Scheduler 1.3 XML with BootTrigger + S4U + LeastPrivilege + IgnoreNew + RestartOnFailure +
  `ExecutionTimeLimit PT0S`), `remote.env` (owner-only seven-line env file), `app.env` (the single
  page-safe `OMHER_REMOTE_RELAY=...` line) and `rollback.md` (RB-01 … RB-07). Exits 0 iff the plan
  passes; a non-compliant plan is refused with its policy findings and nothing is rendered.
- **`rollback --plan FILE`** — prints the ordered rollback notes (`render::render_rollback`) with
  `RB-01` … `RB-07`; exits 0. Does not execute any rollback command.
- **`replay --fixture FILE`** — runs the fixture cases in `replay.json` through the policy and
  render checks and prints a JSON summary
  `{all_pass, cases_total, cases_passed, cases:[{name, pass, codes}]}`; exits 0 iff all cases
  pass. Valid cases must have no findings; invalid cases must fail with at least their named
  expected codes.
- **`help`** — short usage.

All commands are read-only on the system: they read plan/fixture files and write only the four
artifact files requested by `render` into `--out-dir`. The CLI never invokes `schtasks`, modifies
the registry, opens a socket, or starts `node.exe`/`omher.exe`.

The rendered task's action is `omher-boot-startup.exe launch --plan "{env_dir}\boot-plan.json"`.
`launch` is the installed launcher entry point described in [`DESIGN.md`](DESIGN.md) §4.4; it is
not among this crate's CLI subcommands (`check`, `render`, `rollback`, `replay`, `help` are the
tested contract commands), and it was not exercised live.

## StartupPlan format

JSON object with `"schema": "omher-boot-startup/plan/v1"` and the snake_case fields of
`StartupPlan` (`src/model.rs` / `CONTRACT.md`): task identity (`task_name`, `account`,
`account_is_admin`, `account_is_system`), trigger (`trigger_kind`, `trigger_delay_secs`,
`trigger_enabled`), principal (`logon_type`, `run_level`, `store_password`), auto-login guard
(`auto_login_enabled`, `auto_admin_logon`, `default_password_present`), paths (`omher_exe`,
`node_exe`, `server_script`, `working_dir`, `env_file`), bind (`bind_host`, `web_port`), Access
(`web_origin`, `access_mode`, `access_team`, `access_aud`, `access_verifier_enabled`), exposure
(`exposure_kind`, `public_listener`, `inbound_firewall_rule`), tokens and file handling
(`phone_token`, `host_token`, `tokens_in_argv`, `token_file_mode`, `host_token_in_page`,
`env_file_owner_only`).

Enum string values:

- `trigger_kind`: `boot` | `logon` | `time` | `manual`
- `logon_type`: `S4U` | `Password` | `InteractiveToken` | `ServiceAccount`
- `run_level`: `LeastPrivilege` | `HighestAvailable`
- `access_mode`: `cloudflare-access` | `off` | `none`
- `exposure_kind`: `cloudflare-tunnel` | `tailscale-serve` | `tailscale-funnel` | `none`

A compliant plan uses `boot`, `S4U`, `LeastPrivilege`, `cloudflare-access`,
`cloudflare-tunnel` (or a tailnet-only front door that still carries Access JWT), bind
`127.0.0.1` (`::1` also accepted), `store_password=false`, no auto-login, `env_file_owner_only=true`,
`tokens_in_argv=false`, `host_token_in_page=false`, `token_file_mode` `0600`/`0400`, distinct
32–256-char URL-safe tokens. `fixtures/valid_plan.json` is a compliant NUC 1 example with
non-secret test values; real tokens are never committed.

## Rule table

`policy::check(&plan)` emits one `Finding` per failing rule with the offending value in `detail`.
`check_task_xml` and `check_env_file` cross-check rendered artifacts for tamper detection and emit
the `XML-*` / `ENV-*` codes. `all_codes()` is the sorted list of every code below.

### Plan rules

| Code | Rule |
|---|---|
| `SCHEMA-01` | `schema == "omher-boot-startup/plan/v1"` |
| `TASK-01` | `task_name` non-empty, ASCII letters/digits/`-`/`_`, length 1..=64 |
| `BOOT-01` | `trigger_kind == Boot` and `trigger_enabled` |
| `BOOT-02` | `trigger_delay_secs` 0..=300 |
| `PRIV-01` | `logon_type == S4u` (no stored password, no interactive token, no service account) |
| `PRIV-02` | `run_level == LeastPrivilege` |
| `PRIV-03` | `store_password == false` |
| `ACCT-01` | `account` non-empty and not SYSTEM / `NT AUTHORITY\SYSTEM` / `LocalSystem` |
| `ACCT-02` | `account_is_admin == false` and `account_is_system == false` |
| `AUTO-01` | `auto_login_enabled == false` |
| `AUTO-02` | `auto_admin_logon == 0` |
| `AUTO-03` | `default_password_present == false` |
| `NET-01` | `bind_host` is `127.0.0.1` or `::1` (rejects `0.0.0.0`, `::`, `*`, LAN/public IPs, hostnames) |
| `NET-02` | `web_port` in 1..=65535 (nonzero) |
| `NET-03` | `exposure_kind != TailscaleFunnel` |
| `NET-04` | `public_listener == false` |
| `NET-05` | `inbound_firewall_rule == false` |
| `ORIGIN-01` | `web_origin` is `https://` + valid host, no path/query/userinfo/port-0, not loopback for Access hosts |
| `AUTH-01` | `access_mode == CloudflareAccess` (rejects `off`/`none`) |
| `AUTH-02` | `access_team` matches `^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$` and ends `.cloudflareaccess.com` |
| `AUTH-03` | `access_aud` non-empty, length 1..=256, no whitespace/control chars |
| `AUTH-04` | `access_verifier_enabled == true` |
| `TOK-01` | `phone_token` and `host_token` each length 32..=256, chars `[A-Za-z0-9_-]` only |
| `TOK-02` | `phone_token != host_token` |
| `TOK-03` | `tokens_in_argv == false` |
| `TOK-04` | `token_file_mode` is `0600` or `0400` |
| `TOK-05` | `host_token_in_page == false` |
| `ENC-01` | `env_file_owner_only == true` |
| `PATH-01` | `omher_exe`, `node_exe`, `server_script`, `working_dir`, `env_file` are absolute Windows paths (`^[A-Za-z]:\`), no control chars, no `..` component |
| `PATH-02` | `env_file` is distinct from `working_dir`/`server_script`/`omher_exe`/`node_exe` |

### Rendered task XML cross-checks (`check_task_xml`)

| Code | Rule |
|---|---|
| `XML-01` | XML has `<BootTrigger>` and no `<LogonTrigger>` |
| `XML-02` | XML has `<LogonType>S4U</LogonType>` and no `Password` / `InteractiveToken` / `ServiceAccount` logon type |
| `XML-03` | XML has `<RunLevel>LeastPrivilege</RunLevel>` and no `HighestAvailable` |
| `XML-04` | No `<Password>` element (and no `store_password=true`) |
| `XML-05` | No `0.0.0.0`/`::` bind value, no phone/host token value, no `OMHER_ACCESS=off` |
| `XML-06` | Has `MultipleInstancesPolicy=IgnoreNew` |

### Rendered env cross-checks (`check_env_file`, applied to `remote.env`, not `app.env`)

| Code | Rule |
|---|---|
| `ENV-01` | No `OMHER_ACCESS=off` |
| `ENV-02` | Has `OMHER_ACCESS_TEAM=` and `OMHER_ACCESS_AUD=` lines matching the plan |
| `ENV-03` | Has `OMHER_PHONE_TOKEN=`/`OMHER_HOST_TOKEN=` matching the plan; host token is not equal to phone token |
| `ENV-04` | No non-`127.0.0.1`/non-`::1` bind and no public `OMHER_LISTEN`/`HOST` line |
| `ENV-05` | Host token appears only on the `OMHER_HOST_TOKEN=...` line, never in any other line (never in app/page env) |

## Rendered artifacts

- **`task.xml`** — Task Scheduler 1.3 XML: single `<BootTrigger>` with `<Enabled>true</Enabled>`
  and `<Delay>PT{delay}S</Delay>`; principal `<LogonType>S4U</LogonType>` +
  `<RunLevel>LeastPrivilege</RunLevel>`; settings with `MultipleInstancesPolicy=IgnoreNew`,
  `RestartOnFailure` (`PT1M`, count 3), `ExecutionTimeLimit=PT0S`, battery start/stop allowed;
  action `<working_dir>\omher-boot-startup.exe` with arguments
  `launch --plan "{env_dir}\boot-plan.json"`; XML-escaped; never contains a token, password or
  `OMHER_ACCESS=off`.
- **`remote.env`** — LF, trailing newline, seven lines in order: `OMHER_WEB_ORIGIN`,
  `OMHER_WEB_PORT`, `OMHER_DIST`, `OMHER_ACCESS_TEAM`, `OMHER_ACCESS_AUD`,
  `OMHER_PHONE_TOKEN`, `OMHER_HOST_TOKEN`. Owner-only (`0600`/`0400` or owner-only ACL).
- **`app.env`** — exactly `OMHER_REMOTE_RELAY=ws://127.0.0.1:<port>/relay?token=<host_token>` and
  nothing else; never the phone token, Access team or audience.
- **`rollback.md`** — `render::render_rollback` output; matches [`ROLLBACK.md`](ROLLBACK.md) and
  `render::rollback_steps` (`RB-01` … `RB-07`).

## What this crate does not do

- No task registration (`schtasks /Create`), no service install, no live reboot.
- No Winlogon/registry write (`AutoAdminLogon`/`DefaultPassword` stay untouched).
- No firewall rule, no public bind (`127.0.0.1`/`::1` only), no Tailscale Funnel, no
  `OMHER_ACCESS=off`.
- No secrets committed; fixtures use clearly non-secret test tokens.
- No live verification on NUC 1: session-0 WebView2 behaviour for headless remote-web mode and the
  Cloudflare Access app/tunnel/DNS prerequisites are external and unverified here — see
  `DESIGN.md` "Honest gaps / not verified live".
