# omher on Windows after a reboot (Backlog 38: private authenticated startup)

Status: **design + tested startup contract, PR and rollback notes only.** Nothing in this change
registers a task, edits the registry, opens a firewall port, installs a service, reboots a machine or
runs live. The tested contract lives in [`omher-boot-startup/`](../omher-boot-startup/README.md), with
the full design in [`omher-boot-startup/DESIGN.md`](../omher-boot-startup/DESIGN.md) and the rollback
notes in [`omher-boot-startup/ROLLBACK.md`](../omher-boot-startup/ROLLBACK.md).

## Why

omher's Windows "Launch at login" writes `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd`
and launches `omher.exe --background`
(`apps/omher/src-tauri/src/autostart.rs:4-9, 125-129, 146-160`). A Startup-folder entry runs only
after an interactive user logon. When NUC 1 reboots and nobody signs in, omher, its headless
remote-web mode (`apps/omher/src-tauri/src/remote_web.rs:16-36, 89-92`) and the loopback remote web
server (`apps/omher/remote/server.mjs`, binds `127.0.0.1` only) are not running, so a phone cannot
reach the instance.

Remote Web Mode is private and account-gated only when Cloudflare Access verifies every request:
`README.md:137-140` warns that without Access there is no sign-in and that Tailscale Funnel must
never be enabled; `remote/server.mjs:770-772` turns the Access verifier off only for
`OMHER_ACCESS=off`; `remote/install-service.sh:621` refuses `OMHER_ACCESS=off` in `remote.env`.

## Design in one table

| Requirement | Control | Policy code |
|---|---|---|
| Starts without interactive sign-in | Scheduled Task `OMH-OmherBoot` with `BootTrigger` (delay 30 s) | `BOOT-01/02`, `XML-01` |
| Least privilege | Principal `LogonType S4U`, `RunLevel LeastPrivilege`, ordinary user `NUC1\skyla` (not SYSTEM/admin) | `PRIV-01/02/03`, `ACCT-01/02`, `XML-02/03` |
| No auto-login | `AutoAdminLogon=0`, no `DefaultPassword`, no stored password | `AUTO-01/02/03`, `XML-04` |
| No public binding | remote server binds `127.0.0.1`/`::1` only; no inbound firewall rule; no Tailscale Funnel | `NET-01..05`, `XML-05`, `ENV-04` |
| Authenticated | Cloudflare Access JWT required (`OMHER_ACCESS_TEAM` + `OMHER_ACCESS_AUD`, verifier enabled); `OMHER_ACCESS=off` refused everywhere | `AUTH-01..04`, `ORIGIN-01`, `XML-05`, `ENV-01/02` |
| Secret hygiene | distinct 32+ URL-safe phone/host tokens; never on argv or in the page; owner-only `remote.env`; app child gets only `OMHER_REMOTE_RELAY` | `TOK-01..05`, `ENC-01`, `ENV-03/05` |
| Idempotent, bounded restart | `MultipleInstancesPolicy IgnoreNew`, `RestartOnFailure PT1M x3`, `ExecutionTimeLimit PT0S` | `XML-06` |
| Rollback | ordered `RB-01`…`RB-07` steps rendered from the plan | `rollback_steps`, `ROLLBACK.md` |

## Boot sequence

1. Task Scheduler fires `OMH-OmherBoot` at boot as the owner account with an S4U token (no stored
   password, no interactive sign-in), least privilege.
2. `<working_dir>\omher-boot-startup.exe launch --plan "<env_dir>\boot-plan.json"` re-validates the
   plan and the owner-only `<env_dir>\remote.env`, then starts `node.exe <server_script>` bound to
   `127.0.0.1:<port>` with Access verification on, and `omher.exe --background` in headless
   remote-web mode with only `OMHER_REMOTE_RELAY=ws://127.0.0.1:<port>/relay?token=<host_token>`.
3. Exposure is outbound only: Cloudflare Tunnel through Cloudflare Access, or a tailnet-only front
   door that still presents a valid `Cf-Access-Jwt-Assertion`. Never `tailscale funnel`.

## Rollback notes (summary)

The full commands, backups and verification are in
[`omher-boot-startup/ROLLBACK.md`](../omher-boot-startup/ROLLBACK.md); `omher-boot-startup rollback
--plan FILE` prints the same list for any plan.

1. `RB-01` — `schtasks.exe /Change /TN "OMH-OmherBoot" /DISABLE`
2. `RB-02` — `schtasks.exe /End /TN "OMH-OmherBoot"` (ends the task's job object: launcher, node server, omher)
3. `RB-03` — `schtasks.exe /Delete /TN "OMH-OmherBoot" /F`
4. `RB-04` — remove `<env_dir>\remote.env`
5. `RB-05` — remove `<env_dir>\boot-plan.json`
6. `RB-06` — restore the pre-change backup in `<env_dir>\backup\` (`Startup\omher.cmd` and any prior task XML)
7. `RB-07` — verify: task gone, no listener on `127.0.0.1:<port>`, Winlogon `AutoAdminLogon` still `0`

What is never changed: no Winlogon auto-login registry write, no firewall rule, no public listener, no
Tailscale Funnel, no `OMHER_ACCESS=off`, no live reboot or service install.

## Testing

```bash
cd omher-boot-startup
cargo build --offline
cargo test --offline
cargo run --offline -- replay --fixture fixtures/replay.json
```
