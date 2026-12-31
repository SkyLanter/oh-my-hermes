# Rollback notes — omher-boot-startup

Task: `OMH-OmherBoot`  |  Account: `NUC1\skyla`  |  Bind: `127.0.0.1:8797`

> Backup note: install backs up `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd` and any existing task XML export to `C:\ProgramData\omher\backup\` before the change. Never modify Winlogon AutoAdminLogon (it must stay 0).

This file is the human-readable copy of what `render::render_rollback(&plan)` prints and what the
`omher-boot-startup rollback --plan FILE` command produces for the NUC 1 plan
(`fixtures/valid_plan.json`: `task_name = OMH-OmherBoot`, `account = NUC1\skyla`,
`env_file = C:\ProgramData\omher\remote.env`, `bind_host = 127.0.0.1`, `web_port = 8797`).
For another plan, the renderer substitutes that plan's `task_name`, `env_file`, parent
`{env_dir}`, `bind_host` and `web_port` into the same seven commands; the step ids, titles and
order are fixed (`RB-01` … `RB-07`).

Nothing in this document has been executed against a live NUC 1. No task was registered, no reboot
was run, and no secret is stored here.

## Ordered rollback procedure (RB-01 … RB-07)

1. **RB-01 — Disable the scheduled task**

   ```
   schtasks.exe /Change /TN "OMH-OmherBoot" /DISABLE
   ```

2. **RB-02 — Stop the running task and its launcher tree**

   ```
   schtasks.exe /End /TN "OMH-OmherBoot"
   ```

   `/End` ends the task's job object, which contains the launcher (`omher-boot-startup.exe`), the
   `node.exe` remote server and the `omher.exe` host started by that invocation. Do not run a broad
   `taskkill /IM node.exe` or `taskkill /IM omher.exe`: that would hit unrelated processes in the
   user's interactive session.

3. **RB-03 — Delete the scheduled task**

   ```
   schtasks.exe /Delete /TN "OMH-OmherBoot" /F
   ```

4. **RB-04 — Remove the remote env file**

   ```
   powershell.exe -NoProfile -Command Remove-Item -LiteralPath "C:\ProgramData\omher\remote.env" -Force
   ```

5. **RB-05 — Remove the boot plan file**

   ```
   powershell.exe -NoProfile -Command Remove-Item -LiteralPath "C:\ProgramData\omher\boot-plan.json" -Force
   ```

6. **RB-06 — Restore the pre-change backup (Startup folder omher.cmd and prior task XML export)**

   ```
   powershell.exe -NoProfile -Command if (Test-Path -LiteralPath "C:\ProgramData\omher\backup") { Copy-Item -LiteralPath "C:\ProgramData\omher\backup\omher.cmd" -Destination "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd" -Force; if (Test-Path -LiteralPath "C:\ProgramData\omher\backup\OMH-OmherBoot.xml") { schtasks.exe /Create /TN "OMH-OmherBoot" /XML "C:\ProgramData\omher\backup\OMH-OmherBoot.xml" /F } }
   ```

   This only copies back when the backup directory exists; if there was no prior Startup entry or
   no prior task XML export, the corresponding command is skipped. Restoring the Startup
   `omher.cmd` restores the prior behavior (interactive logon only, `--background`), not boot
   startup.

7. **RB-07 — Verify rollback: task gone, no listener on the bind address, Winlogon AutoAdminLogon still 0**

   ```
   schtasks.exe /Query /TN "OMH-OmherBoot" & netstat.exe -ano | findstr "127.0.0.1:8797" & reg.exe query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon" /v AutoAdminLogon
   ```

## What was backed up before the change

Install takes these backups **before** registering the task or replacing any autostart entry, into
`<env_dir>\backup\` (NUC 1: `C:\ProgramData\omher\backup\`):

- `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd` (the existing per-user
  Startup entry from `src-tauri/src/autostart.rs:4-9, 125-129, 146-160`), if present, copied to
  `<env_dir>\backup\omher.cmd`.
- Any existing `OMH-OmherBoot` task XML export (for example
  `schtasks.exe /Query /TN "OMH-OmherBoot" /XML`), saved as `<env_dir>\backup\OMH-OmherBoot.xml`,
  if a task with that name already existed.

Neither backup contains a token or password: `omher.cmd` holds only the executable path and
`--background`, and the rendered task XML is checked by `policy::check_task_xml` to contain no
phone/host token, no password, no public bind and no `OMHER_ACCESS=off` (`XML-01` … `XML-06`).
`remote.env` is generated/updated at install time and is **not** backed up because it holds the
two tokens; after rollback it is removed (RB-04) and a re-apply generates fresh tokens.

## How to verify the rollback succeeded

Run the three checks in RB-07 and confirm:

1. **Task is gone:** `schtasks.exe /Query /TN "OMH-OmherBoot"` exits non-zero with "cannot find
   the file" / task not found. `schtasks.exe /Query /TN "OMH-OmherBoot" /XML` likewise fails.
2. **No loopback listener:** `netstat.exe -ano | findstr "127.0.0.1:8797"` prints no listening
   line for port 8797 (the remote server binds `127.0.0.1` only — `server.mjs:754`). No
   `node.exe` remote server or headless `omher.exe` started by the task remains.
3. **Winlogon untouched:** `reg.exe query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon" /v AutoAdminLogon`
   shows `0` or the value is absent, exactly as before the change. `DefaultPassword` was never
   written. This rollback never modifies Winlogon.

Optional extra confirmation: the Startup `omher.cmd` exists again only if a backup was present
(RB-06), and it still contains `--background` (`autostart.rs:125-129, 19`); it does not start
remote-web mode on its own.

## How to re-apply

Re-apply is a separate, reviewed change; it was not performed by this PR.

1. Validate the plan with the crate: `omher-boot-startup check --plan boot-plan.json` must exit 0
   with empty findings. Render artifacts:
   `omher-boot-startup render --plan boot-plan.json --out-dir <env_dir>` writes `task.xml`,
   `remote.env`, `app.env` and `rollback.md`.
2. Re-take the backups into `<env_dir>\backup\` (Startup `omher.cmd` and any prior task XML
   export) before changing anything.
3. Write `<env_dir>\remote.env` owner-only (mode `0600`/`0400` or owner-only ACL) with the seven
   lines from `render_env_file`: `OMHER_WEB_ORIGIN`, `OMHER_WEB_PORT`, `OMHER_DIST`,
   `OMHER_ACCESS_TEAM`, `OMHER_ACCESS_AUD`, `OMHER_PHONE_TOKEN`, `OMHER_HOST_TOKEN` — distinct
   tokens, 32+ URL-safe chars, never `OMHER_ACCESS=off`.
4. Register the task from the rendered XML (reviewed admin action):
   `schtasks.exe /Create /TN "OMH-OmherBoot" /XML "<env_dir>\task.xml" /F`. Confirm with
   `schtasks.exe /Query /TN "OMH-OmherBoot" /XML` that the installed XML still passes
   `policy::check_task_xml` (BootTrigger, S4U, LeastPrivilege, IgnoreNew, no `<Password>`, no
   token, no public bind, no `OMHER_ACCESS=off`).
5. Ensure the exposure prerequisite is in place externally (Cloudflare Access application,
   outbound `cloudflared` tunnel to `127.0.0.1:<port>`, DNS host, Access team + AUD), or a
   tailnet-only front door that still presents a valid `Cf-Access-Jwt-Assertion`. Never Funnel.
6. Start the task on demand for a readiness check
   (`schtasks.exe /Run /TN "OMH-OmherBoot"`), verify `127.0.0.1:<port>` listens and Access rejects
   a request without a JWT, then let the next reboot exercise the BootTrigger. Roll back again
   with RB-01 … RB-07 if anything fails.

## What was NOT changed

- **No auto-login registry write.** `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon`
  `AutoAdminLogon` / `DefaultPassword` were not created, changed or cleared; `AUTO-01` … `AUTO-03`
  enforce that the plan leaves them off.
- **No firewall rule.** No Windows Defender Firewall inbound rule was added (`NET-05`).
- **No public listener.** The server stays on `127.0.0.1`/`::1` (`NET-01`, `NET-04`,
  `server.mjs:754`); no `0.0.0.0`, no `::`, no LAN/public bind.
- **No Tailscale Funnel** (`NET-03`), and **no `OMHER_ACCESS=off`** (`AUTH-01`, `ENV-01`,
  `XML-05`, `server.mjs:770-772`, `install-service.sh:621`).
- **No live reboot, no task registration, no service install, no live config write.** This PR
  ships design, crate code, fixtures and these notes only; nothing was applied on NUC 1.
- **No secrets committed.** Tokens live only in the owner-only `remote.env` on the machine;
  fixtures use clearly non-secret test values.
