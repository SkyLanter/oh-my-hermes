//! CLI for omher-boot-startup: check, render, rollback, replay, help.

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use omher_boot_startup::json::Value;
use omher_boot_startup::model::StartupPlan;
use omher_boot_startup::policy::{self, Finding};
use omher_boot_startup::render;

fn usage() -> String {
    [
        "omher-boot-startup — authenticated private omher boot startup plan (Backlog 38)",
        "",
        "USAGE:",
        "  omher-boot-startup check    --plan FILE",
        "  omher-boot-startup render   --plan FILE --out-dir DIR",
        "  omher-boot-startup rollback --plan FILE",
        "  omher-boot-startup replay   --fixture FILE",
        "  omher-boot-startup help",
        "",
        "check     validate a StartupPlan JSON against the boot-startup policy",
        "render    validate and write task.xml, remote.env, app.env, rollback.md",
        "rollback  print the ordered rollback notes for a plan",
        "replay    run the fixture scenarios and print a JSON summary",
        "",
        "Exit codes: 0 ok / pass, 1 policy or scenario failure, 2 usage error.",
    ]
    .join("\n")
}

fn findings_json(findings: &[Finding]) -> Value {
    Value::Arr(
        findings
            .iter()
            .map(|f| {
                Value::Obj(vec![
                    ("code".into(), Value::Str(f.code.into())),
                    ("detail".into(), Value::Str(f.detail.clone())),
                ])
            })
            .collect(),
    )
}

fn arg_value(args: &[String], flag: &str) -> Option<String> {
    let mut i = 0;
    while i < args.len() {
        if args[i] == flag {
            return args.get(i + 1).cloned();
        }
        i += 1;
    }
    None
}

fn read_plan(path: &str) -> Result<StartupPlan, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    StartupPlan::from_json_str(&text).map_err(|e| format!("{path}: {e}"))
}

fn cmd_check(args: &[String]) -> ExitCode {
    let Some(plan_path) = arg_value(args, "--plan") else {
        eprintln!("check: --plan FILE is required");
        return ExitCode::from(2);
    };
    let plan = match read_plan(&plan_path) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    let findings = policy::check(&plan);
    let pass = findings.is_empty();
    let out = Value::Obj(vec![
        ("plan".into(), Value::Str(plan_path)),
        ("pass".into(), Value::Bool(pass)),
        ("findings".into(), findings_json(&findings)),
    ]);
    println!("{}", out.to_json());
    if pass {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn cmd_render(args: &[String]) -> ExitCode {
    let Some(plan_path) = arg_value(args, "--plan") else {
        eprintln!("render: --plan FILE is required");
        return ExitCode::from(2);
    };
    let Some(out_dir) = arg_value(args, "--out-dir") else {
        eprintln!("render: --out-dir DIR is required");
        return ExitCode::from(2);
    };
    let plan = match read_plan(&plan_path) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    let findings = policy::check(&plan);
    if !findings.is_empty() {
        let out = Value::Obj(vec![
            ("pass".into(), Value::Bool(false)),
            ("findings".into(), findings_json(&findings)),
        ]);
        println!("{}", out.to_json());
        return ExitCode::from(1);
    }
    let task_xml = match render::render_task_xml(&plan) {
        Ok(s) => s,
        Err(f) => {
            println!(
                "{}",
                Value::Obj(vec![("pass".into(), Value::Bool(false)), ("findings".into(), findings_json(&f))]).to_json()
            );
            return ExitCode::from(1);
        }
    };
    let env_file = match render::render_env_file(&plan) {
        Ok(s) => s,
        Err(f) => {
            println!(
                "{}",
                Value::Obj(vec![("pass".into(), Value::Bool(false)), ("findings".into(), findings_json(&f))]).to_json()
            );
            return ExitCode::from(1);
        }
    };
    let app_env = match render::render_page_safe_app_env(&plan) {
        Ok(s) => s,
        Err(f) => {
            println!(
                "{}",
                Value::Obj(vec![("pass".into(), Value::Bool(false)), ("findings".into(), findings_json(&f))]).to_json()
            );
            return ExitCode::from(1);
        }
    };
    let rollback = render::render_rollback(&plan);

    // Self-check the rendered artifacts against the tamper rules before writing.
    let mut artifact_findings = policy::check_task_xml(&task_xml, &plan);
    artifact_findings.extend(policy::check_env_file(&env_file, &plan));
    if !artifact_findings.is_empty() {
        println!(
            "{}",
            Value::Obj(vec![
                ("pass".into(), Value::Bool(false)),
                ("findings".into(), findings_json(&artifact_findings)),
            ])
            .to_json()
        );
        return ExitCode::from(1);
    }

    let dir = PathBuf::from(&out_dir);
    if let Err(e) = fs::create_dir_all(&dir) {
        eprintln!("render: cannot create {out_dir}: {e}");
        return ExitCode::from(2);
    }
    let files: [(&str, &str); 4] = [
        ("task.xml", task_xml.as_str()),
        ("remote.env", env_file.as_str()),
        ("app.env", app_env.as_str()),
        ("rollback.md", rollback.as_str()),
    ];
    for (name, body) in files {
        let path = dir.join(name);
        if let Err(e) = fs::write(&path, body) {
            eprintln!("render: cannot write {}: {e}", path.display());
            return ExitCode::from(2);
        }
    }
    let out = Value::Obj(vec![
        ("pass".into(), Value::Bool(true)),
        ("out_dir".into(), Value::Str(out_dir)),
        (
            "files".into(),
            Value::Arr(
                ["task.xml", "remote.env", "app.env", "rollback.md"]
                    .iter()
                    .map(|s| Value::Str((*s).into()))
                    .collect(),
            ),
        ),
        ("findings".into(), Value::Arr(vec![])),
    ]);
    println!("{}", out.to_json());
    ExitCode::SUCCESS
}

fn cmd_rollback(args: &[String]) -> ExitCode {
    let Some(plan_path) = arg_value(args, "--plan") else {
        eprintln!("rollback: --plan FILE is required");
        return ExitCode::from(2);
    };
    let plan = match read_plan(&plan_path) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    print!("{}", render::render_rollback(&plan));
    ExitCode::SUCCESS
}

struct CaseResult {
    name: String,
    pass: bool,
    codes: Vec<String>,
    missing: Vec<String>,
    detail: String,
}

fn cmd_replay(args: &[String]) -> ExitCode {
    let Some(fixture_path) = arg_value(args, "--fixture") else {
        eprintln!("replay: --fixture FILE is required");
        return ExitCode::from(2);
    };
    let fixture_path = PathBuf::from(&fixture_path);
    let base = fixture_path.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    let text = match fs::read_to_string(&fixture_path) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("replay: cannot read {}: {e}", fixture_path.display());
            return ExitCode::from(2);
        }
    };
    let root = match Value::parse(&text) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("replay: bad fixture JSON: {e}");
            return ExitCode::from(2);
        }
    };
    let Some(cases) = root.get("cases").and_then(|v| v.as_arr()) else {
        eprintln!("replay: fixture has no cases array");
        return ExitCode::from(2);
    };
    let mut results: Vec<CaseResult> = Vec::new();
    for (idx, c) in cases.iter().enumerate() {
        let name = c
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| format!("case-{idx}"));
        let plan_file = match c.get("plan_file").and_then(|v| v.as_str()) {
            Some(p) => p.to_string(),
            None => {
                results.push(CaseResult {
                    name,
                    pass: false,
                    codes: vec![],
                    missing: vec![],
                    detail: "missing plan_file".into(),
                });
                continue;
            }
        };
        let expect_pass = c.get("expect_pass").and_then(|v| v.as_bool()).unwrap_or(false);
        let expected: Vec<String> = c
            .get("expect_codes")
            .and_then(|v| v.as_arr())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        let plan_path = base.join(&plan_file);
        let plan = match fs::read_to_string(&plan_path)
            .map_err(|e| format!("cannot read {}: {e}", plan_path.display()))
            .and_then(|t| StartupPlan::from_json_str(&t))
        {
            Ok(p) => p,
            Err(e) => {
                results.push(CaseResult {
                    name,
                    pass: false,
                    codes: vec![],
                    missing: vec![],
                    detail: e,
                });
                continue;
            }
        };
        let findings = policy::check(&plan);
        let codes: Vec<String> = findings.iter().map(|f| f.code.to_string()).collect();
        let actual_pass = findings.is_empty();
        let missing: Vec<String> = expected.iter().filter(|e| !codes.contains(e)).cloned().collect();
        let pass = actual_pass == expect_pass && missing.is_empty();
        let detail = if pass {
            String::new()
        } else {
            format!(
                "expected_pass={expect_pass} actual_pass={actual_pass} expected_codes={expected:?} actual_codes={codes:?}"
            )
        };
        results.push(CaseResult { name, pass, codes, missing, detail });
    }
    let total = results.len();
    let passed = results.iter().filter(|r| r.pass).count();
    let all_pass = total > 0 && passed == total;
    let out = Value::Obj(vec![
        ("all_pass".into(), Value::Bool(all_pass)),
        ("cases_total".into(), Value::Num(total as f64)),
        ("cases_passed".into(), Value::Num(passed as f64)),
        (
            "cases".into(),
            Value::Arr(
                results
                    .iter()
                    .map(|r| {
                        Value::Obj(vec![
                            ("name".into(), Value::Str(r.name.clone())),
                            ("pass".into(), Value::Bool(r.pass)),
                            ("codes".into(), Value::Arr(r.codes.iter().cloned().map(Value::Str).collect())),
                            (
                                "missing_codes".into(),
                                Value::Arr(r.missing.iter().cloned().map(Value::Str).collect()),
                            ),
                            ("detail".into(), Value::Str(r.detail.clone())),
                        ])
                    })
                    .collect(),
            ),
        ),
    ]);
    println!("{}", out.to_json());
    if all_pass {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    let rest = &args[1..];
    match rest.first().map(String::as_str) {
        Some("check") => cmd_check(&rest[1..]),
        Some("render") => cmd_render(&rest[1..]),
        Some("rollback") => cmd_rollback(&rest[1..]),
        Some("replay") => cmd_replay(&rest[1..]),
        Some("help") | Some("--help") | Some("-h") | None => {
            println!("{}", usage());
            ExitCode::SUCCESS
        }
        Some(other) => {
            eprintln!("unknown command: {other}");
            eprintln!("{}", usage());
            ExitCode::from(2)
        }
    }
}
