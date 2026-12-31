//! Integration tests for the omher-boot-startup contract (Backlog 38).

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use omher_boot_startup::json::Value;
use omher_boot_startup::model::{AccessMode, LogonType, RunLevel, StartupPlan, TriggerKind};
use omher_boot_startup::policy;
use omher_boot_startup::render;

fn fixtures_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}

fn valid_plan() -> StartupPlan {
    let text = fs::read_to_string(fixtures_dir().join("valid_plan.json")).expect("valid fixture");
    StartupPlan::from_json_str(&text).expect("valid plan parses")
}

fn codes(findings: &[policy::Finding]) -> Vec<&'static str> {
    findings.iter().map(|f| f.code).collect()
}

fn has(findings: &[policy::Finding], code: &str) -> bool {
    findings.iter().any(|f| f.code == code)
}

fn bin() -> Command {
    Command::new(env!("CARGO_BIN_EXE_omher-boot-startup"))
}

#[test]
fn valid_plan_passes_policy_and_renders_required_artifacts() {
    let plan = valid_plan();
    assert!(policy::check(&plan).is_empty(), "findings: {:?}", codes(&policy::check(&plan)));

    let xml = render::render_task_xml(&plan).expect("valid plan renders task xml");
    for needle in [
        "<Task version=\"1.3\"",
        "<BootTrigger>",
        "<Enabled>true</Enabled>",
        "<Delay>PT30S</Delay>",
        "<UserId>NUC1\\skyla</UserId>",
        "<LogonType>S4U</LogonType>",
        "<RunLevel>LeastPrivilege</RunLevel>",
        "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
        "<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>",
        "<RestartOnFailure>",
        "<Interval>PT1M</Interval>",
        "<Count>3</Count>",
        "<Command>C:\\omher\\omher-boot-startup.exe</Command>",
        "<WorkingDirectory>C:\\omher</WorkingDirectory>",
        "launch --plan &quot;C:\\ProgramData\\omher\\boot-plan.json&quot;",
    ] {
        assert!(xml.contains(needle), "task xml missing {needle}");
    }
    for forbidden in [
        "<LogonTrigger>",
        "<Password>",
        "<LogonType>Password</LogonType>",
        "<LogonType>InteractiveToken</LogonType>",
        "<RunLevel>HighestAvailable</RunLevel>",
        "HighestAvailable",
        "InteractiveToken",
        &plan.phone_token,
        &plan.host_token,
        "OMHER_ACCESS=off",
        "0.0.0.0",
        "tailscale-funnel",
    ] {
        assert!(!xml.contains(forbidden), "task xml must not contain {forbidden:?}");
    }
    assert!(policy::check_task_xml(&xml, &plan).is_empty(), "rendered xml fails its own check");

    let env = render::render_env_file(&plan).expect("valid plan renders env");
    let lines: Vec<&str> = env.lines().collect();
    assert_eq!(lines.len(), 7, "env has 7 lines: {lines:?}");
    assert_eq!(lines[0], "OMHER_WEB_ORIGIN=https://omher.nuc1-omher.example");
    assert_eq!(lines[1], "OMHER_WEB_PORT=8797");
    assert_eq!(lines[2], "OMHER_DIST=C:\\omher\\dist");
    assert_eq!(lines[3], "OMHER_ACCESS_TEAM=nuc1-team.cloudflareaccess.com");
    assert_eq!(lines[4], "OMHER_ACCESS_AUD=aud-omher-nuc1-0001");
    assert_eq!(lines[5], format!("OMHER_PHONE_TOKEN={}", plan.phone_token));
    assert_eq!(lines[6], format!("OMHER_HOST_TOKEN={}", plan.host_token));
    assert!(env.ends_with('\n'));
    assert!(!env.contains("OMHER_ACCESS=off"));
    assert!(policy::check_env_file(&env, &plan).is_empty(), "rendered env fails its own check");

    let app_env = render::render_page_safe_app_env(&plan).expect("app env renders");
    assert_eq!(
        app_env,
        format!("OMHER_REMOTE_RELAY=ws://127.0.0.1:8797/relay?token={}\n", plan.host_token)
    );
    assert!(!app_env.contains(&plan.phone_token));
    assert!(!app_env.contains("cloudflareaccess"));
    assert!(!app_env.contains("aud-omher"));
    assert_eq!(app_env.lines().count(), 1);

    let steps = render::rollback_steps(&plan);
    let ids: Vec<&str> = steps.iter().map(|s| s.id).collect();
    assert_eq!(ids, ["RB-01", "RB-02", "RB-03", "RB-04", "RB-05", "RB-06", "RB-07"]);
    assert!(steps[0].command.contains("schtasks.exe /Change /TN \"OMH-OmherBoot\" /DISABLE"));
    assert!(steps[2].command.contains("schtasks.exe /Delete /TN \"OMH-OmherBoot\" /F"));
    assert!(steps[3].command.contains("C:\\ProgramData\\omher\\remote.env"));
    assert!(steps[4].command.contains("C:\\ProgramData\\omher\\boot-plan.json"));
    assert!(steps[5].command.contains("C:\\ProgramData\\omher\\backup"));
    let rollback = render::render_rollback(&plan);
    assert!(rollback.contains("# Rollback notes — omher-boot-startup"));
    for id in ids {
        assert!(rollback.contains(id), "rollback text missing {id}");
    }
    assert!(rollback.contains("backup"));
    assert!(!rollback.contains(&plan.host_token));
    assert!(!rollback.contains(&plan.phone_token));
}

#[test]
fn non_compliant_plans_are_refused_with_their_policy_codes() {
    let mut plan = valid_plan();
    plan.logon_type = LogonType::Password;
    plan.store_password = true;
    let errs = render::render_task_xml(&plan).expect_err("password logon refused");
    assert!(has(&errs, "PRIV-01") && has(&errs, "PRIV-03"));

    let mut plan = valid_plan();
    plan.run_level = RunLevel::HighestAvailable;
    let errs = render::render_env_file(&plan).expect_err("highest available refused");
    assert!(has(&errs, "PRIV-02"));

    let mut plan = valid_plan();
    plan.auto_login_enabled = true;
    plan.auto_admin_logon = 1;
    plan.default_password_present = true;
    let errs = render::render_page_safe_app_env(&plan).expect_err("auto login refused");
    assert!(has(&errs, "AUTO-01") && has(&errs, "AUTO-02") && has(&errs, "AUTO-03"));

    let mut plan = valid_plan();
    plan.access_mode = AccessMode::Off;
    let errs = render::render_task_xml(&plan).expect_err("access off refused");
    assert!(has(&errs, "AUTH-01"));

    let mut plan = valid_plan();
    plan.trigger_kind = TriggerKind::Logon;
    let errs = render::render_task_xml(&plan).expect_err("logon trigger refused");
    assert!(has(&errs, "BOOT-01"));
}

#[test]
fn every_invalid_fixture_emits_the_codes_replay_expects() {
    let root = Value::parse(&fs::read_to_string(fixtures_dir().join("replay.json")).unwrap()).unwrap();
    let cases = root.get("cases").and_then(|v| v.as_arr()).expect("cases");
    assert!(cases.len() >= 11, "expected valid + at least 10 invalid cases, got {}", cases.len());
    let mut invalid_seen = 0;
    for c in cases {
        let name = c.get("name").unwrap().as_str().unwrap();
        let plan_file = c.get("plan_file").unwrap().as_str().unwrap();
        let expect_pass = c.get("expect_pass").unwrap().as_bool().unwrap();
        let expected: Vec<String> = c
            .get("expect_codes")
            .and_then(|v| v.as_arr())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        let text = fs::read_to_string(fixtures_dir().join(plan_file)).unwrap();
        let plan = StartupPlan::from_json_str(&text).unwrap();
        let findings = policy::check(&plan);
        let got = codes(&findings);
        assert_eq!(findings.is_empty(), expect_pass, "case {name}: pass mismatch, codes {got:?}");
        if !expect_pass {
            invalid_seen += 1;
            assert!(!findings.is_empty(), "case {name} must fail policy");
            for code in &expected {
                assert!(got.contains(&code.as_str()), "case {name}: missing {code}, got {got:?}");
            }
        } else {
            assert!(expected.is_empty(), "valid case should not expect codes");
        }
    }
    assert_eq!(invalid_seen, 10, "10 invalid fixtures");
}

#[test]
fn tampered_task_xml_is_detected() {
    let plan = valid_plan();
    let xml = render::render_task_xml(&plan).unwrap();

    let tampered = xml.replace("<LogonType>S4U</LogonType>", "<LogonType>Password</LogonType>");
    assert!(has(&policy::check_task_xml(&tampered, &plan), "XML-02"));

    let tampered = xml.replace("<RunLevel>LeastPrivilege</RunLevel>", "<RunLevel>HighestAvailable</RunLevel>");
    let f = policy::check_task_xml(&tampered, &plan);
    assert!(has(&f, "XML-03"));

    let tampered = xml.replace("<BootTrigger>", "<LogonTrigger>").replace("</BootTrigger>", "</LogonTrigger>");
    let f = policy::check_task_xml(&tampered, &plan);
    assert!(has(&f, "XML-01"), "got {:?}", codes(&f));

    let tampered = xml.replace(
        "</Settings>",
        "<Password>hunter2</Password></Settings>",
    );
    assert!(has(&policy::check_task_xml(&tampered, &plan), "XML-04"));

    let tampered = xml.replace("launch --plan", "listen 0.0.0.0 launch --plan");
    assert!(has(&policy::check_task_xml(&tampered, &plan), "XML-05"));

    let tampered = xml.replace("IgnoreNew", "Parallel");
    assert!(has(&policy::check_task_xml(&tampered, &plan), "XML-06"));

    // The untampered XML passes.
    assert!(policy::check_task_xml(&xml, &plan).is_empty());
}

#[test]
fn tampered_env_file_is_detected() {
    let plan = valid_plan();
    let env = render::render_env_file(&plan).unwrap();

    let off = format!("{env}OMHER_ACCESS=off\n");
    assert!(has(&policy::check_env_file(&off, &plan), "ENV-01"));

    let no_team: String = env.lines().filter(|l| !l.starts_with("OMHER_ACCESS_TEAM=")).collect::<Vec<_>>().join("\n") + "\n";
    assert!(has(&policy::check_env_file(&no_team, &plan), "ENV-02"));

    let no_aud: String = env.lines().filter(|l| !l.starts_with("OMHER_ACCESS_AUD=")).collect::<Vec<_>>().join("\n") + "\n";
    assert!(has(&policy::check_env_file(&no_aud, &plan), "ENV-02"));

    let same_tokens = env.replace(&plan.host_token, &plan.phone_token);
    assert!(has(&policy::check_env_file(&same_tokens, &plan), "ENV-03"));

    let public_bind = format!("{env}OMHER_LISTEN=0.0.0.0:8797\n");
    assert!(has(&policy::check_env_file(&public_bind, &plan), "ENV-04"));

    let leaked_host = format!("{env}APP_HOST_COPY={}\n", plan.host_token);
    assert!(has(&policy::check_env_file(&leaked_host, &plan), "ENV-05"));

    assert!(policy::check_env_file(&env, &plan).is_empty());
}

#[test]
fn policy_codes_cover_every_rule_family_in_order() {
    let all = policy::all_codes();
    let mut sorted = all.to_vec();
    sorted.sort_unstable();
    sorted.dedup();
    assert_eq!(sorted.len(), all.len(), "all_codes has duplicates");
    let mut a = all.to_vec();
    a.sort_unstable();
    assert_eq!(a, all, "all_codes must be sorted");
    for code in [
        "SCHEMA-01", "TASK-01", "BOOT-01", "BOOT-02", "PRIV-01", "PRIV-02", "PRIV-03", "ACCT-01", "ACCT-02",
        "AUTO-01", "AUTO-02", "AUTO-03", "NET-01", "NET-02", "NET-03", "NET-04", "NET-05", "ORIGIN-01",
        "AUTH-01", "AUTH-02", "AUTH-03", "AUTH-04", "TOK-01", "TOK-02", "TOK-03", "TOK-04", "TOK-05",
        "ENC-01", "PATH-01", "PATH-02", "XML-01", "XML-02", "XML-03", "XML-04", "XML-05", "XML-06",
        "ENV-01", "ENV-02", "ENV-03", "ENV-04", "ENV-05",
    ] {
        assert!(all.contains(&code), "all_codes missing {code}");
    }
    let plan = valid_plan();
    let findings = policy::check(&plan);
    assert!(findings.is_empty());
}

#[test]
fn cli_check_and_rollback_work_on_fixtures() {
    let out = bin()
        .args(["check", "--plan"])
        .arg(fixtures_dir().join("valid_plan.json"))
        .output()
        .expect("run check");
    assert!(out.status.success(), "check valid exit: {out:?}");
    let v = Value::parse(std::str::from_utf8(&out.stdout).unwrap()).unwrap();
    assert_eq!(v.get("pass").unwrap().as_bool(), Some(true));

    let out = bin()
        .args(["check", "--plan"])
        .arg(fixtures_dir().join("bad_autologin.json"))
        .output()
        .expect("run check bad");
    assert_eq!(out.status.code(), Some(1));
    let v = Value::parse(std::str::from_utf8(&out.stdout).unwrap()).unwrap();
    assert_eq!(v.get("pass").unwrap().as_bool(), Some(false));
    let codes_json = v.get("findings").unwrap().as_arr().unwrap();
    let got: Vec<&str> = codes_json.iter().map(|f| f.get("code").unwrap().as_str().unwrap()).collect();
    for c in ["AUTO-01", "AUTO-02", "AUTO-03"] {
        assert!(got.contains(&c), "check bad_autologin missing {c}: {got:?}");
    }

    let out = bin()
        .args(["rollback", "--plan"])
        .arg(fixtures_dir().join("valid_plan.json"))
        .output()
        .expect("run rollback");
    assert!(out.status.success());
    let text = String::from_utf8(out.stdout).unwrap();
    assert!(text.contains("RB-01") && text.contains("RB-07"));
    assert!(!text.contains("phone-0123"));
    assert!(!text.contains("host-abcdef"));
}

#[test]
fn cli_render_writes_four_artifacts_that_pass_their_checks() {
    let plan = valid_plan();
    let dir = std::env::temp_dir().join(format!(
        "omher-boot-startup-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    let out = bin()
        .args(["render", "--plan"])
        .arg(fixtures_dir().join("valid_plan.json"))
        .arg("--out-dir")
        .arg(&dir)
        .output()
        .expect("run render");
    assert!(out.status.success(), "render exit: {out:?}\n{}", String::from_utf8_lossy(&out.stdout));
    for name in ["task.xml", "remote.env", "app.env", "rollback.md"] {
        assert!(dir.join(name).is_file(), "missing artifact {name}");
    }
    let xml = fs::read_to_string(dir.join("task.xml")).unwrap();
    assert!(policy::check_task_xml(&xml, &plan).is_empty());
    let env = fs::read_to_string(dir.join("remote.env")).unwrap();
    assert!(policy::check_env_file(&env, &plan).is_empty());
    let app_env = fs::read_to_string(dir.join("app.env")).unwrap();
    assert_eq!(app_env.lines().count(), 1);
    assert!(!app_env.contains(&plan.phone_token));
    let rollback = fs::read_to_string(dir.join("rollback.md")).unwrap();
    assert!(rollback.contains("RB-04") && rollback.contains("RB-07"));

    // Refuses to render an invalid plan and writes nothing into a fresh dir.
    let bad_dir = dir.join("bad");
    let out = bin()
        .args(["render", "--plan"])
        .arg(fixtures_dir().join("bad_access_off.json"))
        .arg("--out-dir")
        .arg(&bad_dir)
        .output()
        .expect("run render bad");
    assert_eq!(out.status.code(), Some(1));
    assert!(!bad_dir.join("task.xml").exists(), "invalid plan must not render artifacts");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn cli_replay_runs_every_fixture_case() {
    let out = bin()
        .args(["replay", "--fixture"])
        .arg(fixtures_dir().join("replay.json"))
        .output()
        .expect("run replay");
    assert!(out.status.success(), "replay exit: {out:?}\n{}", String::from_utf8_lossy(&out.stdout));
    let text = String::from_utf8(out.stdout).unwrap();
    let v = Value::parse(&text).unwrap();
    assert_eq!(v.get("all_pass").unwrap().as_bool(), Some(true));
    let total = v.get("cases_total").unwrap().as_u64().unwrap();
    let passed = v.get("cases_passed").unwrap().as_u64().unwrap();
    assert_eq!(total, 11);
    assert_eq!(passed, total);
    for case in v.get("cases").unwrap().as_arr().unwrap() {
        assert_eq!(case.get("pass").unwrap().as_bool(), Some(true), "case failed: {}", case.to_json());
    }
    assert!(!text.contains(&valid_plan().host_token), "replay summary must not echo tokens");
}
