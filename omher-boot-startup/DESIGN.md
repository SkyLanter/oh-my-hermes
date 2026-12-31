# DESIGN — omher-boot-startup (Backlog 38)

Authenticated, private omher boot startup for NUC 1: after a reboot with no interactive Windows
sign-in, omher's remote web host and the desktop app's headless remote-web mode start under a
least-privilege Scheduled Task, bound to loopback, with Cloudflare Access verification on and
outbound-only exposure.

Status: **design + tested startup contract**. PR and rollback notes only; nothing in this crate
registers a task, edits the registry, opens a firewall port, reboots the machine, or runs live.

Code references below are repository-relative paths (`apps/omher/...`, `docs/omher-linux.md`)
taken from the `SkyLanter/oh-my-hermes` tree at base branch `scar-0.1.25`.

## 1. Problem

omher's Windows "Launch at login" is a Startup-folder entry that runs `omher.exe --background` only
after an interactive user logon:

- `apps/omher/src-tauri/src/autostart.rs:4-9` names the Windows entry as
  `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd` and states that every entry
  launches the current executable with the fixed flag `--background` (constant at `autostart.rs:19`,
  matched at `autostart.rs:36-38`).
- `autostart.rs:125-129` (`render_windows_cmd`) renders
  `@echo off`, `chcp 65001 >nul`, `start "" "<exe>" --background`.
- `autostart.rs:146-160` (`entry_path_for`, `#[cfg(windows)]`) resolves the path inside the user's
  Roaming `...\Start Menu\Programs\Startup` folder; `autostart.rs:266-285` (`set_state_in`) writes
  it with a temp-file + rename.
- The Startup folder is processed by the interactive shell at logon. With nobody signed in after a
  reboot, `omher.cmd` is never run, so `omher.exe --background` never starts.

When omher is not running, so are everything it hosts:

- The remote web server `remote/server.mjs` is a separate Node process that serves the phone page
  on one loopback origin and the `/relay` and `/bridge` endpoints
  (`apps/omher/remote/server.mjs:1-4`; it binds `127.0.0.1` only at
  `server.mjs:754`; default port 8797 at `server.mjs:778`). It is normally started beside the app
  by systemd on Linux (`apps/omher/remote/install-service.sh:470-508`), but on
  Windows it is only started by whatever the user launched manually.
- The desktop app only enters remote-web mode when `OMHER_REMOTE_RELAY` holds a tokened
  `ws://127.0.0.1:<port>/...` relay address (`apps/omher/src-tauri/src/remote_web.rs:16-36`),
  and headless mode is the default when `OMHER_REMOTE_COEXIST` is unset (`remote_web.rs:4-9, 89-92`).
  Headless mode makes the main window load the empty host page (`remote_web.rs:136-142`) and
  injects `remote/host.js` to join the relay (`remote_web.rs:145-154`).
- The OS peer bootstrap `peer_windows.ps1` (`apps/omher/src-tauri/src/peer_windows.ps1:1-50`)
  only discovers Hermes' Python to run the bridge over an SSH-triggered PowerShell session; it is
  not a boot path and does not start omher or the remote server.

Result on NUC 1: after a reboot with no interactive sign-in, omher, its loopback bridge
(`apps/omher/README.md:200-214`) and the remote web host are not running, so a
phone cannot reach the instance until someone signs in at the console. Backlog 38 is to close that
gap without weakening the security posture of Remote Web Mode documented at
`README.md:131-145`.

## 2. Constraints

1. **No interactive Windows sign-in.** Startup must happen at boot, not at user logon.
2. **Least privilege.** The task runs as the ordinary owner account (`NUC1\skyla`), not SYSTEM,
   not LocalSystem, not an administrator token. No elevation, no service account.
3. **No auto-login.** No `Winlogon\AutoAdminLogon=1`, no `DefaultPassword`, no stored-password
   logon type, no `InteractiveToken` principal. This is a hard boundary even though auto-login
   would also "solve" the problem.
4. **No public binding.** `server.mjs` must bind `127.0.0.1` (or `::1`) only. No `0.0.0.0`, no
   `::` wildcard, no LAN/public IP, no inbound host firewall rule, no Tailscale Funnel.
5. **Authenticated.** Cloudflare Access JWT verification must be on. `OMHER_ACCESS=off` is never
   written or rendered: `README.md:137-140` states that without Cloudflare Access there is no
   sign-in and warns never to enable Funnel; `server.mjs:770-772` disables the verifier only when
   `OMHER_ACCESS=off` and otherwise requires `OMHER_ACCESS_TEAM` and `OMHER_ACCESS_AUD`;
   `install-service.sh:621` refuses `OMHER_ACCESS=off` in `remote.env`.
6. **Token separation.** Phone token and host token are distinct, 32+ chars, URL-safe
   (`relay.mjs:234`, `install-service.sh:627-636`), the phone page carries only the phone token and
   the host token never reaches the page (`remote/relay.mjs:1-5`, `README.md:137-145`). Tokens are
   never on argv and never in URL logs: the phone uses the `omher.auth.<base64url>` WebSocket
   subprotocol for that reason (`relay.mjs:31-34, 74-83`); the loopback host relay URL
   `ws://127.0.0.1:<port>/relay?token=<host_token>` is passed only through the app's private
   environment and never logged or written into the task XML.
7. **Private configuration.** The secret-bearing `remote.env` is owner-only (mode `0600`/`0400`
   or equivalent owner-only Windows ACL) and separate from the app environment.
8. **Exposure is outbound only:** Cloudflare Tunnel (`cloudflared`) or a tailnet-only front door,
   with Cloudflare Access in front; never Funnel (`README.md:137-140`, contract NET-03).
9. **PR + rollback notes only.** No live reboot, no task/service registration, no firewall or
   registry change, no secrets in the repository.

## 3. Evidence from the snapshot

| Fact | Source |
|---|---|
| Windows autostart is a Startup-folder `omher.cmd` running `--background` | `autostart.rs:4-9, 19, 125-129, 146-160` |
| Remote web mode activates from a tokened `ws://127.0.0.1:<port>` relay env | `remote_web.rs:16-36` |
| Headless remote-web is default; main window loads `remote-host.html` and joins relay | `remote_web.rs:4-9, 89-92, 136-142, 145-154` |
| Server serves one loopback origin, binds `127.0.0.1` only | `server.mjs:1-4, 754` |
| Access verifier: every request except host relay must carry `Cf-Access-Jwt-Assertion` | `server.mjs:394-401, 466-484` |
| Server main requires team+aud unless `OMHER_ACCESS=off` | `server.mjs:769-782` |
| Server env contract: origin, port (default 8797), dist, Access team/aud, phone/host tokens | `server.mjs:774-789`, `install-service.sh:607-638` |
| systemd units: server reads `remote.env`; app gets only the relay URL after unsetting phone/host tokens and Access team/aud | `install-service.sh:470-508` (unset at line 501) |
| installer refuses `OMHER_ACCESS=off` in `remote.env` | `install-service.sh:621` |
| tokens are 32 random bytes hex, distinct URL-safe, file written mode 0600 | `install-service.sh:627-638` |
| phone and host tokens differ; page has only the phone token; auth stays off URL logs | `relay.mjs:1-5, 31-34, 74-83, 234, 258` |
| Remote Web Mode no-Access warning and never-Funnel rule | `README.md:131-145` (warning 137-140) |
| UI / bridge / remote host architecture; bridge loopback only; remote server split | `README.md:170-214` |
| Windows installer fetches WebView2 when missing; app installs per-user | `README.md:99-101` |
| Linux remote deployment runs headless under Xvfb via systemd | `install-service.sh:501`, `docs/omher-linux.md:22-30` |
| Windows SSH peer helper is unrelated to boot | `peer_windows.ps1:1-50` |

## 4. Design

### 4.1 Architecture

```
                 (outbound only)
  phone ──HTTPS──▶ Cloudflare Access ──▶ cloudflared tunnel ──┐
                  (JWT Cf-Access-Jwt-Assertion)              │  ws://127.0.0.1:<port>
                                                             ▼
  Windows boot (no sign-in)
  Task Scheduler: OMH-OmherBoot  [BootTrigger + PT{0..300}S, S4U, LeastPrivilege,
                                  IgnoreNew, RestartOnFailure PT1M x3, PT0S]
        │
        ▼
  <working_dir>\omher-boot-startup.exe launch --plan "<env_dir>\boot-plan.json"
        │  policy::check + ENV checks; reads owner-only <env_dir>\remote.env
        ├──▶ node.exe <server_script>            [env: origin, port, dist, Access team/aud,
        │                                          phone token, host token; NO OMHER_ACCESS=off]
        │      listens on 127.0.0.1:<port> (server.mjs:754)
        │      verifies Cloudflare Access JWT on every non-host request (server.mjs:466-484)
        └──▶ omher.exe  (headless remote-web mode, OMHER_REMOTE_COEXIST unset)
               env = ONLY OMHER_REMOTE_RELAY=ws://127.0.0.1:<port>/relay?token=<host_token>
                     (+ non-secret PATH/HOME-style vars)
               main webview loads remote-host.html + host.js (remote_web.rs:136-154)
               phone page gets only the phone token; host token never in page/argv/XML
```

Two processes, mirroring the two Linux systemd units (`install-service.sh:470-508`): the web
server owns the loopback HTTP/relay/bridge endpoint and the Access check; the app (headless
remote-web) owns the host side of the relay and the local bridge to Hermes.

### 4.2 `StartupPlan` contract

The plan is one JSON document with `"schema": "omher-boot-startup/plan/v1"` and the fields defined
in `CONTRACT.md` (`src/model.rs`): task identity, principal and trigger, paths, loopback bind,
Access settings, exposure kind, token properties and tamper flags. Secret token values are
supplied at install time and are not shown in this document or committed; fixtures use clearly
non-secret test values. `policy::check(&plan)` must return an empty finding list for a plan to be
usable; `render_task_xml`, `render_env_file` and `render_page_safe_app_env` refuse non-compliant
plans with the finding codes.

### 4.3 Scheduled Task `OMH-OmherBoot`

Rendered as Task Scheduler 1.3 XML (`render::render_task_xml`) with:

- **Trigger:** one `<BootTrigger>` with `<Enabled>true</Enabled>` and `<Delay>PT{delay}S</Delay>`
  where delay is 0–300 s. The short delay gives storage, network and WebView2 time to come up
  after boot; no `<LogonTrigger>`.
- **Principal:** `<UserId>` = the ordinary owner account (`NUC1\skyla`);
  `<LogonType>S4U</LogonType>` ("run whether the user is logged on or not", no stored password,
  no interactive token); `<RunLevel>LeastPrivilege</RunLevel>`.
- **Settings:** `MultipleInstancesPolicy=IgnoreNew`, `RestartOnFailure` (`PT1M`, count 3),
  `ExecutionTimeLimit=PT0S` (no scheduler kill while healthy), `AllowHardTerminate=true`,
  `StartWhenAvailable=false`, `RunOnlyIfNetworkAvailable=false`,
  `DisallowStartIfOnBatteries=false`, `StopIfGoingOnBatteries=false`, `WakeToRun=false`,
  `RunOnlyIfIdle=false`, `AllowStartOnDemand=true`, `Enabled=true`, `Hidden=false`,
  `UseUnifiedSchedulingEngine=true`, `Priority=7`, and the idle settings from the contract. The
  battery flags are deliberate: NUC 1 may sit on a UPS/battery-backed supply and must start even
  if Windows reports battery power.
- **Action:** `<Exec><Command>{working_dir}\omher-boot-startup.exe</Command>
  <Arguments>launch --plan "{env_dir}\boot-plan.json"</Arguments>
  <WorkingDirectory>{working_dir}</WorkingDirectory></Exec>`. No token, no `OMHER_ACCESS`,
  no password is present in the XML. Values are XML-escaped.

`boot-plan.json` lives next to `remote.env` in `{env_dir}` and is the launcher's argument. The
`StartupPlan` model carries `phone_token`/`host_token` fields, so an installed `boot-plan.json`
contains secret material unless redacted; keep it owner-only with the same protection as
`remote.env` and never commit it. The rendered task XML, `app.env` and rollback notes never
contain a token (`XML-05`); the launcher reads the runtime values from the owner-only `remote.env`.

### 4.4 Launcher: `omher-boot-startup.exe launch --plan boot-plan.json`

The Task Scheduler action. Planned runtime behaviour (tested at the policy/render level in this
crate; not run live on NUC 1):

1. Parse and validate the plan. Run `policy::check(plan)`; any finding is a hard failure (non-zero
   exit), which lets Task Scheduler's `RestartOnFailure` retry up to 3 times, then stops.
2. Read `<env_file>` (owner-only) and cross-check it (`check_env_file`): exactly the seven keys
   below, `127.0.0.1`/`::1` bind, distinct phone/host tokens, host token only on the
   `OMHER_HOST_TOKEN` line, never `OMHER_ACCESS=off`. Also confirm the file is owner-only and not
   readable by other local users; refuse otherwise.
3. Start the web server:
   `node.exe <server_script>` with the `remote.env` environment:
   `OMHER_WEB_ORIGIN`, `OMHER_WEB_PORT`, `OMHER_DIST`, `OMHER_ACCESS_TEAM`, `OMHER_ACCESS_AUD`,
   `OMHER_PHONE_TOKEN`, `OMHER_HOST_TOKEN`. `OMHER_ACCESS` is **not** set (server's default is
   Access on, `server.mjs:770-772`). The server binds `127.0.0.1:<port>` (`server.mjs:754`).
4. Wait for readiness: the server's loopback listener accepts a connection, and (when exposed)
   the outbound tunnel is connected. On timeout, fail non-zero and stop child processes launched
   by this invocation.
5. Start the desktop app: `omher.exe` with a stripped environment containing **only**
   `OMHER_REMOTE_RELAY=ws://127.0.0.1:<port>/relay?token=<host_token>` plus non-secret
   `PATH`/`HOME`/`USERPROFILE`-style variables needed to find Hermes. Do **not** pass
   `OMHER_PHONE_TOKEN`, `OMHER_HOST_TOKEN`, `OMHER_ACCESS_TEAM` or `OMHER_ACCESS_AUD`; this
   mirrors `install-service.sh:501` (`unset OMHER_PHONE_TOKEN OMHER_HOST_TOKEN OMHER_ACCESS_TEAM
   OMHER_ACCESS_AUD`). Do **not** set `OMHER_REMOTE_COEXIST`; unset means headless
   (`remote_web.rs:4-9, 89-92`). No token is ever placed on argv. Logs never print the relay URL,
   token or env contents.
6. Supervise the children for the lifetime of the task: if either exits, exit non-zero so the
   scheduler's retry policy applies; `IgnoreNew` prevents overlapping launches while a restart is
   in progress.
7. `End`/delete of the task ends the whole job object (launcher + node + omher).

A preflight failure never leaves a partially configured public service: the server is not bound
publicly at any point, and the launcher stops what it started.

### 4.5 Configuration files

**`<env_dir>\remote.env`** (`render::render_env_file`, LF, trailing newline, mode `0600` or
`0400`, owner-only ACL), lines in this fixed order:

```
OMHER_WEB_ORIGIN=https://<access-host>
OMHER_WEB_PORT=<1..65535>
OMHER_DIST=<working_dir>\dist
OMHER_ACCESS_TEAM=<name>.cloudflareaccess.com
OMHER_ACCESS_AUD=<audience>
OMHER_PHONE_TOKEN=<phone-token>
OMHER_HOST_TOKEN=<host-token>
```

No `OMHER_ACCESS=off` line can ever be rendered (`ENV-01`). The server's own env contract is
`server.mjs:769-782`; the installer's env writer is `install-service.sh:607-638`.

**`<env_dir>\app.env`** (`render::render_page_safe_app_env`): exactly one line,

```
OMHER_REMOTE_RELAY=ws://127.0.0.1:<port>/relay?token=<host_token>
```

This is the only secret the app environment gets. It contains the host token (needed for the
loopback relay), and never the phone token, Access team or audience. The relay enforces role
separation with constant-time comparison (`relay.mjs:234, 258`), and the phone page is served
only the phone token (`relay.mjs:1-5`).

**`<env_dir>\boot-plan.json`**: the `StartupPlan` JSON the task action passes to `launch`. It
contains token fields by schema, so treat it as owner-only and never commit it; the task XML has
no token values.

**`<env_dir>\task.xml`**: the rendered Task Scheduler 1.3 XML (no token/password), imported by
`schtasks /Create /TN ... /XML`. Re-running `policy::check_task_xml` on the installed XML
detects tampering (added `<LogonTrigger>`, `<LogonType>Password`, `<RunLevel>HighestAvailable`,
`<Password>`, public bind, token value, `OMHER_ACCESS=off`, missing `IgnoreNew`).

### 4.6 Authentication and exposure

- Every request to the remote web server except the app's own loopback relay socket must carry a
  valid `Cf-Access-Jwt-Assertion` verified against the configured Access team and audience
  (`server.mjs:394-401, 466-484, 771`). The phone token cannot be fetched from the loopback port
  by anything that did not come through Access.
- The phone WebSocket authenticates with the `omher.auth.<base64url>` subprotocol, so the token
  does not ride in a URL that the tunnel edge logs (`relay.mjs:31-34, 74-83`). Loopback host
  relay uses `?token=` only inside the machine (`remote_web.rs:23-36`); that URL stays in the
  app's private environment.
- Exposure: `cloudflare-tunnel` (outbound `cloudflared` to the loopback port, with the Access
  application attached) is the primary path. `tailscale-serve` is accepted by the schema only as
  a tailnet-only front door, and **only** with the Access verifier still enabled; if the front
  door cannot carry a valid Access JWT, the server fails closed and refuses requests. Tailscale
  Funnel is rejected (`NET-03`, `README.md:137-140`). The server never listens on a public
  address (`server.mjs:754`).
- External prerequisites (not created by this crate): the Cloudflare Access application, tunnel,
  DNS hostname, and the Access team domain + AUD value; or the tailnet/Serve configuration. These
  are supplied into the plan at install time.

### 4.7 Privacy and secrets

- No secret appears in this document, the task XML, the boot plan output, argv, logs, page, or
  the app environment except the host token in the single relay line of `app.env`.
- `remote.env` is owner-only; tokens are distinct, 32–256 URL-safe chars (`TOK-01/02`,
  `ENC-01`, `install-service.sh:627-638`).
- The host token is never embedded in the phone page (`TOK-05`, `relay.mjs:1-5`).

## 5. Control table (policy code → control)

`policy::check(&plan)` enforces plan-level rules; `policy::check_task_xml` and
`policy::check_env_file` enforce the same guarantees on rendered/installed artifacts (tamper
detection); `render::*` refuses to render a plan with any finding; `replay` exercises fixtures.

| Code | Enforced rule | Control it gives |
|---|---|---|
| `SCHEMA-01` | `schema == "omher-boot-startup/plan/v1"` | Versioned plan contract; unknown/mistyped plans are refused before rendering. |
| `TASK-01` | `task_name` non-empty, 1–64 chars, ASCII letters/digits/`-`/`_` | Safe, unambiguous task name (`OMH-OmherBoot`); no command/XML injection through the name. |
| `BOOT-01` | `trigger_kind == Boot` and `trigger_enabled` | Starts at machine boot, not at user logon; task cannot be silently disabled. |
| `BOOT-02` | `trigger_delay_secs` 0–300 | Bounded boot delay: enough for disk/network/WebView2 after reboot, never an indefinite wait. |
| `PRIV-01` | `logon_type == S4U` | Runs whether or not the user is signed in; no stored password, no interactive token, no service account. |
| `PRIV-02` | `run_level == LeastPrivilege` | Non-elevated token; no admin rights to the app, node server or bridge. |
| `PRIV-03` | `store_password == false` | No saved credential for the principal; no password material in the scheduler store. |
| `ACCT-01` | `account` non-empty and not SYSTEM / `NT AUTHORITY\SYSTEM` / `LocalSystem` | Refuses SYSTEM-level execution; runs as the ordinary owner. |
| `ACCT-02` | `account_is_admin == false` and `account_is_system == false` | Plan cannot claim/use an administrator or SYSTEM identity. |
| `AUTO-01` | `auto_login_enabled == false` | No `Winlogon\AutoAdminLogon`-style automatic logon as a shortcut. |
| `AUTO-02` | `auto_admin_logon == 0` | No `AutoAdminLogon=1` value in the plan/install. |
| `AUTO-03` | `default_password_present == false` | No `DefaultPassword` in Winlogon; no plaintext auto-login secret. |
| `NET-01` | `bind_host` is `127.0.0.1` or `::1` | Server listens on loopback only; rejects `0.0.0.0`, `::`, `*`, LAN/public IPs, hostnames. |
| `NET-02` | `web_port` in 1..=65535 (nonzero `u16`) | Valid explicit loopback port (NUC 1: 8797); no OS-assigned/zero ambiguity. |
| `NET-03` | `exposure_kind != TailscaleFunnel` | Never expose the port to the public internet via Funnel (`README.md:137-140`). |
| `NET-04` | `public_listener == false` | No public listener declared or started. |
| `NET-05` | `inbound_firewall_rule == false` | No inbound host firewall rule opened for the port. |
| `ORIGIN-01` | `web_origin` is `https://` + valid host, no path/query/userinfo/port-0, not loopback for Access hosts | Matches what the server compares against the browser `Origin` (`server.mjs:773-775`); prevents origin confusion and loopback-as-public-origin. |
| `AUTH-01` | `access_mode == CloudflareAccess` (reject `off`/`none`) | Authentication required; mirrors `server.mjs:770-772` and `install-service.sh:621`. |
| `AUTH-02` | `access_team` matches team hostname shape and ends `.cloudflareaccess.com` | Verifier checks JWTs against the right Cloudflare Access team issuer. |
| `AUTH-03` | `access_aud` non-empty, 1–256 chars, no whitespace/control chars | Verifier checks the right Access application audience; no config injection. |
| `AUTH-04` | `access_verifier_enabled == true` | Verifier must be on in the server (`server.mjs:398-400, 466-484`). |
| `TOK-01` | `phone_token` and `host_token` each 32–256 chars, `[A-Za-z0-9_-]` only | High-entropy, URL-safe tokens compatible with `relay.mjs`/`remote_web.rs`. |
| `TOK-02` | `phone_token != host_token` | Role separation; enforced at runtime by `relay.mjs:234` and `install-service.sh:636`. |
| `TOK-03` | `tokens_in_argv == false` | Tokens never visible in process command lines. |
| `TOK-04` | `token_file_mode` is `0600` or `0400` | Secret env file is owner-read/write (or read-only), never group/world readable. |
| `TOK-05` | `host_token_in_page == false` | Host token stays in the app process; the phone page only gets the phone token (`relay.mjs:1-5`). |
| `ENC-01` | `env_file_owner_only == true` | Owner-only protection for `remote.env` (Windows ACL / POSIX mode). |
| `PATH-01` | `omher_exe`, `node_exe`, `server_script`, `working_dir`, `env_file` are absolute `X:\...` paths, no control chars, no `..` component | No PATH hijack, no relative/ambiguous executable or file resolution, no traversal. |
| `PATH-02` | `env_file` distinct from `working_dir`/`server_script`/`omher_exe`/`node_exe` | Secret file cannot overwrite or alias an executable/script/working directory path. |
| `XML-01` | Task XML has `<BootTrigger>`, no `<LogonTrigger>` | Installed XML still starts at boot, not logon (tamper detection). |
| `XML-02` | Task XML has `<LogonType>S4U</LogonType>` only (no `Password`/`InteractiveToken`/`ServiceAccount`) | Installed principal still runs without logon and without stored password. |
| `XML-03` | Task XML has `<RunLevel>LeastPrivilege</RunLevel>`, no `HighestAvailable` | Installed task stays unprivileged. |
| `XML-04` | No `<Password>` element / no `store_password=true` | No credential material in the task definition. |
| `XML-05` | No `0.0.0.0`/`::` bind value, no phone/host token value, no `OMHER_ACCESS=off` | Task XML cannot leak secrets or ask for public/Access-off behavior. |
| `XML-06` | Task XML has `MultipleInstancesPolicy=IgnoreNew` | No overlapping instances on restart/timer/trigger races. |
| `ENV-01` | `remote.env` never contains `OMHER_ACCESS=off` | Authentication cannot be disabled through the env file (`install-service.sh:621`). |
| `ENV-02` | `remote.env` has `OMHER_ACCESS_TEAM=` and `OMHER_ACCESS_AUD=` matching the plan | Server starts with the verified team/audience (`server.mjs:771`). |
| `ENV-03` | `remote.env` has matching `OMHER_PHONE_TOKEN=`/`OMHER_HOST_TOKEN=`; host ≠ phone | Tokens match the approved plan and stay distinct (`relay.mjs:234`). |
| `ENV-04` | `remote.env` binds only `127.0.0.1`/`::1`; no public `OMHER_LISTEN`/`HOST` line | No public bind smuggled into the env file. |
| `ENV-05` | Host token appears only on the `OMHER_HOST_TOKEN=` line | Host token never leaks into an app-visible or page-visible variable. |

## 6. Threats and controls

| Threat | Control | Residual / note |
|---|---|---|
| **Tailnet peer without Access** opens `https://<origin>` or hits the loopback tunnel | Server requires a valid `Cf-Access-Jwt-Assertion` for every request except the host's own loopback relay (`server.mjs:394-401, 466-484`); plan requires Access mode/team/aud/verifier (`AUTH-01..04`). If a tailnet front door cannot present a valid JWT, requests fail closed. Funnel is rejected (`NET-03`). | Access app/tunnel/DNS are external prerequisites; not exercised live here. |
| **Local non-admin user reads the env** | `remote.env` is owner-only (`ENC-01`, `TOK-04`, mode `0600`/`0400` or owner-only ACL); rendered app env has only the relay line; logs omit tokens. | Windows ACL behavior on NUC 1 is not verified live; file mode is a plan/contract assertion. |
| **Stolen phone token** | Token is long random URL-safe (`TOK-01`), usable only while a valid Access JWT also passes the verifier; relay has auth failure lockout (`relay.mjs:26-30, 47-72`) and phone-allow command allow-list (`README.md:157-166`). Revoke by rotating `OMHER_PHONE_TOKEN` in `remote.env` and restarting. | If Access is bypassed via a misconfigured tunnel, the token is the only remaining gate: external configuration must keep Access attached. |
| **Stolen host token** | Host token never enters the page (`TOK-05`, `relay.mjs:1-5, 258`), never argv (`TOK-03`), never task XML (`XML-05`), only in owner-only `remote.env` and the private app env relay line (`ENV-05`). Role check rejects host token from phone sockets. Rotate both tokens if exposed and re-render. | Terminal security depends on the owner account and file ACLs. |
| **Stale or tampered task XML** (someone adds logon trigger, password logon, highest privileges, public bind, token, or Access off) | `policy::check_task_xml` re-validates the installed XML and fails on `XML-01..06`; `check_env_file` fails on `ENV-01..05`; the launcher refuses to start on findings; rollback disables/deletes the task. | Re-importing a hand-edited XML requires an explicit admin action; detection is via the checked artifacts, not a live watcher. |
| **Crash loop / repeated failure** | `IgnoreNew` + `RestartOnFailure` (`PT1M`, count 3) + `ExecutionTimeLimit PT0S`; the launcher exits non-zero on preflight/readiness failure so retries are bounded; rollback disables the task first (`RB-01`). | A persistent fault (e.g. missing WebView2) will exhaust 3 retries and stay stopped; rollback/repair needed. |
| **Battery / power event** | `DisallowStartIfOnBatteries=false`, `StopIfGoingOnBatteries=false`: task starts and keeps running on battery/UPS; `WakeToRun=false` does not wake the machine. | If the machine is off, nothing runs until next boot (by design). |
| **Reboot with nobody signed in** | `BootTrigger` + S4U principal (`BOOT-01`, `PRIV-01`): task runs without an interactive desktop session. | Session 0: omher's headless remote-web mode still creates a Tauri webview (`remote_web.rs:136-154`); session-0 WebView2 behaviour on NUC 1 is unverified (see gaps). The launcher preflight/readiness check and rollback are the safety net. |
| **Crash/reboot leaves orphans** | `MultipleInstancesPolicy=IgnoreNew`; task job object ends the tree on `schtasks /End` (`RB-02`); rollback verifies no listener on `bind_host:port` (`RB-07`). | Manual `taskkill` of unrelated `node.exe`/`omher.exe` is out of scope for RB-02; do not kill user processes broadly. |

## 7. Rejected alternatives

- **Startup folder only (`omher.cmd --background`).** Current state; only runs after an
  interactive logon (`autostart.rs:4-9, 125-129, 146-160`), so after a reboot with nobody signed
  in omher and the remote host never start. Kept as a backup/restore item, not the boot mechanism.
- **Winlogon auto-logon (`AutoAdminLogon=1`, `DefaultPassword`).** Would require storing the
  password and leaving an interactive session open; explicitly forbidden (`AUTO-01..03`).
- **Task with stored-password logon (`LogonType=Password`).** Requires saving account secrets in
  Task Scheduler and permits interactive-session semantics; `PRIV-01/03` and `XML-02/04` reject it.
- **`HighestAvailable` / administrator principal / SYSTEM.** Unnecessary for binding a loopback
  port and launching user processes; widens blast radius; rejected by `PRIV-02`, `ACCT-01/02`,
  `XML-03`. Installing the task itself is a separate, reviewed admin step; the task runs least
  privilege.
- **`InteractiveToken` principal.** Runs only when the user is logged on, which reintroduces the
  original problem; rejected by `PRIV-01`.
- **Binding `0.0.0.0` or adding a host firewall inbound rule.** Exposes the page on LAN/public
  interfaces, bypassing the tunnel/Access edge; rejected by `NET-01`, `NET-04`, `NET-05`,
  `XML-05`, `ENV-04`.
- **Tailscale Funnel.** Publishes the loopback port to the public internet and cannot rely on
  Cloudflare Access; rejected by `NET-03` and the README warning (`README.md:137-140`).
- **`OMHER_ACCESS=off`.** The page and token would be served to anyone who can open the address
  (`README.md:137-140`, `server.mjs:770-772`), and the installer refuses it
  (`install-service.sh:621`); rejected by `AUTH-01`, `XML-05`, `ENV-01`.
- **Tokens on argv, in URL logs, or in the page.** Process command lines and tunnel edge logs are
  readable/collected; the host token in the page would let a phone act as host. Rejected by
  `TOK-03`, `TOK-05`, `XML-05`, `ENV-05`; the phone uses the auth WebSocket subprotocol
  (`relay.mjs:31-34`).
- **Hardware-backed secrets / DPAPI / credential manager (out of scope).** Not part of Backlog
  38's minimal contract; the plan models an owner-only env file and keeps the door open for a
  future protector without changing the policy codes.

## 8. Honest gaps / not verified live

- **Not run live.** This work produced design, policy, renderers and fixtures/replay only. No
  task was registered, no service installed, no config written under `%LOCALAPPDATA%` or
  Task Scheduler, and **no reboot was performed**.
- **Session 0 / WebView2.** Headless remote-web mode still creates a Tauri webview that loads
  `remote-host.html` and runs `host.js` (`remote_web.rs:136-154`), and Windows installs depend on
  WebView2 (`README.md:99-101`). How WebView2 behaves in a non-interactive S4U session 0 on NUC 1
  has not been tested. The launcher keeps a preflight/readiness check (loopback listener + relay)
  and the rollback path is ready if the webview cannot start in that session.
- **Scheduled task registration and XML import** with S4U on NUC 1 are not exercised; the XML is
  rendered and policy-checked only.
- **Cloudflare Access application, tunnel, DNS, Access team domain and AUD** are external
  prerequisites supplied at install time; they are not created or verified by this crate.
- **Windows ACL owner-only semantics** for `remote.env` are asserted by plan flags and rendered
  mode; the actual ACL hardening step is an install-time operation not run here.
- **Launcher runtime (`launch`) process supervision** is specified here; the crate's CLI exposes
  `check`, `render`, `rollback`, `replay` and `help` only, and the tests cover the policy, XML,
  env, rollback and replay contract. The `launch` entry point that the rendered task invokes is
  part of the separate install/launcher step and live spawn of `node.exe` and `omher.exe` was not
  run.
- **Tailscale Serve** is accepted by the schema only with the Access verifier kept on; a deployment
  whose front door cannot carry `Cf-Access-Jwt-Assertion` will fail closed and is not a working
  exposure path until resolved externally.
- **Observed test results** are reported in the PR body / run artifacts, not asserted in this
  document.

## 9. PR and rollback notes only

- This change ships the `omher-boot-startup` crate (std-only Rust policy, renderers, rollback
  steps, fixtures) and these documents. Nothing was applied live: no task, no service, no env
  file, no registry write, no firewall rule, no reboot.
- Rollback procedure, backup scope and re-apply steps: see [`ROLLBACK.md`](ROLLBACK.md), which
  matches `render::rollback_steps` `RB-01`..`RB-07` and `render::render_rollback`.
- No secrets are included in this repository; real tokens stay in the owner-only `remote.env` on
  the machine.
