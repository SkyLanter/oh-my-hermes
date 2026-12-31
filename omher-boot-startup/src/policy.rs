//! Policy checks for a StartupPlan and cross-checks of rendered artifacts.
//!
//! Pure std-only Rust: no external crates. `check(plan)` returns exactly one
//! `Finding` per failing rule, in the rule-table order of `CONTRACT.md`.

use crate::model::{
    AccessMode, ExposureKind, LogonType, RunLevel, StartupPlan, TriggerKind, SCHEMA,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Finding {
    pub code: &'static str,
    pub detail: String,
}

impl Finding {
    pub fn new(code: &'static str, detail: impl Into<String>) -> Self {
        Finding { code, detail: detail.into() }
    }
}

const CODES: &[&str] = &[
    "ACCT-01",
    "ACCT-02",
    "AUTH-01",
    "AUTH-02",
    "AUTH-03",
    "AUTH-04",
    "AUTO-01",
    "AUTO-02",
    "AUTO-03",
    "BOOT-01",
    "BOOT-02",
    "ENC-01",
    "ENV-01",
    "ENV-02",
    "ENV-03",
    "ENV-04",
    "ENV-05",
    "NET-01",
    "NET-02",
    "NET-03",
    "NET-04",
    "NET-05",
    "ORIGIN-01",
    "PATH-01",
    "PATH-02",
    "PRIV-01",
    "PRIV-02",
    "PRIV-03",
    "SCHEMA-01",
    "TASK-01",
    "TOK-01",
    "TOK-02",
    "TOK-03",
    "TOK-04",
    "TOK-05",
    "XML-01",
    "XML-02",
    "XML-03",
    "XML-04",
    "XML-05",
    "XML-06",
];

/// Sorted list of every code this module can emit (including XML- and ENV- codes).
pub fn all_codes() -> &'static [&'static str] {
    CODES
}

// ---------------------------------------------------------------------------
// Small validators
// ---------------------------------------------------------------------------

fn valid_task_name(s: &str) -> bool {
    let n = s.len();
    (1..=64).contains(&n)
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn forbidden_account(account: &str) -> bool {
    let a = account.trim();
    a.is_empty()
        || a.eq_ignore_ascii_case("system")
        || a.eq_ignore_ascii_case("nt authority\\system")
        || a.eq_ignore_ascii_case("localsystem")
        || a.eq_ignore_ascii_case("nt authority\\localsystem")
}

fn token_problem(token: &str) -> Option<String> {
    let n = token.chars().count();
    if !(32..=256).contains(&n) {
        return Some(format!("length {} (allowed 32..=256)", n));
    }
    if let Some(c) = token
        .chars()
        .find(|c| !(c.is_ascii_alphanumeric() || *c == '_' || *c == '-'))
    {
        return Some(format!("invalid character {:?} (allowed [A-Za-z0-9_-])", c));
    }
    None
}

fn valid_access_team(team: &str) -> bool {
    if !team.ends_with(".cloudflareaccess.com") {
        return false;
    }
    let parts: Vec<&str> = team.split('.').collect();
    parts.len() >= 2
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
}

fn valid_aud(aud: &str) -> bool {
    let n = aud.chars().count();
    (1..=256).contains(&n) && !aud.chars().any(|c| c.is_whitespace() || c.is_control())
}

fn is_abs_win_path(p: &str) -> bool {
    let b = p.as_bytes();
    if p.chars().any(|c| c.is_control()) {
        return false;
    }
    if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1] != b':' || b[2] != b'\\' {
        return false;
    }
    if p.split(|c| c == '\\' || c == '/').any(|comp| comp == "..") {
        return false;
    }
    true
}

fn same_path(a: &str, b: &str) -> bool {
    let norm = |s: &str| {
        s.trim_end_matches(|c| c == '\\' || c == '/')
            .to_ascii_lowercase()
    };
    norm(a) == norm(b)
}

/// Returns `Err(reason)` naming the offending value when `web_origin` is not
/// `https://<valid host>[:<port>]` with no path/query/fragment/userinfo, port 0,
/// or loopback host.
fn check_origin(origin: &str) -> Result<(), String> {
    let rest = match origin.strip_prefix("https://") {
        Some(r) => r,
        None => {
            return Err(format!(
                "web_origin {:?} must start with https://",
                origin
            ))
        }
    };
    if rest.is_empty() {
        return Err(format!("web_origin {:?} has an empty host", origin));
    }
    if rest.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(format!(
            "web_origin {:?} contains whitespace or control characters",
            origin
        ));
    }
    if rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('\\') {
        return Err(format!(
            "web_origin {:?} must not contain a path, query or fragment",
            origin
        ));
    }
    if rest.contains('@') {
        return Err(format!("web_origin {:?} must not contain userinfo", origin));
    }
    let host = match rest.rsplit_once(':') {
        Some((h, port)) => {
            if h.is_empty()
                || port.is_empty()
                || port.len() > 5
                || !port.bytes().all(|b| b.is_ascii_digit())
            {
                return Err(format!(
                    "web_origin {:?} has an invalid port {:?}",
                    origin, port
                ));
            }
            let n: u32 = match port.parse() {
                Ok(n) => n,
                Err(_) => {
                    return Err(format!(
                        "web_origin {:?} has an invalid port {:?}",
                        origin, port
                    ))
                }
            };
            if n == 0 || n > 65535 {
                return Err(format!(
                    "web_origin {:?} has an invalid port {:?}",
                    origin, port
                ));
            }
            h
        }
        None => rest,
    };
    if host.is_empty() || host.len() > 253 {
        return Err(format!("web_origin {:?} has an invalid host {:?}", origin, host));
    }
    for label in host.split('.') {
        if label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err(format!("web_origin {:?} has an invalid host {:?}", origin, host));
        }
    }
    let lower = host.to_ascii_lowercase();
    if lower == "localhost"
        || lower.ends_with(".localhost")
        || lower == "ip6-localhost"
        || lower == "0.0.0.0"
        || lower == "0"
        || lower.starts_with("127.")
        || lower == "::1"
    {
        return Err(format!(
            "web_origin {:?} must not use loopback host {:?} for an Access origin",
            origin, host
        ));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// check
// ---------------------------------------------------------------------------

/// Check a plan against every rule in the CONTRACT table. One Finding per
/// failing rule, emitted in rule-table order. Empty = PASS.
pub fn check(plan: &StartupPlan) -> Vec<Finding> {
    let mut out: Vec<Finding> = Vec::new();

    // SCHEMA-01
    if plan.schema != SCHEMA {
        out.push(Finding::new(
            "SCHEMA-01",
            format!("schema {:?} (expected {:?})", plan.schema, SCHEMA),
        ));
    }

    // TASK-01
    if !valid_task_name(&plan.task_name) {
        out.push(Finding::new(
            "TASK-01",
            format!(
                "task_name {:?} (must be 1..=64 chars of ASCII letters/digits/'-'/'_')",
                plan.task_name
            ),
        ));
    }

    // BOOT-01
    if plan.trigger_kind != TriggerKind::Boot || !plan.trigger_enabled {
        out.push(Finding::new(
            "BOOT-01",
            format!(
                "trigger_kind={} trigger_enabled={} (required boot + enabled)",
                plan.trigger_kind.as_str(),
                plan.trigger_enabled
            ),
        ));
    }

    // BOOT-02
    if plan.trigger_delay_secs > 300 {
        out.push(Finding::new(
            "BOOT-02",
            format!(
                "trigger_delay_secs={} (allowed 0..=300)",
                plan.trigger_delay_secs
            ),
        ));
    }

    // PRIV-01
    if plan.logon_type != LogonType::S4u {
        out.push(Finding::new(
            "PRIV-01",
            format!("logon_type={} (required S4U)", plan.logon_type.as_str()),
        ));
    }

    // PRIV-02
    if plan.run_level != RunLevel::LeastPrivilege {
        out.push(Finding::new(
            "PRIV-02",
            format!(
                "run_level={} (required LeastPrivilege)",
                plan.run_level.as_str()
            ),
        ));
    }

    // PRIV-03
    if plan.store_password {
        out.push(Finding::new(
            "PRIV-03",
            "store_password=true (must be false)".to_string(),
        ));
    }

    // ACCT-01
    if forbidden_account(&plan.account) {
        out.push(Finding::new(
            "ACCT-01",
            format!(
                "account {:?} is empty or a SYSTEM/LocalSystem account",
                plan.account
            ),
        ));
    }

    // ACCT-02
    if plan.account_is_admin || plan.account_is_system {
        out.push(Finding::new(
            "ACCT-02",
            format!(
                "account_is_admin={} account_is_system={} (both must be false)",
                plan.account_is_admin, plan.account_is_system
            ),
        ));
    }

    // AUTO-01
    if plan.auto_login_enabled {
        out.push(Finding::new(
            "AUTO-01",
            "auto_login_enabled=true (must be false)".to_string(),
        ));
    }

    // AUTO-02
    if plan.auto_admin_logon != 0 {
        out.push(Finding::new(
            "AUTO-02",
            format!("auto_admin_logon={} (must be 0)", plan.auto_admin_logon),
        ));
    }

    // AUTO-03
    if plan.default_password_present {
        out.push(Finding::new(
            "AUTO-03",
            "default_password_present=true (must be false)".to_string(),
        ));
    }

    // NET-01
    if plan.bind_host != "127.0.0.1" && plan.bind_host != "::1" {
        out.push(Finding::new(
            "NET-01",
            format!(
                "bind_host {:?} (must be 127.0.0.1 or ::1)",
                plan.bind_host
            ),
        ));
    }

    // NET-02
    if plan.web_port == 0 {
        out.push(Finding::new(
            "NET-02",
            format!("web_port={} (must be 1..=65535)", plan.web_port),
        ));
    }

    // NET-03
    if plan.exposure_kind == ExposureKind::TailscaleFunnel {
        out.push(Finding::new(
            "NET-03",
            format!(
                "exposure_kind={} (must not be tailscale-funnel)",
                plan.exposure_kind.as_str()
            ),
        ));
    }

    // NET-04
    if plan.public_listener {
        out.push(Finding::new(
            "NET-04",
            "public_listener=true (must be false)".to_string(),
        ));
    }

    // NET-05
    if plan.inbound_firewall_rule {
        out.push(Finding::new(
            "NET-05",
            "inbound_firewall_rule=true (must be false)".to_string(),
        ));
    }

    // ORIGIN-01
    if let Err(reason) = check_origin(&plan.web_origin) {
        out.push(Finding::new("ORIGIN-01", reason));
    }

    // AUTH-01
    if plan.access_mode != AccessMode::CloudflareAccess {
        out.push(Finding::new(
            "AUTH-01",
            format!(
                "access_mode={} (required cloudflare-access)",
                plan.access_mode.as_str()
            ),
        ));
    }

    // AUTH-02
    if !valid_access_team(&plan.access_team) {
        out.push(Finding::new(
            "AUTH-02",
            format!(
                "access_team {:?} (must match ^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+$ and end with .cloudflareaccess.com)",
                plan.access_team
            ),
        ));
    }

    // AUTH-03
    if !valid_aud(&plan.access_aud) {
        out.push(Finding::new(
            "AUTH-03",
            format!(
                "access_aud {:?} (must be 1..=256 chars without whitespace/control chars)",
                plan.access_aud
            ),
        ));
    }

    // AUTH-04
    if !plan.access_verifier_enabled {
        out.push(Finding::new(
            "AUTH-04",
            "access_verifier_enabled=false (must be true)".to_string(),
        ));
    }

    // TOK-01
    let phone_problem = token_problem(&plan.phone_token);
    let host_problem = token_problem(&plan.host_token);
    if phone_problem.is_some() || host_problem.is_some() {
        let mut parts: Vec<String> = Vec::new();
        if let Some(p) = phone_problem {
            parts.push(format!("phone_token {}", p));
        }
        if let Some(p) = host_problem {
            parts.push(format!("host_token {}", p));
        }
        out.push(Finding::new("TOK-01", parts.join("; ")));
    }

    // TOK-02
    if plan.phone_token == plan.host_token {
        out.push(Finding::new(
            "TOK-02",
            "phone_token equals host_token (tokens must differ)".to_string(),
        ));
    }

    // TOK-03
    if plan.tokens_in_argv {
        out.push(Finding::new(
            "TOK-03",
            "tokens_in_argv=true (must be false)".to_string(),
        ));
    }

    // TOK-04
    if plan.token_file_mode != "0600" && plan.token_file_mode != "0400" {
        out.push(Finding::new(
            "TOK-04",
            format!(
                "token_file_mode {:?} (must be \"0600\" or \"0400\")",
                plan.token_file_mode
            ),
        ));
    }

    // TOK-05
    if plan.host_token_in_page {
        out.push(Finding::new(
            "TOK-05",
            "host_token_in_page=true (must be false)".to_string(),
        ));
    }

    // ENC-01
    if !plan.env_file_owner_only {
        out.push(Finding::new(
            "ENC-01",
            "env_file_owner_only=false (must be true)".to_string(),
        ));
    }

    // PATH-01
    let path_fields: [(&str, &str); 5] = [
        ("omher_exe", &plan.omher_exe),
        ("node_exe", &plan.node_exe),
        ("server_script", &plan.server_script),
        ("working_dir", &plan.working_dir),
        ("env_file", &plan.env_file),
    ];
    let bad_paths: Vec<String> = path_fields
        .iter()
        .filter(|(_, p)| !is_abs_win_path(p))
        .map(|(n, p)| format!("{} {:?}", n, p))
        .collect();
    if !bad_paths.is_empty() {
        out.push(Finding::new(
            "PATH-01",
            format!(
                "not an absolute Windows path without control chars or '..' component: {}",
                bad_paths.join(", ")
            ),
        ));
    }

    // PATH-02
    let others: [(&str, &str); 4] = [
        ("working_dir", &plan.working_dir),
        ("server_script", &plan.server_script),
        ("omher_exe", &plan.omher_exe),
        ("node_exe", &plan.node_exe),
    ];
    let collisions: Vec<String> = others
        .iter()
        .filter(|(_, p)| same_path(&plan.env_file, p))
        .map(|(n, p)| format!("{} {:?}", n, p))
        .collect();
    if !collisions.is_empty() {
        out.push(Finding::new(
            "PATH-02",
            format!(
                "env_file {:?} collides with {}",
                plan.env_file,
                collisions.join(", ")
            ),
        ));
    }

    out
}

// ---------------------------------------------------------------------------
// check_task_xml
// ---------------------------------------------------------------------------

/// Cross-check a rendered Task Scheduler XML against the plan (tamper detection).
/// Emits XML-01..XML-06 in order, one Finding per failing rule.
pub fn check_task_xml(xml: &str, plan: &StartupPlan) -> Vec<Finding> {
    let mut out: Vec<Finding> = Vec::new();

    // XML-01: must have BootTrigger, must not have LogonTrigger.
    let lacks_boot = !xml.contains("<BootTrigger");
    let has_logon = xml.contains("<LogonTrigger");
    if lacks_boot || has_logon {
        let mut parts: Vec<String> = Vec::new();
        if lacks_boot {
            parts.push("missing <BootTrigger>".to_string());
        }
        if has_logon {
            parts.push("contains <LogonTrigger>".to_string());
        }
        out.push(Finding::new("XML-01", parts.join("; ")));
    }

    // XML-02: LogonType must be S4U and no other logon type.
    let lacks_s4u = !xml.contains("<LogonType>S4U</LogonType>");
    let bad_logon = ["Password", "InteractiveToken", "ServiceAccount"]
        .iter()
        .find(|t| xml.contains(&format!("<LogonType>{}</LogonType>", t)))
        .copied();
    if lacks_s4u || bad_logon.is_some() {
        let mut parts: Vec<String> = Vec::new();
        if lacks_s4u {
            parts.push("missing <LogonType>S4U</LogonType>".to_string());
        }
        if let Some(t) = bad_logon {
            parts.push(format!("contains <LogonType>{}</LogonType>", t));
        }
        out.push(Finding::new("XML-02", parts.join("; ")));
    }

    // XML-03: RunLevel must be LeastPrivilege, never HighestAvailable.
    let lacks_least = !xml.contains("<RunLevel>LeastPrivilege</RunLevel>");
    let has_highest = xml.contains("HighestAvailable");
    if lacks_least || has_highest {
        let mut parts: Vec<String> = Vec::new();
        if lacks_least {
            parts.push("missing <RunLevel>LeastPrivilege</RunLevel>".to_string());
        }
        if has_highest {
            parts.push("contains HighestAvailable".to_string());
        }
        out.push(Finding::new("XML-03", parts.join("; ")));
    }

    // XML-04: no <Password> element and plan must not store a password.
    let has_password_element = xml.contains("<Password");
    if has_password_element || plan.store_password {
        let mut parts: Vec<String> = Vec::new();
        if has_password_element {
            parts.push("contains <Password> element".to_string());
        }
        if plan.store_password {
            parts.push("plan.store_password=true".to_string());
        }
        out.push(Finding::new("XML-04", parts.join("; ")));
    }

    // XML-05: no public bind, no token value, no OMHER_ACCESS=off.
    let mut bad: Vec<String> = Vec::new();
    if xml.contains("0.0.0.0") {
        bad.push("contains 0.0.0.0".to_string());
    }
    if xml.contains("::") {
        bad.push("contains ::".to_string());
    }
    if !plan.phone_token.is_empty() && xml.contains(&plan.phone_token) {
        bad.push("contains phone_token value".to_string());
    }
    if !plan.host_token.is_empty() && xml.contains(&plan.host_token) {
        bad.push("contains host_token value".to_string());
    }
    if xml.contains("OMHER_ACCESS=off") {
        bad.push("contains OMHER_ACCESS=off".to_string());
    }
    if !bad.is_empty() {
        out.push(Finding::new("XML-05", bad.join("; ")));
    }

    // XML-06: MultipleInstancesPolicy must be IgnoreNew.
    let mip_ok = xml.contains("MultipleInstancesPolicy=IgnoreNew")
        || xml.contains("<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>");
    if !mip_ok {
        out.push(Finding::new(
            "XML-06",
            "missing MultipleInstancesPolicy=IgnoreNew".to_string(),
        ));
    }

    out
}

// ---------------------------------------------------------------------------
// check_env_file
// ---------------------------------------------------------------------------

fn env_lookup<'a>(lines: &[&'a str], key: &str) -> Option<&'a str> {
    for line in lines {
        let t = line.trim();
        if let Some((k, v)) = t.split_once('=') {
            if k.trim() == key {
                return Some(v.trim().trim_matches('"'));
            }
        }
    }
    None
}

fn is_bind_key(key: &str) -> bool {
    [
        "OMHER_LISTEN",
        "OMHER_HOST",
        "HOST",
        "OMHER_BIND",
        "OMHER_BIND_HOST",
        "BIND_HOST",
        "BIND",
        "OMHER_WEB_HOST",
    ]
    .iter()
    .any(|k| key.eq_ignore_ascii_case(k))
}

fn is_loopback_listen(value: &str) -> bool {
    let v = value.trim().trim_matches('"');
    if v == "127.0.0.1" || v == "::1" {
        return true;
    }
    if let Some(rest) = v.strip_prefix('[') {
        if let Some((host, _)) = rest.split_once(']') {
            return host == "::1" || host == "127.0.0.1";
        }
        return false;
    }
    if let Some((host, port)) = v.rsplit_once(':') {
        if !host.contains(':')
            && !port.is_empty()
            && port.bytes().all(|b| b.is_ascii_digit())
        {
            return host == "127.0.0.1";
        }
        return false;
    }
    false
}

/// Cross-check a rendered `remote.env` against the plan (tamper detection).
/// Emits ENV-01..ENV-05 in order, one Finding per failing rule.
pub fn check_env_file(env: &str, plan: &StartupPlan) -> Vec<Finding> {
    let mut out: Vec<Finding> = Vec::new();
    let lines: Vec<&str> = env.lines().map(|l| l.trim_end_matches('\r')).collect();

    // ENV-01: no OMHER_ACCESS=off.
    let access_off = lines.iter().any(|l| {
        l.trim()
            .split_once('=')
            .map(|(k, v)| k.trim() == "OMHER_ACCESS" && v.trim().eq_ignore_ascii_case("off"))
            .unwrap_or(false)
    });
    if access_off {
        out.push(Finding::new(
            "ENV-01",
            "contains OMHER_ACCESS=off".to_string(),
        ));
    }

    // ENV-02: OMHER_ACCESS_TEAM and OMHER_ACCESS_AUD must match the plan.
    let team = env_lookup(&lines, "OMHER_ACCESS_TEAM");
    let aud = env_lookup(&lines, "OMHER_ACCESS_AUD");
    let team_ok = team == Some(plan.access_team.as_str());
    let aud_ok = aud == Some(plan.access_aud.as_str());
    if !team_ok || !aud_ok {
        let mut parts: Vec<String> = Vec::new();
        if !team_ok {
            match team {
                Some(v) => parts.push(format!(
                    "OMHER_ACCESS_TEAM={:?} does not match plan access_team {:?}",
                    v, plan.access_team
                )),
                None => parts.push(format!(
                    "missing OMHER_ACCESS_TEAM={}",
                    plan.access_team
                )),
            }
        }
        if !aud_ok {
            match aud {
                Some(v) => parts.push(format!(
                    "OMHER_ACCESS_AUD={:?} does not match plan access_aud {:?}",
                    v, plan.access_aud
                )),
                None => parts.push(format!("missing OMHER_ACCESS_AUD={}", plan.access_aud)),
            }
        }
        out.push(Finding::new("ENV-02", parts.join("; ")));
    }

    // ENV-03: token lines must match the plan; OMHER_HOST_TOKEN must never be the phone token.
    let phone = env_lookup(&lines, "OMHER_PHONE_TOKEN");
    let host = env_lookup(&lines, "OMHER_HOST_TOKEN");
    let phone_ok = phone == Some(plan.phone_token.as_str());
    let host_ok = host == Some(plan.host_token.as_str());
    let host_eq_phone = match host {
        Some(v) => !v.is_empty() && v == plan.phone_token,
        None => false,
    };
    if !phone_ok || !host_ok || host_eq_phone {
        let mut parts: Vec<String> = Vec::new();
        if !phone_ok {
            match phone {
                Some(v) => parts.push(format!(
                    "OMHER_PHONE_TOKEN (length {}) does not match plan phone_token",
                    v.chars().count()
                )),
                None => parts.push("missing OMHER_PHONE_TOKEN".to_string()),
            }
        }
        if !host_ok {
            match host {
                Some(v) => parts.push(format!(
                    "OMHER_HOST_TOKEN (length {}) does not match plan host_token",
                    v.chars().count()
                )),
                None => parts.push("missing OMHER_HOST_TOKEN".to_string()),
            }
        }
        if host_eq_phone {
            parts.push("OMHER_HOST_TOKEN equals phone_token".to_string());
        }
        out.push(Finding::new("ENV-03", parts.join("; ")));
    }

    // ENV-04: no non-loopback bind/listen value.
    let mut bad_bind: Vec<String> = Vec::new();
    for (i, raw) in lines.iter().enumerate() {
        let t = raw.trim();
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = t.split_once('=') {
            let key = k.trim();
            let val = v.trim().trim_matches('"');
            if is_bind_key(key) && !is_loopback_listen(val) {
                bad_bind.push(format!("line {}: {}={}", i + 1, key, val));
            }
        }
    }
    if !bad_bind.is_empty() {
        out.push(Finding::new(
            "ENV-04",
            format!(
                "non-loopback bind/listen value (allowed 127.0.0.1 or ::1): {}",
                bad_bind.join(", ")
            ),
        ));
    }

    // ENV-05: host token must appear only on the OMHER_HOST_TOKEN= line.
    if !plan.host_token.is_empty() {
        let mut leaks: Vec<String> = Vec::new();
        for (i, raw) in lines.iter().enumerate() {
            let t = raw.trim();
            if t.starts_with("OMHER_HOST_TOKEN=") {
                continue;
            }
            if raw.contains(&plan.host_token) {
                let key = t
                    .split_once('=')
                    .map(|(k, _)| k.trim().to_string())
                    .unwrap_or_else(|| "<no key>".to_string());
                leaks.push(format!("line {} ({})", i + 1, key));
            }
        }
        if !leaks.is_empty() {
            out.push(Finding::new(
                "ENV-05",
                format!(
                    "host_token appears outside OMHER_HOST_TOKEN at {}",
                    leaks.join(", ")
                ),
            ));
        }
    }

    out
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn good() -> StartupPlan {
        StartupPlan {
            schema: "omher-boot-startup/plan/v1".to_string(),
            task_name: "OMH-OmherBoot".to_string(),
            account: "NUC1\\skyla".to_string(),
            account_is_admin: false,
            account_is_system: false,
            trigger_kind: TriggerKind::Boot,
            trigger_delay_secs: 30,
            trigger_enabled: true,
            logon_type: LogonType::S4u,
            run_level: RunLevel::LeastPrivilege,
            store_password: false,
            auto_login_enabled: false,
            auto_admin_logon: 0,
            default_password_present: false,
            omher_exe: "C:\\Users\\skyla\\AppData\\Local\\omher\\omher.exe".to_string(),
            node_exe: "C:\\Program Files\\nodejs\\node.exe".to_string(),
            server_script: "C:\\omher\\remote\\server.mjs".to_string(),
            working_dir: "C:\\omher".to_string(),
            env_file: "C:\\ProgramData\\omher\\remote.env".to_string(),
            env_file_owner_only: true,
            bind_host: "127.0.0.1".to_string(),
            web_port: 8797,
            web_origin: "https://omher.nuc1.test".to_string(),
            access_mode: AccessMode::CloudflareAccess,
            access_team: "nuc1-team.cloudflareaccess.com".to_string(),
            access_aud: "aud-omher-nuc1-0001".to_string(),
            access_verifier_enabled: true,
            exposure_kind: ExposureKind::CloudflareTunnel,
            public_listener: false,
            inbound_firewall_rule: false,
            phone_token: "phone-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string(),
            host_token: "host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".to_string(),
            tokens_in_argv: false,
            token_file_mode: "0600".to_string(),
            host_token_in_page: false,
        }
    }

    fn code_list(findings: &[Finding]) -> Vec<&'static str> {
        findings.iter().map(|f| f.code).collect()
    }

    fn expect_only(mut plan: StartupPlan, expect: &'static str, mutate: impl FnOnce(&mut StartupPlan)) {
        mutate(&mut plan);
        let findings = check(&plan);
        let codes = code_list(&findings);
        assert_eq!(
            codes,
            vec![expect],
            "expected only {} but got {:?} with findings {:?}",
            expect,
            codes,
            findings
        );
    }

    // ----- baseline and code table -----

    #[test]
    fn compliant_plan_passes_clean() {
        let findings = check(&good());
        assert!(findings.is_empty(), "unexpected findings: {:?}", findings);
    }

    #[test]
    fn all_codes_is_sorted_unique_and_complete() {
        let codes = all_codes();
        assert_eq!(codes.len(), 41, "expected 41 codes, got {:?}", codes);
        for w in codes.windows(2) {
            assert!(w[0] < w[1], "all_codes not strictly sorted at {:?}", w);
        }
        for expected in [
            "SCHEMA-01", "TASK-01", "BOOT-01", "BOOT-02", "PRIV-01", "PRIV-02", "PRIV-03",
            "ACCT-01", "ACCT-02", "AUTO-01", "AUTO-02", "AUTO-03", "NET-01", "NET-02", "NET-03",
            "NET-04", "NET-05", "ORIGIN-01", "AUTH-01", "AUTH-02", "AUTH-03", "AUTH-04", "TOK-01",
            "TOK-02", "TOK-03", "TOK-04", "TOK-05", "ENC-01", "PATH-01", "PATH-02", "XML-01",
            "XML-02", "XML-03", "XML-04", "XML-05", "XML-06", "ENV-01", "ENV-02", "ENV-03",
            "ENV-04", "ENV-05",
        ] {
            assert!(codes.contains(&expected), "all_codes missing {}", expected);
        }
    }

    #[test]
    fn finding_new_sets_code_and_detail() {
        let f = Finding::new("SCHEMA-01", "bad schema");
        assert_eq!(f.code, "SCHEMA-01");
        assert_eq!(f.detail, "bad schema");
    }

    #[test]
    fn detail_names_offending_value() {
        let mut p = good();
        p.bind_host = "0.0.0.0".into();
        let f = check(&p);
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].code, "NET-01");
        assert!(f[0].detail.contains("0.0.0.0"), "detail: {}", f[0].detail);

        let mut p = good();
        p.token_file_mode = "0644".into();
        let f = check(&p);
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].code, "TOK-04");
        assert!(f[0].detail.contains("0644"), "detail: {}", f[0].detail);

        let mut p = good();
        p.schema = "other/v9".into();
        let f = check(&p);
        assert_eq!(f.len(), 1);
        assert!(f[0].detail.contains("other/v9"), "detail: {}", f[0].detail);

        let mut p = good();
        p.task_name = "bad task!".into();
        let f = check(&p);
        assert_eq!(f.len(), 1);
        assert!(f[0].detail.contains("bad task!"), "detail: {}", f[0].detail);
    }

    // ----- SCHEMA-01 -----

    #[test]
    fn schema_01_rejects_wrong_schema() {
        expect_only(good(), "SCHEMA-01", |p| p.schema = "omher-boot-startup/plan/v2".into());
        expect_only(good(), "SCHEMA-01", |p| p.schema = String::new());
        expect_only(good(), "SCHEMA-01", |p| p.schema = "omher-boot-startup/plan/v1 ".into());
    }

    // ----- TASK-01 -----

    #[test]
    fn task_01_rejects_bad_names() {
        expect_only(good(), "TASK-01", |p| p.task_name = String::new());
        expect_only(good(), "TASK-01", |p| p.task_name = "bad name".into());
        expect_only(good(), "TASK-01", |p| p.task_name = "bad.name".into());
        expect_only(good(), "TASK-01", |p| p.task_name = "bad\\name".into());
        expect_only(good(), "TASK-01", |p| p.task_name = "task\nname".into());
        expect_only(good(), "TASK-01", |p| p.task_name = "é".into());
        expect_only(good(), "TASK-01", |p| p.task_name = "a".repeat(65));
    }

    #[test]
    fn task_01_accepts_boundary_names() {
        let mut p = good();
        p.task_name = "A".repeat(64);
        assert!(check(&p).is_empty());
        let mut p = good();
        p.task_name = "a-Z_0-9".into();
        assert!(check(&p).is_empty());
        let mut p = good();
        p.task_name = "x".into();
        assert!(check(&p).is_empty());
    }

    // ----- BOOT-01 / BOOT-02 -----

    #[test]
    fn boot_01_requires_boot_and_enabled() {
        expect_only(good(), "BOOT-01", |p| p.trigger_kind = TriggerKind::Logon);
        expect_only(good(), "BOOT-01", |p| p.trigger_kind = TriggerKind::Time);
        expect_only(good(), "BOOT-01", |p| p.trigger_kind = TriggerKind::Manual);
        expect_only(good(), "BOOT-01", |p| p.trigger_enabled = false);
    }

    #[test]
    fn boot_02_bounds_delay() {
        expect_only(good(), "BOOT-02", |p| p.trigger_delay_secs = 301);
        expect_only(good(), "BOOT-02", |p| p.trigger_delay_secs = u32::MAX);
        let mut p = good();
        p.trigger_delay_secs = 0;
        assert!(check(&p).is_empty());
        let mut p = good();
        p.trigger_delay_secs = 300;
        assert!(check(&p).is_empty());
    }

    // ----- PRIV-01 / PRIV-02 / PRIV-03 -----

    #[test]
    fn priv_01_requires_s4u() {
        expect_only(good(), "PRIV-01", |p| p.logon_type = LogonType::Password);
        expect_only(good(), "PRIV-01", |p| p.logon_type = LogonType::InteractiveToken);
        expect_only(good(), "PRIV-01", |p| p.logon_type = LogonType::ServiceAccount);
    }

    #[test]
    fn priv_02_requires_least_privilege() {
        expect_only(good(), "PRIV-02", |p| p.run_level = RunLevel::HighestAvailable);
    }

    #[test]
    fn priv_03_forbids_stored_password() {
        expect_only(good(), "PRIV-03", |p| p.store_password = true);
    }

    // ----- ACCT-01 / ACCT-02 -----

    #[test]
    fn acct_01_rejects_empty_and_system_accounts() {
        expect_only(good(), "ACCT-01", |p| p.account = String::new());
        expect_only(good(), "ACCT-01", |p| p.account = "   ".into());
        expect_only(good(), "ACCT-01", |p| p.account = "SYSTEM".into());
        expect_only(good(), "ACCT-01", |p| p.account = "system".into());
        expect_only(good(), "ACCT-01", |p| p.account = "NT AUTHORITY\\SYSTEM".into());
        expect_only(good(), "ACCT-01", |p| p.account = "nt authority\\system".into());
        expect_only(good(), "ACCT-01", |p| p.account = "LocalSystem".into());
        expect_only(good(), "ACCT-01", |p| p.account = "NT AUTHORITY\\LOCALSYSTEM".into());
    }

    #[test]
    fn acct_02_rejects_admin_or_system_flags() {
        expect_only(good(), "ACCT-02", |p| p.account_is_admin = true);
        expect_only(good(), "ACCT-02", |p| p.account_is_system = true);
        // Both flags set is still one failing rule => one Finding.
        expect_only(good(), "ACCT-02", |p| {
            p.account_is_admin = true;
            p.account_is_system = true;
        });
    }

    // ----- AUTO-01 / AUTO-02 / AUTO-03 -----

    #[test]
    fn auto_01_forbids_autologin() {
        expect_only(good(), "AUTO-01", |p| p.auto_login_enabled = true);
    }

    #[test]
    fn auto_02_forbids_autoadminlogon() {
        expect_only(good(), "AUTO-02", |p| p.auto_admin_logon = 1);
        expect_only(good(), "AUTO-02", |p| p.auto_admin_logon = 42);
    }

    #[test]
    fn auto_03_forbids_default_password() {
        expect_only(good(), "AUTO-03", |p| p.default_password_present = true);
    }

    #[test]
    fn auto_violations_emit_all_three_in_order() {
        let mut p = good();
        p.auto_login_enabled = true;
        p.auto_admin_logon = 1;
        p.default_password_present = true;
        assert_eq!(code_list(&check(&p)), vec!["AUTO-01", "AUTO-02", "AUTO-03"]);
    }

    // ----- NET-01..NET-05 -----

    #[test]
    fn net_01_requires_loopback_bind() {
        for bad in ["0.0.0.0", "::", "*", "192.168.1.10", "10.0.0.5", "omher.local", "localhost", "::0", "127.0.0.2", ""] {
            expect_only(good(), "NET-01", |p| p.bind_host = bad.into());
        }
        for ok in ["127.0.0.1", "::1"] {
            let mut p = good();
            p.bind_host = ok.into();
            assert!(check(&p).is_empty(), "bind {ok} should pass");
        }
    }

    #[test]
    fn net_02_requires_nonzero_port() {
        expect_only(good(), "NET-02", |p| p.web_port = 0);
        for ok in [1u16, 80, 65535] {
            let mut p = good();
            p.web_port = ok;
            assert!(check(&p).is_empty());
        }
    }

    #[test]
    fn net_03_forbids_tailscale_funnel() {
        expect_only(good(), "NET-03", |p| p.exposure_kind = ExposureKind::TailscaleFunnel);
        for ok in [ExposureKind::CloudflareTunnel, ExposureKind::TailscaleServe, ExposureKind::None] {
            let mut p = good();
            p.exposure_kind = ok;
            assert!(check(&p).is_empty(), "{:?} should pass", ok);
        }
    }

    #[test]
    fn net_04_forbids_public_listener() {
        expect_only(good(), "NET-04", |p| p.public_listener = true);
    }

    #[test]
    fn net_05_forbids_inbound_firewall_rule() {
        expect_only(good(), "NET-05", |p| p.inbound_firewall_rule = true);
    }

    // ----- ORIGIN-01 -----

    #[test]
    fn origin_01_accepts_valid_access_origins() {
        for ok in [
            "https://omher.nuc1.test",
            "https://omher.nuc1.test:8443",
            "https://a-b.omher.nuc1.test",
            "https://omher.nuc1.test:65535",
        ] {
            let mut p = good();
            p.web_origin = ok.into();
            assert!(check(&p).is_empty(), "origin {ok} should pass: {:?}", check(&p));
        }
    }

    #[test]
    fn origin_01_rejects_invalid_origins() {
        for bad in [
            "http://omher.nuc1.test",
            "omher.nuc1.test",
            "https://",
            "https://omher.nuc1.test/",
            "https://omher.nuc1.test/path",
            "https://omher.nuc1.test?x=1",
            "https://omher.nuc1.test#frag",
            "https://user@omher.nuc1.test",
            "https://user:pw@omher.nuc1.test",
            "https://omher.nuc1.test:0",
            "https://omher.nuc1.test:0/path",
            "https://omher.nuc1.test:70000",
            "https://omher.nuc1.test:abc",
            "https://omher.nuc1.test:",
            "https://localhost",
            "https://localhost:8443",
            "https://app.localhost",
            "https://127.0.0.1",
            "https://127.0.0.1:8443",
            "https://[::1]",
            "https://::1",
            "https://0.0.0.0",
            "https://bad host.test",
            "https://omher..nuc1.test",
            "https://-bad.nuc1.test",
            "https://omher.nuc1.test:80:80",
            " https://omher.nuc1.test",
            "https://omher.nuc1.test\n",
        ] {
            expect_only(good(), "ORIGIN-01", |p| p.web_origin = bad.into());
        }
    }

    // ----- AUTH-01..AUTH-04 -----

    #[test]
    fn auth_01_requires_cloudflare_access() {
        expect_only(good(), "AUTH-01", |p| p.access_mode = AccessMode::Off);
        expect_only(good(), "AUTH-01", |p| p.access_mode = AccessMode::None);
    }

    #[test]
    fn auth_02_validates_team() {
        for ok in [
            "nuc1-team.cloudflareaccess.com",
            "a.b.cloudflareaccess.com",
            "Team-01.cloudflareaccess.com",
        ] {
            let mut p = good();
            p.access_team = ok.into();
            assert!(check(&p).is_empty(), "team {ok} should pass");
        }
        for bad in [
            "",
            "nuc1-team.example.com",
            "cloudflareaccess.com",
            ".cloudflareaccess.com",
            "nuc1-team.cloudflareaccess.com.evil",
            "nuc1-team.cloudflareaccess.org",
            "nuc1 team.cloudflareaccess.com",
            "nuc1_team.cloudflareaccess.com",
            "nuc1..team.cloudflareaccess.com",
            "nuc1-team.cloudflareaccess.com.",
            "nuc1-team@cloudflareaccess.com",
        ] {
            expect_only(good(), "AUTH-02", |p| p.access_team = bad.into());
        }
    }

    #[test]
    fn auth_03_validates_aud() {
        expect_only(good(), "AUTH-03", |p| p.access_aud = String::new());
        expect_only(good(), "AUTH-03", |p| p.access_aud = "aud with space".into());
        expect_only(good(), "AUTH-03", |p| p.access_aud = "aud\ttab".into());
        expect_only(good(), "AUTH-03", |p| p.access_aud = "aud\nnewline".into());
        expect_only(good(), "AUTH-03", |p| p.access_aud = "aud\u{0007}bell".into());
        expect_only(good(), "AUTH-03", |p| p.access_aud = "a".repeat(257));
        let mut p = good();
        p.access_aud = "a".repeat(256);
        assert!(check(&p).is_empty());
        let mut p = good();
        p.access_aud = "x".into();
        assert!(check(&p).is_empty());
    }

    #[test]
    fn auth_04_requires_verifier() {
        expect_only(good(), "AUTH-04", |p| p.access_verifier_enabled = false);
    }

    // ----- TOK-01..TOK-05 -----

    #[test]
    fn tok_01_validates_token_shape() {
        expect_only(good(), "TOK-01", |p| p.phone_token = "a".repeat(31));
        expect_only(good(), "TOK-01", |p| p.host_token = "b".repeat(257));
        expect_only(good(), "TOK-01", |p| p.phone_token = String::new());
        expect_only(good(), "TOK-01", |p| p.phone_token = format!("{}!", "a".repeat(40)));
        expect_only(good(), "TOK-01", |p| p.host_token = format!("{} ", "b".repeat(40)));
        expect_only(good(), "TOK-01", |p| p.host_token = format!("{}.", "b".repeat(40)));
        expect_only(good(), "TOK-01", |p| p.phone_token = "é".repeat(40));
        // Both invalid => still one TOK-01 Finding naming both fields.
        let mut p = good();
        p.phone_token = "short".into();
        p.host_token = "host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".into();
        let f = check(&p);
        assert_eq!(code_list(&f), vec!["TOK-01"]);
        assert!(f[0].detail.contains("phone_token"), "detail: {}", f[0].detail);
        // Boundary lengths and the full allowed alphabet pass.
        let mut p = good();
        p.phone_token = "a".repeat(32);
        p.host_token = "b".repeat(256);
        assert!(check(&p).is_empty());
        let mut p = good();
        p.phone_token = "AZaz09_-AZaz09_-AZaz09_-AZaz09_-".into();
        assert_eq!(p.phone_token.len(), 32);
        assert!(check(&p).is_empty(), "{:?}", check(&p));
    }

    #[test]
    fn tok_02_requires_distinct_tokens() {
        let mut p = good();
        p.host_token = p.phone_token.clone();
        let f = check(&p);
        assert_eq!(code_list(&f), vec!["TOK-02"]);
        assert!(f[0].detail.contains("phone_token") && f[0].detail.contains("host_token"));
    }

    #[test]
    fn tok_03_forbids_tokens_in_argv() {
        expect_only(good(), "TOK-03", |p| p.tokens_in_argv = true);
    }

    #[test]
    fn tok_04_validates_token_file_mode() {
        for ok in ["0600", "0400"] {
            let mut p = good();
            p.token_file_mode = ok.into();
            assert!(check(&p).is_empty());
        }
        for bad in ["0644", "0666", "600", "0400 ", "", "0777", "0600\n"] {
            expect_only(good(), "TOK-04", |p| p.token_file_mode = bad.into());
        }
    }

    #[test]
    fn tok_05_forbids_host_token_in_page() {
        expect_only(good(), "TOK-05", |p| p.host_token_in_page = true);
    }

    // ----- ENC-01 -----

    #[test]
    fn enc_01_requires_owner_only_env_file() {
        expect_only(good(), "ENC-01", |p| p.env_file_owner_only = false);
    }

    // ----- PATH-01 / PATH-02 -----

    #[test]
    fn path_01_validates_absolute_windows_paths() {
        expect_only(good(), "PATH-01", |p| p.omher_exe = "omher\\omher.exe".into());
        expect_only(good(), "PATH-01", |p| p.node_exe = "node.exe".into());
        expect_only(good(), "PATH-01", |p| p.server_script = "C:/omher/remote/server.mjs".into());
        expect_only(good(), "PATH-01", |p| p.working_dir = "\\\\server\\share".into());
        expect_only(good(), "PATH-01", |p| p.env_file = "C:\\ProgramData\\omher\\..\\remote.env".into());
        expect_only(good(), "PATH-01", |p| p.working_dir = "C:\\omher\\..".into());
        expect_only(good(), "PATH-01", |p| p.omher_exe = "C:\\omher\tomher.exe".into());
        expect_only(good(), "PATH-01", |p| p.node_exe = "C:\\nodejs\\node.exe\n".into());
        expect_only(good(), "PATH-01", |p| p.working_dir = "1:\\omher".into());
        expect_only(good(), "PATH-01", |p| p.working_dir = "C:omher".into());
        expect_only(good(), "PATH-01", |p| p.env_file = String::new());
        // Multiple bad paths still produce one PATH-01 Finding naming both.
        let mut p = good();
        p.omher_exe = "omher.exe".into();
        p.env_file = "C:\\data\\..\\remote.env".into();
        let f = check(&p);
        assert_eq!(code_list(&f), vec!["PATH-01"]);
        assert!(f[0].detail.contains("omher.exe"), "detail: {}", f[0].detail);
        assert!(f[0].detail.contains("remote.env"), "detail: {}", f[0].detail);
    }

    #[test]
    fn path_01_accepts_absolute_paths_with_dot_dot_inside_names() {
        let mut p = good();
        p.working_dir = "C:\\omher\\..cache".into();
        assert!(check(&p).is_empty());
        let mut p = good();
        p.working_dir = "C:\\omher\\.hidden".into();
        assert!(check(&p).is_empty());
    }

    #[test]
    fn path_02_env_file_must_be_distinct() {
        expect_only(good(), "PATH-02", |p| p.env_file = p.working_dir.clone());
        expect_only(good(), "PATH-02", |p| p.env_file = p.server_script.clone());
        expect_only(good(), "PATH-02", |p| p.env_file = p.omher_exe.clone());
        expect_only(good(), "PATH-02", |p| p.env_file = p.node_exe.clone());
        // Collision is case-insensitive and ignores a trailing separator.
        let mut p = good();
        p.env_file = p.working_dir.to_ascii_lowercase();
        let f = check(&p);
        assert_eq!(code_list(&f), vec!["PATH-02"]);
        assert!(f[0].detail.contains("working_dir"), "detail: {}", f[0].detail);
        let mut p = good();
        p.env_file = format!("{}\\", p.working_dir);
        let f = check(&p);
        assert_eq!(code_list(&f), vec!["PATH-02"]);
    }

    // ----- full ordering -----

    #[test]
    fn everything_broken_emits_every_code_once_in_rule_table_order() {
        let mut p = good();
        p.schema = "bad".into();
        p.task_name = String::new();
        p.trigger_kind = TriggerKind::Logon;
        p.trigger_enabled = false;
        p.trigger_delay_secs = 999;
        p.logon_type = LogonType::Password;
        p.run_level = RunLevel::HighestAvailable;
        p.store_password = true;
        p.account = "SYSTEM".into();
        p.account_is_admin = true;
        p.account_is_system = true;
        p.auto_login_enabled = true;
        p.auto_admin_logon = 1;
        p.default_password_present = true;
        p.bind_host = "0.0.0.0".into();
        p.web_port = 0;
        p.exposure_kind = ExposureKind::TailscaleFunnel;
        p.public_listener = true;
        p.inbound_firewall_rule = true;
        p.web_origin = "http://localhost:0/x".into();
        p.access_mode = AccessMode::Off;
        p.access_team = "bad".into();
        p.access_aud = "a b".into();
        p.access_verifier_enabled = false;
        p.phone_token = "short".into();
        p.host_token = "short".into();
        p.tokens_in_argv = true;
        p.token_file_mode = "0644".into();
        p.host_token_in_page = true;
        p.env_file_owner_only = false;
        p.omher_exe = "relative.exe".into();
        p.env_file = p.working_dir.clone();

        let findings = check(&p);
        let codes = code_list(&findings);
        assert_eq!(
            codes,
            vec![
                "SCHEMA-01",
                "TASK-01",
                "BOOT-01",
                "BOOT-02",
                "PRIV-01",
                "PRIV-02",
                "PRIV-03",
                "ACCT-01",
                "ACCT-02",
                "AUTO-01",
                "AUTO-02",
                "AUTO-03",
                "NET-01",
                "NET-02",
                "NET-03",
                "NET-04",
                "NET-05",
                "ORIGIN-01",
                "AUTH-01",
                "AUTH-02",
                "AUTH-03",
                "AUTH-04",
                "TOK-01",
                "TOK-02",
                "TOK-03",
                "TOK-04",
                "TOK-05",
                "ENC-01",
                "PATH-01",
                "PATH-02",
            ]
        );
        for f in &findings {
            assert!(!f.detail.is_empty(), "empty detail for {}", f.code);
            assert!(all_codes().contains(&f.code), "{} missing from all_codes", f.code);
        }
    }

    // ----- check_task_xml -----

    fn good_xml() -> String {
        let p = good();
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<Task version=\"1.3\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\n\
  <RegistrationInfo><Description>omher-boot-startup {task}</Description></RegistrationInfo>\n\
  <Triggers><BootTrigger><Enabled>true</Enabled><Delay>PT{delay}S</Delay></BootTrigger></Triggers>\n\
  <Principals><Principal id=\"Author\"><UserId>{acct}</UserId><LogonType>S4U</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\n\
  <Settings>\n\
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\n\
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\n\
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\n\
    <AllowHardTerminate>true</AllowHardTerminate>\n\
    <StartWhenAvailable>false</StartWhenAvailable>\n\
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>\n\
    <IdleSettings><StopOnIdleEnd>true</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>\n\
    <AllowStartOnDemand>true</AllowStartOnDemand>\n\
    <Enabled>true</Enabled>\n\
    <Hidden>false</Hidden>\n\
    <RunOnlyIfIdle>false</RunOnlyIfIdle>\n\
    <DisallowStartOnRemoteAppSession>false</DisallowStartOnRemoteAppSession>\n\
    <UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>\n\
    <WakeToRun>false</WakeToRun>\n\
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\n\
    <Priority>7</Priority>\n\
    <RestartOnFailure><Interval>PT1M</Interval><Count>3</Count></RestartOnFailure>\n\
  </Settings>\n\
  <Actions Context=\"Author\"><Exec><Command>C:\\omher\\omher-boot-startup.exe</Command><Arguments>launch --plan \"C:\\ProgramData\\omher\\boot-plan.json\"</Arguments><WorkingDirectory>C:\\omher</WorkingDirectory></Exec></Actions>\n\
</Task>\n",
            task = p.task_name,
            delay = p.trigger_delay_secs,
            acct = p.account,
        )
    }

    fn expect_xml_only(xml: &str, plan: &StartupPlan, expect: &'static str) -> Vec<Finding> {
        let findings = check_task_xml(xml, plan);
        let codes = code_list(&findings);
        assert_eq!(
            codes,
            vec![expect],
            "expected only {} but got {:?} with findings {:?}",
            expect,
            codes,
            findings
        );
        findings
    }

    #[test]
    fn xml_compliant_artifact_passes() {
        let p = good();
        let xml = good_xml();
        let findings = check_task_xml(&xml, &p);
        assert!(findings.is_empty(), "unexpected: {:?}", findings);
    }

    #[test]
    fn xml_06_accepts_literal_policy_form_too() {
        let p = good();
        let xml = good_xml().replace(
            "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
            "MultipleInstancesPolicy=IgnoreNew",
        );
        assert!(check_task_xml(&xml, &p).is_empty());
    }

    #[test]
    fn xml_01_requires_boot_trigger_and_forbids_logon_trigger() {
        let p = good();
        let xml = good_xml().replace("<BootTrigger>", "<LogonTrigger>");
        let f = expect_xml_only(&xml, &p, "XML-01");
        assert!(f[0].detail.contains("LogonTrigger"), "detail: {}", f[0].detail);

        let xml = good_xml().replace("<BootTrigger>", "<ManualTrigger>");
        let f = expect_xml_only(&xml, &p, "XML-01");
        assert!(f[0].detail.contains("BootTrigger"), "detail: {}", f[0].detail);

        let xml = good_xml().replace(
            "</Triggers>",
            "<LogonTrigger><Enabled>true</Enabled></LogonTrigger></Triggers>",
        );
        let f = expect_xml_only(&xml, &p, "XML-01");
        assert!(f[0].detail.contains("LogonTrigger"), "detail: {}", f[0].detail);
    }

    #[test]
    fn xml_02_requires_s4u_logon_type() {
        let p = good();
        for bad in ["Password", "InteractiveToken", "ServiceAccount"] {
            let xml = good_xml().replace("<LogonType>S4U</LogonType>", &format!("<LogonType>{}</LogonType>", bad));
            let f = expect_xml_only(&xml, &p, "XML-02");
            assert!(f[0].detail.contains(bad), "detail: {}", f[0].detail);
        }
        let xml = good_xml().replace("<LogonType>S4U</LogonType>", "");
        let f = expect_xml_only(&xml, &p, "XML-02");
        assert!(f[0].detail.contains("S4U"), "detail: {}", f[0].detail);
    }

    #[test]
    fn xml_03_requires_least_privilege() {
        let p = good();
        let xml = good_xml().replace(
            "<RunLevel>LeastPrivilege</RunLevel>",
            "<RunLevel>HighestAvailable</RunLevel>",
        );
        let f = expect_xml_only(&xml, &p, "XML-03");
        assert!(f[0].detail.contains("HighestAvailable"), "detail: {}", f[0].detail);

        let xml = good_xml().replace("<RunLevel>LeastPrivilege</RunLevel>", "");
        let f = expect_xml_only(&xml, &p, "XML-03");
        assert!(f[0].detail.contains("LeastPrivilege"), "detail: {}", f[0].detail);
    }

    #[test]
    fn xml_04_forbids_password_element_and_stored_password() {
        let p = good();
        let xml = good_xml().replace(
            "</Principals>",
            "<Password>hunter2</Password></Principals>",
        );
        let f = expect_xml_only(&xml, &p, "XML-04");
        assert!(f[0].detail.contains("Password"), "detail: {}", f[0].detail);

        let mut p = good();
        p.store_password = true;
        let xml = good_xml();
        let f = expect_xml_only(&xml, &p, "XML-04");
        assert!(f[0].detail.contains("store_password"), "detail: {}", f[0].detail);
    }

    #[test]
    fn xml_05_forbids_public_bind_tokens_and_access_off() {
        let p = good();

        let xml = format!("{}\n<!-- 0.0.0.0 -->", good_xml());
        let f = expect_xml_only(&xml, &p, "XML-05");
        assert!(f[0].detail.contains("0.0.0.0"), "detail: {}", f[0].detail);

        let xml = format!("{}\n<!-- bind :: -->", good_xml());
        let f = expect_xml_only(&xml, &p, "XML-05");
        assert!(f[0].detail.contains("::"), "detail: {}", f[0].detail);

        let xml = good_xml().replace(
            "omher-boot-startup ",
            &format!("omher-boot-startup {} ", p.phone_token),
        );
        let f = expect_xml_only(&xml, &p, "XML-05");
        assert!(f[0].detail.contains("phone_token"), "detail: {}", f[0].detail);

        let xml = good_xml().replace(
            "omher-boot-startup ",
            &format!("omher-boot-startup {} ", p.host_token),
        );
        let f = expect_xml_only(&xml, &p, "XML-05");
        assert!(f[0].detail.contains("host_token"), "detail: {}", f[0].detail);

        let xml = format!("{}\n<!-- OMHER_ACCESS=off -->", good_xml());
        let f = expect_xml_only(&xml, &p, "XML-05");
        assert!(f[0].detail.contains("OMHER_ACCESS=off"), "detail: {}", f[0].detail);
    }

    #[test]
    fn xml_06_requires_ignore_new_policy() {
        let p = good();
        let xml = good_xml().replace(
            "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
            "<MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>",
        );
        let f = expect_xml_only(&xml, &p, "XML-06");
        assert!(f[0].detail.contains("IgnoreNew"), "detail: {}", f[0].detail);

        let xml = good_xml().replace(
            "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
            "",
        );
        expect_xml_only(&xml, &p, "XML-06");
    }

    #[test]
    fn xml_findings_are_ordered_01_through_06() {
        let mut p = good();
        p.store_password = true;
        let xml = good_xml()
            .replace("<BootTrigger>", "<LogonTrigger>")
            .replace("<LogonType>S4U</LogonType>", "<LogonType>Password</LogonType>")
            .replace(
                "<RunLevel>LeastPrivilege</RunLevel>",
                "<RunLevel>HighestAvailable</RunLevel>",
            )
            .replace(
                "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
                "<MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>",
            )
            + "\n<!-- 0.0.0.0 -->";
        let findings = check_task_xml(&xml, &p);
        assert_eq!(
            code_list(&findings),
            vec!["XML-01", "XML-02", "XML-03", "XML-04", "XML-05", "XML-06"]
        );
        for f in &findings {
            assert!(!f.detail.is_empty(), "empty detail for {}", f.code);
            assert!(all_codes().contains(&f.code), "{} missing from all_codes", f.code);
        }
    }

    // ----- check_env_file -----

    fn good_env(p: &StartupPlan) -> String {
        format!(
            "OMHER_WEB_ORIGIN={}\nOMHER_WEB_PORT={}\nOMHER_DIST={}\\dist\nOMHER_ACCESS_TEAM={}\nOMHER_ACCESS_AUD={}\nOMHER_PHONE_TOKEN={}\nOMHER_HOST_TOKEN={}\n",
            p.web_origin,
            p.web_port,
            p.working_dir,
            p.access_team,
            p.access_aud,
            p.phone_token,
            p.host_token
        )
    }

    fn expect_env_only(env: &str, plan: &StartupPlan, expect: &'static str) -> Vec<Finding> {
        let findings = check_env_file(env, plan);
        let codes = code_list(&findings);
        assert_eq!(
            codes,
            vec![expect],
            "expected only {} but got {:?} with findings {:?}",
            expect,
            codes,
            findings
        );
        findings
    }

    #[test]
    fn env_compliant_artifact_passes() {
        let p = good();
        let env = good_env(&p);
        let findings = check_env_file(&env, &p);
        assert!(findings.is_empty(), "unexpected: {:?}", findings);
        // CRLF line endings are tolerated.
        let crlf = env.replace('\n', "\r\n");
        assert!(check_env_file(&crlf, &p).is_empty(), "{:?}", check_env_file(&crlf, &p));
    }

    #[test]
    fn env_01_forbids_access_off() {
        let p = good();
        let env = format!("{}OMHER_ACCESS=off\n", good_env(&p));
        let f = expect_env_only(&env, &p, "ENV-01");
        assert!(f[0].detail.contains("OMHER_ACCESS=off"), "detail: {}", f[0].detail);

        let env = good_env(&p).replace(
            "OMHER_WEB_PORT=",
            "OMHER_ACCESS=off\nOMHER_WEB_PORT=",
        );
        expect_env_only(&env, &p, "ENV-01");
    }

    #[test]
    fn env_02_requires_team_and_aud_matching_plan() {
        let p = good();
        let env = good_env(&p).replace(
            "nuc1-team.cloudflareaccess.com",
            "other-team.cloudflareaccess.com",
        );
        let f = expect_env_only(&env, &p, "ENV-02");
        assert!(f[0].detail.contains("other-team.cloudflareaccess.com"), "detail: {}", f[0].detail);

        let env = good_env(&p).replace("OMHER_ACCESS_AUD=aud-omher-nuc1-0001\n", "");
        let f = expect_env_only(&env, &p, "ENV-02");
        assert!(f[0].detail.contains("OMHER_ACCESS_AUD"), "detail: {}", f[0].detail);

        let env = good_env(&p).replace("OMHER_ACCESS_TEAM=nuc1-team.cloudflareaccess.com\n", "");
        let f = expect_env_only(&env, &p, "ENV-02");
        assert!(f[0].detail.contains("OMHER_ACCESS_TEAM"), "detail: {}", f[0].detail);

        let env = good_env(&p).replace("OMHER_ACCESS_AUD=aud-omher-nuc1-0001", "OMHER_ACCESS_AUD=other-aud");
        let f = expect_env_only(&env, &p, "ENV-02");
        assert!(f[0].detail.contains("other-aud"), "detail: {}", f[0].detail);
    }

    #[test]
    fn env_03_requires_tokens_matching_plan() {
        let p = good();
        let env = good_env(&p).replace(
            &p.phone_token,
            "phone-cccccccccccccccccccccccccccccccccccccccc",
        );
        let f = expect_env_only(&env, &p, "ENV-03");
        assert!(f[0].detail.contains("phone_token"), "detail: {}", f[0].detail);

        let env = good_env(&p).replace(
            &format!("OMHER_HOST_TOKEN={}", p.host_token),
            "OMHER_HOST_TOKEN=host-dddddddddddddddddddddddddddddddddddddddd",
        );
        let f = expect_env_only(&env, &p, "ENV-03");
        assert!(f[0].detail.contains("host_token"), "detail: {}", f[0].detail);

        // Host token line equal to the phone token must fail.
        let env = good_env(&p).replace(
            &format!("OMHER_HOST_TOKEN={}", p.host_token),
            &format!("OMHER_HOST_TOKEN={}", p.phone_token),
        );
        let f = expect_env_only(&env, &p, "ENV-03");
        assert!(f[0].detail.contains("phone_token"), "detail: {}", f[0].detail);

        let env = good_env(&p).replace(&format!("OMHER_PHONE_TOKEN={}\n", p.phone_token), "");
        expect_env_only(&env, &p, "ENV-03");
    }

    #[test]
    fn env_03_detail_does_not_leak_token_value() {
        let p = good();
        let wrong = "phone-cccccccccccccccccccccccccccccccccccccccc";
        let env = good_env(&p).replace(&p.phone_token, wrong);
        let f = check_env_file(&env, &p);
        assert_eq!(f.len(), 1);
        assert!(!f[0].detail.contains(wrong), "detail leaked token: {}", f[0].detail);
    }

    #[test]
    fn env_04_requires_loopback_bind() {
        let p = good();
        for line in [
            "OMHER_LISTEN=0.0.0.0:8797",
            "HOST=0.0.0.0",
            "OMHER_HOST=192.168.1.10:8797",
            "OMHER_BIND=::",
            "OMHER_BIND_HOST=omher.local",
            "BIND_HOST=*",
            "OMHER_LISTEN=0.0.0.0:80",
        ] {
            let env = format!("{}{}\n", good_env(&p), line);
            let f = expect_env_only(&env, &p, "ENV-04");
            assert!(
                f[0].detail.contains(line.split_once('=').unwrap().1),
                "detail should name offending value {}: {}",
                line,
                f[0].detail
            );
        }
        // Loopback listen lines are permitted.
        for line in [
            "OMHER_LISTEN=127.0.0.1:8797",
            "OMHER_LISTEN=[::1]:8797",
            "HOST=127.0.0.1",
            "OMHER_BIND=::1",
        ] {
            let env = format!("{}{}\n", good_env(&p), line);
            assert!(
                check_env_file(&env, &p).is_empty(),
                "line {line} should pass: {:?}",
                check_env_file(&env, &p)
            );
        }
    }

    #[test]
    fn env_05_host_token_only_on_host_token_line() {
        let p = good();
        let leak_line = format!("OMHER_RELAY=ws://127.0.0.1:8797/relay?token={}", p.host_token);
        let env = format!("{}{}\n", good_env(&p), leak_line);
        let f = expect_env_only(&env, &p, "ENV-05");
        assert!(f[0].detail.contains("OMHER_RELAY"), "detail: {}", f[0].detail);
        assert!(!f[0].detail.contains(&p.host_token), "detail leaked host token: {}", f[0].detail);

        let env = good_env(&p).replace(
            &format!("OMHER_WEB_PORT={}\n", p.web_port),
            &format!("OMHER_WEB_PORT={}\n# note {}\n", p.web_port, p.host_token),
        );
        let f = expect_env_only(&env, &p, "ENV-05");
        assert!(f[0].detail.contains("line 3"), "detail: {}", f[0].detail);

        // The phone token elsewhere is not ENV-05.
        let env = format!("{}# {}\n", good_env(&p), p.phone_token);
        assert!(check_env_file(&env, &p).is_empty(), "{:?}", check_env_file(&env, &p));
    }

    #[test]
    fn env_findings_are_ordered_01_through_05() {
        let p = good();
        let env = format!(
            "OMHER_ACCESS=off\nOMHER_ACCESS_TEAM=wrong-team.cloudflareaccess.com\nOMHER_ACCESS_AUD=wrong-aud\nOMHER_PHONE_TOKEN=wrong-phone-token\nOMHER_HOST_TOKEN={}\nOMHER_LISTEN=0.0.0.0:8797\nOMHER_RELAY=ws://127.0.0.1:8797/relay?token={}\n",
            p.phone_token, p.host_token
        );
        let findings = check_env_file(&env, &p);
        assert_eq!(
            code_list(&findings),
            vec!["ENV-01", "ENV-02", "ENV-03", "ENV-04", "ENV-05"]
        );
        for f in &findings {
            assert!(!f.detail.is_empty(), "empty detail for {}", f.code);
            assert!(all_codes().contains(&f.code), "{} missing from all_codes", f.code);
        }
    }
}
