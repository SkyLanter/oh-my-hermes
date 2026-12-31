#38 Restore omher after NUC 1 reboot: Private authenticated startup PR and rollback notes only

## Summary

Backlog 38 (rid `dot-astra-20261231-0944-38`). omher's Windows "Launch at login" is a Startup-folder
`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\omher.cmd` that runs `omher.exe --background`
only after an interactive user logon (`apps/omher/src-tauri/src/autostart.rs:4-9, 125-129, 146-160`).
After a NUC 1 reboot with nobody signed in, omher — its loopback bridge, its headless remote-web
mode (`apps/omher/src-tauri/src/remote_web.rs:16-36, 89-92`) and the remote web server
(`apps/omher/remote/server.mjs`, loopback only) — is not running. This PR designs and tests the
authenticated, private, least-privilege boot startup and ships the rollback notes. **No live reboot,
task registration, service install, firewall, registry or config change was made.**

The change is a new std-only Rust crate `omher-boot-startup/` (zero external crates, no Python, no
build script) that encodes the startup contract:

- **No interactive sign-in:** Windows Task Scheduler 1.3 task `OMH-OmherBoot` with a `BootTrigger`
  (delay 30 s), rendered from a `StartupPlan` and validated by `policy::check`.
- **Least privilege:** principal `LogonType=S4U` (run whether the user is logged on or not, no
  stored password), `RunLevel=LeastPrivilege`, ordinary owner account (`NUC1\skyla`) — never SYSTEM,
  never Administrators, never `HighestAvailable`, never `InteractiveToken`, never `Password`.
- **No auto-login:** `Winlogon AutoAdminLogon=0`, no `DefaultPassword`, no stored password.
- **No public binding:** the web server binds `127.0.0.1` (or `::1`) only — no `0.0.0.0`, no `::`,
  no inbound firewall rule, no Tailscale Funnel.
- **Authenticated:** Cloudflare Access JWT verification on (`OMHER_ACCESS_TEAM` + `OMHER_ACCESS_AUD`,
  verifier enabled); `OMHER_ACCESS=off` is refused in the plan, the rendered task XML and the
  rendered `remote.env` (per `README.md:137-140`, `remote/server.mjs:770-772`,
  `remote/install-service.sh:621`).
- **Token hygiene:** distinct phone/host tokens (32+ URL-safe chars), never on argv, never in the
  page; the app child gets only `OMHER_REMOTE_RELAY=ws://127.0.0.1:<port>/relay?token=<host_token>`,
  mirroring `remote/install-service.sh:470-508`.
- **Rollback notes:** 7 ordered steps `RB-01`…`RB-07` (disable task, end task, delete task, remove
  `remote.env`, remove `boot-plan.json`, restore the pre-change backup, verify task gone + no loopback
  listener + AutoAdminLogon untouched), rendered by `rollback --plan FILE` and written in
  `ROLLBACK.md`.

## Change list

- `omher-boot-startup/Cargo.toml` — package `omher-boot-startup`, edition 2021, empty `[dependencies]`.
- `omher-boot-startup/src/lib.rs` — module wiring (`json`, `model`, `policy`, `render`).
- `omher-boot-startup/src/json.rs` — std-only JSON `Value`: parse, accessors, compact output.
- `omher-boot-startup/src/model.rs` — `StartupPlan` + `TriggerKind`/`LogonType`/`RunLevel`/`AccessMode`/`ExposureKind`, JSON round-trip.
- `omher-boot-startup/src/policy.rs` — 41 stable rule codes: plan (`SCHEMA-01`…`PATH-02`), rendered task XML tamper checks (`XML-01`…`XML-06`), rendered `remote.env` tamper checks (`ENV-01`…`ENV-05`).
- `omher-boot-startup/src/render.rs` — `render_task_xml`, `render_env_file`, `render_page_safe_app_env`, `rollback_steps`, `render_rollback`.
- `omher-boot-startup/src/main.rs` — CLI `check`, `render`, `rollback`, `replay`, `help`.
- `omher-boot-startup/fixtures/` — `valid_plan.json`, 10 invalid plan fixtures, `replay.json` (11 cases).
- `omher-boot-startup/tests/contract.rs` — 9 integration tests (policy, render, tamper detection, CLI).
- `omher-boot-startup/DESIGN.md`, `ROLLBACK.md`, `README.md` — design + threat model, rollback notes, usage.
- `omher-boot-startup/evidence/` — real build/test/CLI outputs and the four rendered artifacts for the valid plan.
- `omher-boot-startup/PR_BODY.md`, `REPO_STATUS.md` — this body and repository/branch verification.
- `docs/omher-windows-boot-startup.md` — repository-level design + rollback entry point.

## Rules table

| Rule family | Enforces |
|---|---|
| `SCHEMA-01`, `TASK-01` | `omher-boot-startup/plan/v1`, task name shape |
| `BOOT-01/02` | `BootTrigger` enabled, delay 0..=300 s (no logon-only startup) |
| `PRIV-01/02/03` | `LogonType S4U`, `RunLevel LeastPrivilege`, `store_password=false` |
| `ACCT-01/02` | owner account, not SYSTEM / not admin |
| `AUTO-01/02/03` | no `AutoAdminLogon`, no `DefaultPassword`, no auto-login |
| `NET-01..05` | loopback bind, valid port, no Funnel, no public listener, no inbound firewall rule |
| `ORIGIN-01` | `https://` origin, valid host, not loopback |
| `AUTH-01..04` | `cloudflare-access` mode, team `*.cloudflareaccess.com`, non-empty `aud`, verifier enabled |
| `TOK-01..05` | token shape, distinct tokens, not on argv, owner-only token file mode, host token never in page |
| `ENC-01` | `remote.env` owner-only |
| `PATH-01/02` | absolute Windows paths, no control chars/`..`, env file distinct from executables/dirs |
| `XML-01..06` | rendered task XML must keep BootTrigger/S4U/LeastPrivilege/IgnoreNew, no `<Password>`, no token, no public bind, no `OMHER_ACCESS=off` |
| `ENV-01..05` | rendered env must keep Access team/aud/tokens, never `OMHER_ACCESS=off`, loopback only, no host token outside `OMHER_HOST_TOKEN` |

## Test plan

Run from `omher-boot-startup/` (offline, std-only):

```bash
RUSTFLAGS='-D warnings' cargo build --offline
RUSTFLAGS='-D warnings' cargo test --offline
cargo run --offline -- check    --plan fixtures/valid_plan.json
cargo run --offline -- check    --plan fixtures/bad_autologin.json
cargo run --offline -- render   --plan fixtures/valid_plan.json --out-dir evidence/rendered
cargo run --offline -- rollback --plan fixtures/valid_plan.json
cargo run --offline -- replay   --fixture fixtures/replay.json
```

Expected: build and 79 tests pass; `check` exits 0 for the valid plan and 1 for the invalid one;
`render` writes `task.xml`, `remote.env`, `app.env`, `rollback.md` that pass their own tamper checks;
`replay` reports `all_pass: true`, 11/11.

## Observed results (real output, NUC4, 2026-12-31 UTC, rustc/cargo 1.100.1, offline)

Full logs in `omher-boot-startup/evidence/`:

- `RUSTFLAGS='-D warnings' cargo build --offline` → exit 0, no warnings (`evidence/build-output.txt`).
- `RUSTFLAGS='-D warnings' cargo test --offline` → exit 0: **70 unit tests** (json 3, model 2, policy 56,
  render 9) + **9 integration tests** in `tests/contract.rs` = **79 passed, 0 failed**
  (`evidence/test-output.txt`).
- `check --plan fixtures/valid_plan.json` → `{"plan":"fixtures/valid_plan.json","pass":true,"findings":[]}`,
  exit 0 (`evidence/cli-check-valid.txt`).
- `check --plan fixtures/bad_autologin.json` → `pass:false`, findings `AUTO-01`, `AUTO-02`, `AUTO-03`,
  exit 1 (`evidence/cli-check-bad-autologin.txt`).
- `render --plan fixtures/valid_plan.json --out-dir evidence/rendered` → exit 0, four files written
  (`evidence/cli-render.txt`): `task.xml` (BootTrigger, `LogonType S4U`, `RunLevel LeastPrivilege`,
  `IgnoreNew`, `RestartOnFailure PT1M x3`, `ExecutionTimeLimit PT0S`, no `<Password>`, no token, no
  `0.0.0.0`), `remote.env` (7 lines, Access on), `app.env` (one relay line with the host token, no
  phone token/team/aud), `rollback.md` (`RB-01`…`RB-07`).
- `rollback --plan fixtures/valid_plan.json` → exit 0, ordered `RB-01`…`RB-07` notes
  (`evidence/cli-rollback.txt`).
- `replay --fixture fixtures/replay.json` → exit 0, `all_pass:true`, 11/11 cases: valid plan passes
  clean; each of the 10 invalid fixtures emits exactly the expected codes (`AUTO-01/02/03`,
  `NET-01/04/05`, `AUTH-01`, `PRIV-01/02/03`, `NET-03`, `TOK-02/03/04`, `ACCT-01/02`, `PATH-01/02`,
  `ORIGIN-01/AUTH-02/03/04`, `BOOT-01/02`) (`evidence/cli-replay.txt`).

## Scope coverage and honest gaps

Covered: boot-time (no interactive sign-in) task design; least privilege; no auto-login; no public
binding; Cloudflare Access authentication enforced and `OMHER_ACCESS=off` refused; distinct tokens
never on argv/page; owner-only env; rollback notes; tests for every rule and tamper case. No live
reboot, no task/service registration, no firewall/registry/config change; no secrets committed.

Gaps: `omher-boot-startup.exe launch` (the process supervisor the rendered task invokes) is specified in
`DESIGN.md` §4.4 and is part of the separate install/launcher step; this design-only PR does not spawn
`node.exe`/`omher.exe` live. The headless desktop app still creates a Tauri webview
(`remote_web.rs:136-154`); session-0 WebView2 behaviour on NUC 1 is unverified. Cloudflare Access
application, outbound tunnel and DNS are external prerequisites. The crate has not been built inside
the oh-my-hermes workspace (it is a standalone crate; see `REPO_STATUS.md`).

## Review pipeline

Dedicated independent reviewer profile at HIGH reasoning runs exact-revision tests and rejects any
logic in Python (this PR ships none: Rust only, no `.py`, no JS, no `build.rs`) → Retarded Hermes
review → Dot review when available → Boss decides and merges. Authors and reviewers never merge.

## Rust-only rule

> All fleet code is Rust. Python is allowed only as the thinnest hook OMH/Hermes itself requires, with zero logic in Python.

## Publication status

No PR was opened from NUC4: `gh auth status` reports "You are not logged into any GitHub hosts"
(exit 1), no `GH_TOKEN`/`GITHUB_TOKEN` is set, and no `gh`/git credential exists on this worker. The
repository, base branch and absence of duplicate work are verified in `REPO_STATUS.md`. The branch
`fix/backlog38-omher-private-boot-startup` and its git bundle are exported next to this package
(`omher-boot-startup-backlog38.bundle`, workspace `evidence/` and the durable copy). NUC 1's auth bridge
can push the branch and open one PR titled as on line 1, against `SkyLanter/oh-my-hermes` base
`scar-0.1.25`, without force-push. Nothing was merged.
