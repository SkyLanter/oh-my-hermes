# Repository and PR verification (Backlog 38, rid dot-astra-20261231-0944-38)

Host: NUC4 (Slave 4) · 2026-12-31 (UTC) · worker card `t_4e0f0622`

## Owning repository check (grounded, not assumed)

Card hint: notifier/review/retry/trigger items are likely in `SkyLanter/dot-tests-ping`; workflow
skill items are likely in `SkyLanter/omh-fleet-skills` — verify, do not assume.

Checks run on NUC4 on 2026-12-31:

1. Unauthenticated GitHub API `GET https://api.github.com/users/SkyLanter/repos?per_page=100`
   returned 7 public repos: `calcpad-rust`, `Hermes`, `oh-my-hermes`, `omh-worker-watch`,
   `quality-controls-rust`, `sassy-bloom-rust`, `sassy-closet-rust`. **No `dot-tests-ping` and no
   `omh-fleet-skills` repo is public.**
2. `GET https://api.github.com/repos/SkyLanter/oh-my-hermes` → HTTP 200, `default_branch:
   scar-0.1.25`, public. Its tree contains the complete omher product:
   `apps/omher/src-tauri/src/autostart.rs` (Windows Startup-folder `omher.cmd`),
   `apps/omher/src-tauri/src/remote_web.rs` (headless remote web mode), `apps/omher/remote/server.mjs`
   + `relay.mjs` + `install-service.sh` (loopback web server, Access verification, systemd units),
   `apps/omher/README.md` lines 131-145 (Remote Web Mode / Access warning), and
   `docs/omher-linux.md`.
3. `git ls-remote --heads https://github.com/SkyLanter/oh-my-hermes.git` → 2416 heads. Grep for
   `backlog`, `38`, `reboot`, `omher-boot`, `startup` found no branch for Backlog 38: only unrelated
   branches (`feature/omh-route-backlog-to-dag`, `fix/backlog-no-forced-dag`,
   `fix/backlog-schedule-false-refusal`, `claude/startup-auto-update`, `feat/omher-dlogin`,
   `feature/omher-login-cards`, ...). **No matching existing branch/work to reuse.**
4. Open PRs `GET /repos/SkyLanter/oh-my-hermes/pulls?state=open`: six stacked `port/*` UI PRs
   (#6–#11: usage panels, Rose Tide background, graph v2, flow lines; base chain ending at
   `scar-0.1.25`). None is Backlog 38. By the time of the final clone, PR #11 had been merged into
   `scar-0.1.25`), so the base tip at PR-assembly time is
   `0b709265e1070a184042576dd2dec41b00d0e789` ("Merge pull request #16 from
   SkyLanter/omher-phone/threads-refresh"); earlier in the session it was
   `1cd2a1d3a3daa5d401d5293ca63e87251ac152b8` and before that
   `ce7d5a6de54ed7b99f46096a4f9c0583d69a40d0` (pushed 2026-12-31T17:57:02Z). The branch is based on
   the **current** `scar-0.1.25` tip at PR-assembly time.
5. Conclusion: the owning repository for omher boot startup is **`SkyLanter/oh-my-hermes`**
   (public), base branch **`scar-0.1.25`**, verified from the actual tree and branches, not assumed.

## Intended PR

- Repository: `SkyLanter/oh-my-hermes`
- Base branch: `scar-0.1.25` (current tip `0b709265e1070a184042576dd2dec41b00d0e789`)
- Branch (local, created from that base): `fix/backlog38-omher-private-boot-startup`
- Commit: `1b8a2907f3851e9eaec77bdf8cdd8568d90526ee` ("Add omher-boot-startup: authenticated
  private omher boot startup contract and rollback notes"); plus the `REPO_STATUS.md` commit on top
  (branch tip = `git log -1` in the bundle)
- Bundle: `omher-boot-startup-backlog38.bundle` (workspace `evidence/` and durable copy
  `C:/AI/projects/dot-astra-20261231-0944-38/`), created from the branch tip
- PR title (first line of `PR_BODY.md`):
  `#38 Restore omher after NUC 1 reboot: Private authenticated startup PR and rollback notes only`
- Scope: `omher-boot-startup/` (std-only Rust crate, fixtures, tests, evidence, DESIGN/ROLLBACK/README)
  and `docs/omher-windows-boot-startup.md` (design + rollback entry point).
- No PR was opened and nothing was pushed from NUC4: `gh auth status` reports "You are not logged
  into any GitHub hosts" (exit 1); no `GH_TOKEN`/`GITHUB_TOKEN` is set; no `gh` hosts file exists at
  `%APPDATA%\GitHub CLI\hosts.yml` or `~/.config/gh/hosts.yml`; no SSH key is present in `~/.ssh`
  on NUC4. The clone is public read-only and has no push credentials.

## NUC 1 auth bridge (exact missing access)

- Card: `t_4e0f0622` — `[rid:dot-astra-20261231-0944-38] Backlog 38`
- Repo: `SkyLanter/oh-my-hermes` (verified public)
- Base branch: `scar-0.1.25` (re-check its tip at push time; the branch was created from
  `0b709265e1070a184042576dd2dec41b00d0e789`)
- Branch to push: `fix/backlog38-omher-private-boot-startup` from the bundle
- Missing access on NUC4: GitHub authentication for the SkyLanter account (gh CLI token or git
  HTTPS credentials with write access to `SkyLanter/oh-my-hermes`).
- Action for the NUC 1 auth bridge:
  1. `git clone https://github.com/SkyLanter/oh-my-hermes.git oh-my-hermes-pr` (or reuse an existing
     `oh-my-hermes` clone) and `git -C oh-my-hermes-pr fetch C:\AI\projects\dot-astra-20261231-0944-38\omher-boot-startup-backlog38.bundle fix/backlog38-omher-private-boot-startup:fix/backlog38-omher-private-boot-startup`
     (the bundle requires base `0b70926`, which the clone has as `scar-0.1.25` or an ancestor),
  2. `git -C oh-my-hermes-pr switch fix/backlog38-omher-private-boot-startup`, verify `git log -3` shows base
     `0b70926` (rebase onto the current `scar-0.1.25` tip if it moved; do not force-push),
  3. verify no existing branch/PR covers Backlog 38 in that repo,
  4. `git push origin fix/backlog38-omher-private-boot-startup` (no force-push),
  5. `gh pr create --repo SkyLanter/oh-my-hermes --base scar-0.1.25 --head fix/backlog38-omher-private-boot-startup --title "#38 Restore omher after NUC 1 reboot: Private authenticated startup PR and rollback notes only" --body-file omher-boot-startup/PR_BODY.md`
  6. never merge; Boss merges only.

No force-push, no merge, no live deploy, no schedule/provider/firewall/registry/config change was
made. No secrets were committed; fixture tokens are clearly non-secret test values.
