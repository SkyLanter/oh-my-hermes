//! omh-fleet-reader: read-only Tailscale-only view of this PC's Fresh 7.0.2 OMH Desktop state.
//! Binds ONLY to this PC's Tailscale IPv4 (100.64.0.0/10); requires a shared bearer token.
//! Opens every SQLite DB read-only. Never writes Hermes/OMH files. Never serves SOUL.md or credentials.
//! v0.2.1: waits for Tailscale at logon. v0.3.0: lists worker/subagent chats and old live :9120 chats (read-only), paginates transcripts. v0.2.0: adds authenticated control endpoints (dispatch/session/stop/health) in control.rs.

#![windows_subsystem = "windows"]

mod control;

use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_TEXT: usize = 16000;

struct Cfg {
    name: String,
    home: PathBuf,
    token: String,
    port: u16,
}

fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

fn exe_dir() -> PathBuf {
    env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())).unwrap_or_else(|| PathBuf::from("."))
}

fn log(dir: &Path, msg: &str) {
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(dir.join("reader.log")) {
        let _ = writeln!(f, "{} {}", now() as u64, msg);
    }
}

fn is_tailnet(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    o[0] == 100 && (64..128).contains(&o[1])
}

fn tailscale_ip() -> Option<Ipv4Addr> {
    if let Ok(forced) = env::var("OMH_FLEET_BIND") {
        if let Ok(ip) = forced.trim().parse::<Ipv4Addr>() {
            if is_tailnet(ip) {
                return Some(ip);
            }
        }
        return None;
    }
    for exe in ["tailscale", r"C:\Program Files\Tailscale\tailscale.exe"] {
        let mut cmd = Command::new(exe);
        cmd.args(["ip", "-4"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        if let Ok(out) = cmd.output() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                if let Ok(ip) = line.trim().parse::<Ipv4Addr>() {
                    if is_tailnet(ip) {
                        return Some(ip);
                    }
                }
            }
        }
    }
    None
}

fn clip(s: &str, n: usize) -> String {
    let s = s.replace('\0', "");
    if s.chars().count() <= n {
        s
    } else {
        let mut t: String = s.chars().take(n.saturating_sub(1)).collect();
        t.push('…');
        t
    }
}

fn one_line(s: &str) -> String {
    s.replace('\n', " ").replace('\r', " ")
}

fn hid(parts: &[&str]) -> String {
    let mut h = Sha256::new();
    h.update(parts.join("|").as_bytes());
    let d = h.finalize();
    d.iter().take(12).map(|b| format!("{:02x}", b)).collect()
}

fn open_ro(path: &Path) -> rusqlite::Result<Connection> {
    let p = path.to_string_lossy().replace('\\', "/");
    let uri = format!("file:///{}?mode=ro", p.trim_start_matches('/'));
    Connection::open_with_flags(uri, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX)
}

fn columns(db: &Connection, table: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    if let Ok(mut st) = db.prepare(&format!("pragma table_info({})", table)) {
        if let Ok(rows) = st.query_map([], |r| r.get::<_, String>(1)) {
            for c in rows.flatten() {
                set.insert(c);
            }
        }
    }
    set
}

fn text(row: &rusqlite::Row, idx: usize) -> String {
    match row.get_ref(idx) {
        Ok(rusqlite::types::ValueRef::Text(t)) => String::from_utf8_lossy(t).to_string(),
        Ok(rusqlite::types::ValueRef::Integer(i)) => i.to_string(),
        Ok(rusqlite::types::ValueRef::Real(f)) => f.to_string(),
        _ => String::new(),
    }
}

fn num(row: &rusqlite::Row, idx: usize) -> Option<f64> {
    match row.get_ref(idx) {
        Ok(rusqlite::types::ValueRef::Integer(i)) => Some(i as f64),
        Ok(rusqlite::types::ValueRef::Real(f)) => Some(f),
        _ => None,
    }
}

fn gateway_status(home: &Path) -> Value {
    let mut state = "unknown".to_string();
    let mut pid = Value::Null;
    let mut active = Value::Null;
    let mut updated = Value::Null;
    if let Ok(s) = fs::read_to_string(home.join("gateway_state.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&s) {
            state = v.get("gateway_state").and_then(|x| x.as_str()).unwrap_or("unknown").to_string();
            pid = v.get("pid").cloned().unwrap_or(Value::Null);
            active = v.get("active_agents").cloned().unwrap_or(Value::Null);
            updated = v.get("updated_at").cloned().unwrap_or(Value::Null);
        }
    }
    let mut listening = false;
    let mut cmd = Command::new("netstat");
    cmd.args(["-ano", "-p", "tcp"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if let Ok(out) = cmd.output() {
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let p: Vec<&str> = line.split_whitespace().collect();
            if p.len() >= 4 && p[1].ends_with(":19121") && p[3].eq_ignore_ascii_case("LISTENING") {
                listening = true;
            }
        }
    }
    if state == "running" && !listening {
        state = "not listening".into();
    }
    json!({"state": state, "pid": pid, "active_agents": active, "updated_at": updated, "port_listening": listening})
}

fn desktop_sessions(db: &Connection) -> Vec<Value> {
    session_list(db, false)
}

// Only known conversation sources are exposed. Unknown and internal sources stay excluded.
const CONVERSATION_SOURCES: &[&str] = &[
    "local", "desktop", "tui", "gui", "oneshot", "tool", "subagent",
    "cli", "acp", "omher", "kanban", "bot_room", "api_server",
    "slack", "discord", "telegram", "whatsapp", "whatsapp_cloud", "signal", "matrix",
    "mattermost", "email", "sms", "bluebubbles", "google_chat", "irc", "line", "teams",
    "simplex", "feishu", "dingtalk", "wecom", "wechat", "qqbot", "imessage", "zulip",
    "a2a", "buzz", "ntfy", "photon", "raft", "relay",
];

fn session_sources_sql(fresh_all: bool) -> String {
    const DESKTOP_SOURCES: &[&str] = &["local", "desktop", "tui", "gui"];
    let sources = if fresh_all { CONVERSATION_SOURCES } else { DESKTOP_SOURCES };
    sources.iter().map(|source| format!("'{}'", source)).collect::<Vec<_>>().join(",")
}

/// fresh_all=true lists every Fresh chat: Desktop, CLI, messenger, worker (oneshot/tool) and subagent sessions.
fn session_list(db: &Connection, fresh_all: bool) -> Vec<Value> {
    let sc = columns(db, "sessions");
    if sc.is_empty() {
        return vec![];
    }
    let hidden = if sc.contains("hidden") { "and coalesce(s.hidden,0)=0" } else { "" };
    let title_col = if sc.contains("title") { "s.title" } else { "NULL" };
    let last_act = if sc.contains("last_activity_at") { "s.last_activity_at" } else { "NULL" };
    let mcount = if sc.contains("message_count") { "s.message_count" } else { "0" };
    let order = if sc.contains("last_activity_at") { "coalesce(s.last_activity_at, s.started_at)" } else { "s.started_at" };
    let sql = format!(
        "select s.id, s.source, {title_col}, s.started_at, {last_act}, coalesce(s.model,''), {mcount} from sessions s \
         where s.source in ({sources}) {hidden} order by {order} desc limit {limit}",
        sources = session_sources_sql(fresh_all),
        limit = if fresh_all { 600 } else { 120 });
    let mut out = vec![];
    let Ok(mut st) = db.prepare(&sql) else { return out };
    let rows: Vec<(String, String, String, Option<f64>, Option<f64>, String, Option<f64>)> = st
        .query_map([], |r| Ok((text(r, 0), text(r, 1), text(r, 2), num(r, 3), num(r, 4), text(r, 5), num(r, 6))))
        .map(|it| it.flatten().collect())
        .unwrap_or_default();
    for (id, source, title, started, last_act, model, mcount) in rows {
        let last: Option<(String, Option<f64>)> = db
            .query_row(
                "select content, timestamp from messages where session_id=?1 and role in ('user','assistant') and content is not null and content <> '' order by timestamp desc, id desc limit 1",
                [&id],
                |r| Ok((text(r, 0), num(r, 1))),
            )
            .ok();
        let mut t = title;
        if t.is_empty() {
            let first: Option<String> = db
                .query_row(
                    "select content from messages where session_id=?1 and role='user' and content <> '' order by timestamp asc, id asc limit 1",
                    [&id],
                    |r| Ok(text(r, 0)),
                )
                .ok();
            t = match first {
                Some(f) => clip(&one_line(&f), 80),
                None => id.chars().take(24).collect(),
            };
        }
        let kids: i64 = db.query_row("select count(*) from sessions where parent_session_id=?1", [&id], |r| r.get(0)).unwrap_or(0);
        let last_ts = last.as_ref().and_then(|l| l.1);
        let updated = last_ts.or(last_act).or(started);
        out.push(json!({
            "id": id, "source": source, "title": clip(&t, 120),
            "preview": last.as_ref().map(|l| clip(&one_line(&l.0), 220)).unwrap_or_default(),
            "updated": updated, "started_at": started, "model": model,
            "messages": mcount, "children": kids,
        }));
    }
    out
}

fn origin_session(origin: &str) -> String {
    if let Some(pos) = origin.rfind("local-") {
        let tail = &origin[pos..];
        if tail.len() > 6 && tail[6..].chars().all(|c| c.is_ascii_hexdigit()) {
            return tail.to_string();
        }
    }
    origin.to_string()
}

fn delegations(db: &Connection) -> Vec<Value> {
    if columns(db, "async_delegations").is_empty() {
        return vec![];
    }
    let mut out = vec![];
    let Ok(mut st) = db.prepare("select delegation_id, origin_session, state, dispatched_at, completed_at, delivery_state, task_json, result_json from async_delegations order by dispatched_at desc limit 200") else { return out };
    let rows: Vec<(String, String, String, Option<f64>, Option<f64>, String, String, String)> = st
        .query_map([], |r| Ok((text(r, 0), text(r, 1), text(r, 2), num(r, 3), num(r, 4), text(r, 5), text(r, 6), text(r, 7))))
        .map(|it| it.flatten().collect())
        .unwrap_or_default();
    for (id, origin, state, dispatched, completed, delivery, task, result) in rows {
        let task = serde_json::from_str::<Value>(&task).unwrap_or(Value::Null);
        let mut goals: Vec<String> = vec![];
        if let Some(arr) = task.get("goals").and_then(|g| g.as_array()) {
            goals = arr.iter().filter_map(|g| g.as_str().map(|s| s.to_string())).collect();
        } else if let Some(g) = task.get("goal").and_then(|g| g.as_str()) {
            goals.push(g.to_string());
        }
        let res = serde_json::from_str::<Value>(&result).unwrap_or(Value::Null);
        let mut sums = vec![];
        if let Some(arr) = res.get("results").and_then(|g| g.as_array()) {
            for r in arr {
                if let Some(s) = r.get("summary") {
                    match s {
                        Value::String(s) => sums.push(clip(s, 600)),
                        Value::Null => {}
                        other => sums.push(clip(&other.to_string(), 600)),
                    }
                }
            }
        }
        out.push(json!({
            "id": id, "state": state, "origin_session": origin_session(&origin),
            "goal": clip(&goals.join("; "), 300), "summary": clip(&sums.join(" | "), 1200),
            "dispatched_at": dispatched, "completed_at": completed, "delivery_state": delivery,
        }));
    }
    out
}

fn subagents(db: &Connection) -> Vec<Value> {
    if columns(db, "resumable_subagents").is_empty() {
        return vec![];
    }
    let mut out = vec![];
    let Ok(mut st) = db.prepare("select subagent_id, state, stop_cause, record_json, created_at, updated_at from resumable_subagents order by updated_at desc limit 200") else { return out };
    let rows: Vec<(String, String, String, String, Option<f64>, Option<f64>)> = st
        .query_map([], |r| Ok((text(r, 0), text(r, 1), text(r, 2), text(r, 3), num(r, 4), num(r, 5))))
        .map(|it| it.flatten().collect())
        .unwrap_or_default();
    for (id, state, stop, rec, created, updated) in rows {
        let rec = serde_json::from_str::<Value>(&rec).unwrap_or(Value::Null);
        out.push(json!({
            "id": id, "state": state, "goal": clip(rec.get("goal").and_then(|g| g.as_str()).unwrap_or(""), 300),
            "delegation_id": rec.get("delegation_id").and_then(|g| g.as_str()).unwrap_or(""),
            "created_at": created, "updated_at": updated, "stop_cause": stop,
        }));
    }
    out
}

fn boards(home: &Path) -> Vec<Value> {
    let mut found: Vec<(String, PathBuf)> = vec![];
    if home.join("kanban.db").exists() {
        found.push(("default".into(), home.join("kanban.db")));
    }
    if let Ok(rd) = fs::read_dir(home.join("kanban").join("boards")) {
        let mut dirs: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        dirs.sort();
        for d in dirs {
            if d.join("kanban.db").exists() {
                found.push((d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), d.join("kanban.db")));
            }
        }
    }
    let mut out = vec![];
    for (name, path) in found {
        let mut tasks = vec![];
        if let Ok(db) = open_ro(&path) {
            let tc = columns(&db, "tasks");
            if !tc.is_empty() {
                let order = if tc.contains("created_at") { "created_at" } else { "rowid" };
                let col = |c: &str| if tc.contains(c) { c.to_string() } else { "NULL".to_string() };
                let sql = format!("select id, title, status, {}, {}, {} from tasks order by {} desc limit 200", col("assignee"), col("body"), col("created_at"), order);
                if let Ok(mut st) = db.prepare(&sql) {
                    if let Ok(it) = st.query_map([], |r| Ok(json!({
                        "id": text(r, 0), "title": clip(&text(r, 1), 200), "status": text(r, 2),
                        "assignee": text(r, 3), "body": clip(&text(r, 4), 600), "created_at": num(r, 5),
                    }))) {
                        tasks = it.flatten().collect();
                    }
                }
            }
        }
        out.push(json!({"name": name, "tasks": tasks}));
    }
    out
}


/// Old live Hermes (:9120) chats, read strictly read-only from C:\hermes\home\state.db.
/// Only user-facing chats (local/gui/cli/slack/desktop/tui), including the hidden "Bot Chat".
fn live_db_path() -> PathBuf {
    if let Ok(p) = env::var("OMH_FLEET_LIVE_DB") {
        return PathBuf::from(p);
    }
    PathBuf::from(r"C:\hermes\home\state.db")
}

fn live_sessions() -> Vec<Value> {
    let path = live_db_path();
    if !path.exists() {
        return vec![];
    }
    let Ok(db) = open_ro(&path) else { return vec![] };
    let sc = columns(&db, "sessions");
    if sc.is_empty() {
        return vec![];
    }
    let title_col = if sc.contains("title") { "s.title" } else { "NULL" };
    let last_act = if sc.contains("last_activity_at") { "s.last_activity_at" } else { "NULL" };
    let mcount = if sc.contains("message_count") { "s.message_count" } else { "0" };
    let hidden = if sc.contains("hidden") { "coalesce(s.hidden,0)" } else { "0" };
    let order = if sc.contains("last_activity_at") { "coalesce(s.last_activity_at, s.started_at)" } else { "s.started_at" };
    let sql = format!(
        "select s.id, s.source, {title_col}, s.started_at, {last_act}, coalesce(s.model,''), {mcount}, {hidden} from sessions s \
         where s.source in ('local','desktop','tui','gui','cli','slack') and (coalesce({mcount},0) > 0 or {title_col} = 'Bot Chat') \
         order by {order} desc limit 400");
    let mut out = vec![];
    let Ok(mut st) = db.prepare(&sql) else { return out };
    let rows: Vec<(String, String, String, Option<f64>, Option<f64>, String, Option<f64>, Option<f64>)> = st
        .query_map([], |r| Ok((text(r, 0), text(r, 1), text(r, 2), num(r, 3), num(r, 4), text(r, 5), num(r, 6), num(r, 7))))
        .map(|it| it.flatten().collect())
        .unwrap_or_default();
    for (id, source, title, started, last_act, model, mcount, hid) in rows {
        let last: Option<(String, Option<f64>)> = db
            .query_row(
                "select content, timestamp from messages where session_id=?1 and role in ('user','assistant') and content is not null and content <> '' order by timestamp desc, id desc limit 1",
                [&id],
                |r| Ok((text(r, 0), num(r, 1))),
            )
            .ok();
        let mut t = title;
        if t.is_empty() {
            let first: Option<String> = db
                .query_row(
                    "select content from messages where session_id=?1 and role='user' and content <> '' order by timestamp asc, id asc limit 1",
                    [&id],
                    |r| Ok(text(r, 0)),
                )
                .ok();
            t = match first {
                Some(f) => clip(&one_line(&f), 80),
                None => id.chars().take(24).collect(),
            };
        }
        let updated = last.as_ref().and_then(|l| l.1).or(last_act).or(started);
        out.push(json!({
            "id": id, "source": source, "title": clip(&t, 120),
            "preview": last.as_ref().map(|l| clip(&one_line(&l.0), 220)).unwrap_or_default(),
            "updated": updated, "started_at": started, "model": model,
            "messages": mcount, "hidden": hid.unwrap_or(0.0) != 0.0,
        }));
    }
    out
}

const PAGE: usize = 60;

fn cursor(n: usize) -> String {
    format!("{:024x}", n)
}

/// Page a full ascending transcript. The before cursor is the start index of the previous page;
/// without it the newest page is returned.
fn paginate(msgs: Vec<Value>, before: Option<&str>) -> Value {
    let len = msgs.len();
    let end = match before.and_then(|b| usize::from_str_radix(b, 16).ok()) {
        Some(e) => e.min(len),
        None => len,
    };
    let start = end.saturating_sub(PAGE);
    let next = if start > 0 { Value::String(cursor(start)) } else { Value::Null };
    json!({"messages": msgs[start..end].to_vec(), "before": next, "total": len})
}

fn session_transcript(db: &Connection, key: &str) -> Vec<Value> {
    let mut msgs: Vec<Value> = vec![];
    if let Ok(mut st) = db.prepare("select id, role, content, tool_name, timestamp from messages where session_id=?1 order by timestamp asc, id asc") {
        if let Ok(it) = st.query_map([key], |r| Ok((text(r, 0), text(r, 1), text(r, 2), text(r, 3), num(r, 4)))) {
            for (id, role, content, tool, ts) in it.flatten() {
                let mut t = content;
                if role == "tool" {
                    t = format!("[{}] {}", if tool.is_empty() { "tool".to_string() } else { tool }, t);
                }
                if t.is_empty() {
                    continue;
                }
                let rr = if role == "user" || role == "assistant" { role.clone() } else { "assistant".to_string() };
                msgs.push(msg(id, &rr, &role, &t, ts));
            }
        }
    }
    msgs
}

// Official DeepSeek-V4.1-Flash-1214 API prices (USD per 1M tokens):
// https://api-docs.deepseek.com/quick_start/pricing
// Off-peak: 0.15 input, 0.003 cache hit, 0.60 output. Peak is 2x.
// Reasoning tokens are included in output_tokens; input_tokens is uncached.
fn estimate_deepseek_v41_flash_usd(model: &str, input: i64, output: i64, cache_read: i64) -> Option<f64> {
    let m = model.trim().to_ascii_lowercase();
    let is_flash = matches!(
        m.as_str(),
        "deepseek-v4.1-flash-1214"
            | "deepseek/deepseek-v4.1-flash-1214"
            | "deepseek-flash"
            | "deepseek/deepseek-flash"
    );
    if !is_flash || (input <= 0 && output <= 0 && cache_read <= 0) {
        return None;
    }
    let usd = (input.max(0) as f64 * 0.15
        + cache_read.max(0) as f64 * 0.003
        + output.max(0) as f64 * 0.60)
        / 1_000_000.0;
    if usd.is_finite() && usd >= 0.0 { Some(usd) } else { None }
}

// Published Chinese holiday ranges, inclusive (YYYYMMDD), China time UTC+8.
// Sources: https://www.gov.cn announcements for 2026 and 2027.
const DEEPSEEK_CHINA_HOLIDAYS: &[(i64, i64)] = &[
    (20270101, 20270103),
    (20270205, 20270213),
    (20270403, 20270405),
    (20270501, 20270505),
    (20270609, 20270609),
    (20270915, 20270915),
    (20271001, 20271007),
];

fn deepseek_civil_date(days: i64) -> i64 {
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    y * 10000 + m * 100 + d
}

fn deepseek_is_peak(ts: f64) -> bool {
    let secs = ts.floor() as i64;
    let day = secs.div_euclid(86400);
    let weekday = (day + 3).rem_euclid(7); // Monday = 0; 1970-01-01 was Thursday
    let hour = secs.rem_euclid(86400) / 3600;
    let china_date = deepseek_civil_date((secs + 8 * 3600).div_euclid(86400));
    weekday < 5
        && ((1..4).contains(&hour) || (6..10).contains(&hour))
        && !DEEPSEEK_CHINA_HOLIDAYS.iter().any(|&(a, b)| china_date >= a && china_date <= b)
}

// state.db stores per-session aggregates, not per-call token counts.
// Rows entirely within one rate period are exact for the recorded timestamps.
// For rows crossing a boundary, split by that session's assistant-message
// timestamps, falling back to elapsed time if no such messages exist.
fn deepseek_peak_fraction(db: &Connection, session: &str, first: Option<f64>, last: Option<f64>) -> f64 {
    let (start, end) = match (first, last) {
        (Some(a), Some(b)) => (a.min(b), a.max(b)),
        (Some(a), None) | (None, Some(a)) => (a, a),
        (None, None) => return 0.0,
    };
    let initial = deepseek_is_peak(start);
    let mut peak_time = 0.0;
    let mut t = start;
    let mut mixed = deepseek_is_peak(end) != initial;
    let mut steps = 0;
    while t < end && steps < 24 * 366 {
        let next = (((t / 3600.0).floor() + 1.0) * 3600.0).min(end);
        let p = deepseek_is_peak(t);
        if p { peak_time += next - t; }
        if p != initial { mixed = true; }
        t = next;
        steps += 1;
    }
    if !mixed { return if initial { 1.0 } else { 0.0 }; }
    let mcols = columns(db, "messages");
    if ["session_id", "role", "timestamp"].iter().all(|c| mcols.contains(*c)) {
        if let Ok(mut st) = db.prepare(
            "SELECT timestamp FROM messages WHERE session_id = ?1 AND role = 'assistant' AND timestamp >= ?2 AND timestamp <= ?3"
        ) {
            if let Ok(iter) = st.query_map(rusqlite::params![session, start, end], |r| Ok(num(r, 0))) {
                let mut total = 0usize;
                let mut peak = 0usize;
                for ts in iter.flatten().flatten() {
                    total += 1;
                    if deepseek_is_peak(ts) { peak += 1; }
                }
                if total > 0 { return peak as f64 / total as f64; }
            }
        }
    }
    if end > t {
        // Unusually long interval: keep the rows bounded by scanning days only above.
        return peak_time / (t - start).max(1.0);
    }
    if end > start { peak_time / (end - start) } else if initial { 1.0 } else { 0.0 }
}

fn usage_rows_from_db(db: &Connection, profile: &str) -> Vec<Value> {
    let cols = columns(db, "session_model_usage");
    if cols.is_empty() {
        return Vec::new();
    }
    let cost_expr = |kind: &str| -> String {
        let field = format!("{}_cost_usd", kind);
        if !cols.contains(&field) {
            return "NULL".into();
        }
        let status = if cols.contains("cost_status") {
            format!(" OR cost_status = '{}'", kind)
        } else {
            String::new()
        };
        format!("SUM(CASE WHEN {} > 0{} THEN {} END)", field, status, field)
    };
    let session = if cols.contains("session_id") { "session_id" } else { "''" };
    let sql = format!(
        "SELECT model, billing_provider, COALESCE(SUM(api_call_count), 0), \
                COALESCE(SUM(input_tokens), 0), COALESCE(SUM(output_tokens), 0), \
                COALESCE(SUM(cache_read_tokens), 0), COALESCE(SUM(cache_write_tokens), 0), \
                COALESCE(SUM(reasoning_tokens), 0), {}, {}, MIN(first_seen), MAX(last_seen), {} \
         FROM session_model_usage GROUP BY model, billing_provider, {}, first_seen, last_seen",
        cost_expr("actual"),
        cost_expr("estimated"),
        session,
        session,
    );
    let Ok(mut stmt) = db.prepare(&sql) else { return Vec::new() };

    let Ok(iter) = stmt.query_map([], |r| {
        let model = clip(&text(r, 0), 256);
        let provider = clip(&text(r, 1), 256);
        let cnt = |idx: usize| -> i64 { r.get::<_, i64>(idx).unwrap_or(0).max(0) };
        let opt_num = |idx: usize| -> Value {
            match num(r, idx) {
                Some(v) if v.is_finite() && v >= 0.0 => json!(v),
                _ => Value::Null,
            }
        };
        let input_tok = cnt(3);
        let output_tok = cnt(4);
        let cache_read_tok = cnt(5);
        let estimated = match estimate_deepseek_v41_flash_usd(&model, input_tok, output_tok, cache_read_tok) {
            Some(v) => {
                let clean = |i: usize| num(r, i).filter(|v| v.is_finite() && *v >= 0.0);
                // Boss specified that RouterPlus always charges the peak rate.
                let peak = if provider.trim().eq_ignore_ascii_case("custom:routerplus") {
                    1.0
                } else {
                    deepseek_peak_fraction(db, &text(r, 12), clean(10), clean(11))
                };
                json!(v * (1.0 + peak))
            }
            None => opt_num(9),
        };
        Ok(json!({
            "profile": profile,
            "model": if model.is_empty() { "unknown".to_string() } else { model },
            "provider": provider,
            "calls": cnt(2),
            "input": input_tok,
            "output": output_tok,
            "cacheRead": cache_read_tok,
            "cacheWrite": cnt(6),
            "reasoning": cnt(7),
            "actual": opt_num(8),
            "estimated": estimated,
            "first": opt_num(10),
            "last": opt_num(11),
        }))
    }) else { return Vec::new() };
    // Recombine the per-session rows into the existing model/provider rows.
    let mut merged: Vec<Value> = Vec::new();
    let mut index: HashMap<(String, String), usize> = HashMap::new();
    for row in iter.flatten() {
        let key = (row["model"].as_str().unwrap_or("").to_string(), row["provider"].as_str().unwrap_or("").to_string());
        if let Some(&i) = index.get(&key) {
            let m = &mut merged[i];
            for k in ["calls", "input", "output", "cacheRead", "cacheWrite", "reasoning"] {
                m[k] = json!(m[k].as_i64().unwrap_or(0) + row[k].as_i64().unwrap_or(0));
            }
            for k in ["actual", "estimated"] {
                if let Some(v) = row[k].as_f64() {
                    m[k] = json!(m[k].as_f64().unwrap_or(0.0) + v);
                }
            }
            if let Some(v) = row["first"].as_f64() {
                m["first"] = json!(m["first"].as_f64().map_or(v, |old| old.min(v)));
            }
            if let Some(v) = row["last"].as_f64() {
                m["last"] = json!(m["last"].as_f64().map_or(v, |old| old.max(v)));
            }
        } else {
            index.insert(key, merged.len());
            merged.push(row);
        }
    }
    merged
}


fn usage(cfg: &Cfg) -> Value {
    let mut rows: Vec<Value> = Vec::new();
    let mut issues: i64 = 0;
    let mut db_paths: Vec<PathBuf> = vec![cfg.home.join("state.db")];
    let profiles_dir = cfg.home.join("profiles");
    if let Ok(entries) = fs::read_dir(&profiles_dir) {
        let mut extra: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path().join("state.db"))
            .filter(|p| p.is_file())
            .collect();
        extra.sort();
        db_paths.extend(extra);
    }
    for path in db_paths {
        if !path.is_file() {
            continue;
        }
        match open_ro(&path) {
            Ok(db) => rows.extend(usage_rows_from_db(&db, &cfg.name)),
            Err(_) => issues += 1,
        }
    }
    rows.sort_by(|a, b| {
        let la = a.get("last").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let lb = b.get("last").and_then(|v| v.as_f64()).unwrap_or(0.0);
        lb.partial_cmp(&la).unwrap_or(std::cmp::Ordering::Equal)
    });
    json!({ "rows": rows, "issues": issues })
}

fn snapshot(cfg: &Cfg) -> Value {
    let mut data = json!({"name": cfg.name, "time": now(), "gateway": gateway_status(&cfg.home)});
    match open_ro(&cfg.home.join("state.db")) {
        Ok(db) => {
            data["sessions"] = json!(desktop_sessions(&db));
            data["fresh_sessions"] = json!(session_list(&db, true));
            data["live_sessions"] = json!(live_sessions());
            data["delegations"] = json!(delegations(&db));
            data["subagents"] = json!(subagents(&db));
        }
        Err(e) => {
            data["error"] = json!(format!("state.db: {}", e));
            data["sessions"] = json!([]);
            data["delegations"] = json!([]);
            data["subagents"] = json!([]);
        }
    }
    data["boards"] = json!(boards(&cfg.home));
    data
}

fn msg(id: String, role: &str, author: &str, text: &str, at: Option<f64>) -> Value {
    json!({"id": id, "role": role, "author": author, "text": clip(text, MAX_TEXT), "at": at})
}

fn history(cfg: &Cfg, kind: &str, key: &str, before: Option<&str>) -> Option<Value> {
    if kind == "b" {
        for b in boards(&cfg.home) {
            if b["name"].as_str() == Some(key) {
                let mut msgs = vec![];
                if let Some(tasks) = b["tasks"].as_array() {
                    for (i, t) in tasks.iter().enumerate() {
                        let status = t["status"].as_str().unwrap_or("");
                        let assignee = t["assignee"].as_str().unwrap_or("");
                        let author = if assignee.is_empty() { status.to_string() } else { format!("{} · {}", status, assignee) };
                        let body = t["body"].as_str().unwrap_or("");
                        let title = t["title"].as_str().unwrap_or("");
                        let text = if body.is_empty() { title.to_string() } else { format!("{}\n{}", title, body) };
                        msgs.push(msg(format!("{}-{}", key, i), "assistant", &author, &text, t["created_at"].as_f64()));
                    }
                }
                if msgs.is_empty() {
                    msgs.push(msg(format!("{}-empty", key), "assistant", "board", "No cards on this board.", Some(now())));
                }
                return Some(paginate(msgs, before));
            }
        }
        return None;
    }
    let db = open_ro(&cfg.home.join("state.db")).ok()?;
    match kind {
        "s" => {
            db.query_row("select id from sessions where id=?1", [key], |r| text_ok(r)).ok()?;
            let mut msgs = session_transcript(&db, key);
            for d in delegations(&db) {
                if d["origin_session"].as_str() == Some(key) {
                    let id = d["id"].as_str().unwrap_or("").to_string();
                    let t = format!("[{}] goal: {}\nresult: {}", d["state"].as_str().unwrap_or(""), d["goal"].as_str().unwrap_or(""), d["summary"].as_str().unwrap_or(""));
                    let at = d["completed_at"].as_f64().or(d["dispatched_at"].as_f64());
                    msgs.push(msg(format!("d{}", id), "assistant", &format!("subagent {}", id), &t, at));
                }
            }
            msgs.sort_by(|a, b| a["at"].as_f64().unwrap_or(0.0).partial_cmp(&b["at"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
            Some(paginate(msgs, before))
        }
        "l" => {
            let live = open_ro(&live_db_path()).ok()?;
            live.query_row("select id from sessions where id=?1", [key], |r| text_ok(r)).ok()?;
            Some(paginate(session_transcript(&live, key), before))
        }
        "d" => {
            for d in delegations(&db) {
                if d["id"].as_str() == Some(key) {
                    let disp = d["dispatched_at"].as_f64();
                    let done = d["completed_at"].as_f64().or(disp);
                    let summary = d["summary"].as_str().unwrap_or("");
                    return Some(json!({"messages": [
                        msg(format!("{}-0", key), "assistant", "goal", d["goal"].as_str().unwrap_or(""), disp),
                        msg(format!("{}-1", key), "assistant", "state", &format!("{} (delivery {}), parent chat {}", d["state"].as_str().unwrap_or(""), d["delivery_state"].as_str().unwrap_or(""), d["origin_session"].as_str().unwrap_or("")), disp),
                        msg(format!("{}-2", key), "assistant", "result", if summary.is_empty() { "(no result yet)" } else { summary }, done),
                    ]}));
                }
            }
            None
        }
        "a" => {
            for s in subagents(&db) {
                if s["id"].as_str() == Some(key) {
                    let stop = s["stop_cause"].as_str().unwrap_or("");
                    let state = format!("{}{}", s["state"].as_str().unwrap_or(""), if stop.is_empty() { String::new() } else { format!(" / {}", stop) });
                    return Some(json!({"messages": [
                        msg(format!("{}-g", key), "user", "goal", s["goal"].as_str().unwrap_or(""), s["created_at"].as_f64()),
                        msg(format!("{}-s", key), "assistant", "state", &state, s["updated_at"].as_f64()),
                    ]}));
                }
            }
            None
        }
        _ => None,
    }
}

fn text_ok(r: &rusqlite::Row) -> rusqlite::Result<String> {
    Ok(text(r, 0))
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn url_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = vec![];
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn handle(mut stream: TcpStream, cfg: Arc<Cfg>) {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(20)));
    log(&exe_dir(), &format!("conn from {:?}", stream.peer_addr().ok()));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() {
        return;
    }
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("").to_string();
    let mut auth = String::new();
    let mut content_length: usize = 0;
    let mut total = 0;
    loop {
        let mut h = String::new();
        match reader.read_line(&mut h) {
            Ok(0) => break,
            Ok(n) => {
                total += n;
                if total > 16384 {
                    break;
                }
                if h == "\r\n" || h == "\n" {
                    break;
                }
                if let Some((k, v)) = h.split_once(':') {
                    if k.trim().eq_ignore_ascii_case("authorization") {
                        auth = v.trim().to_string();
                    } else if k.trim().eq_ignore_ascii_case("content-length") {
                        content_length = v.trim().parse().unwrap_or(0);
                    }
                }
            }
            Err(_) => return,
        }
    }
    log(&exe_dir(), &format!("request {} {} auth_len={}", method, target, auth.len()));
    let (code, body) = if !ct_eq(auth.as_bytes(), format!("Bearer {}", cfg.token).as_bytes()) {
        (401, json!({"error": "unauthorized"}))
    } else if method == "POST" && (target == "/v1/dispatch" || target == "/v1/stop") {
        if content_length > 262144 {
            (413, json!({"error": "body too large"}))
        } else {
            let mut buf = vec![0u8; content_length];
            if content_length > 0 && reader.read_exact(&mut buf).is_err() {
                (400, json!({"error": "short body"}))
            } else {
                let body: Value = if buf.is_empty() { json!({}) } else { serde_json::from_slice(&buf).unwrap_or(Value::Null) };
                if !body.is_object() {
                    (400, json!({"error": "JSON object body required"}))
                } else if target == "/v1/dispatch" {
                    control::dispatch(&cfg, &body)
                } else {
                    control::stop(&cfg, &body)
                }
            }
        }
    } else if method != "GET" {
        (405, json!({"error": "method not allowed"}))
    } else {
        let (path, query) = target.split_once('?').unwrap_or((target.as_str(), ""));
        let mut q: HashMap<String, String> = HashMap::new();
        for kv in query.split('&') {
            if let Some((k, v)) = kv.split_once('=') {
                q.insert(k.to_string(), url_decode(v));
            }
        }
        match path {
            "/v1/snapshot" => (200, snapshot(&cfg)),
            "/v1/usage" => (200, usage(&cfg)),
            "/v1/health" => control::health(&cfg),
            "/v1/session" => {
                let sid = q.get("session_id").or_else(|| q.get("id")).cloned().unwrap_or_default();
                control::session_view(&cfg, &sid)
            }
            p if p.starts_with("/v1/session/") => {
                let sid = url_decode(&p["/v1/session/".len()..]);
                control::session_view(&cfg, &sid)
            }
            "/v1/history" => {
                let kind = q.get("kind").cloned().unwrap_or_default();
                let id = q.get("id").cloned().unwrap_or_default();
                let before = q.get("before").cloned();
                match history(&cfg, &kind, &id, before.as_deref()) {
                    Some(v) => (200, v),
                    None => (404, json!({"error": "unavailable"})),
                }
            }
            _ => (404, json!({"error": "not found"})),
        }
    };
    let bytes = serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec());
    let reason = match code { 200 => "OK", 400 => "Bad Request", 401 => "Unauthorized", 404 => "Not Found", 405 => "Method Not Allowed", 413 => "Payload Too Large", 500 => "Internal Server Error", 502 => "Bad Gateway", _ => "Error" };
    let head = format!("HTTP/1.1 {} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", code, reason, bytes.len());
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(&bytes);
    let _ = stream.flush();
}

fn main() {
    let dir = exe_dir();
    let name = fs::read_to_string(dir.join("name.txt")).map(|s| s.trim().to_string()).ok().filter(|s| !s.is_empty())
        .or_else(|| env::var("OMH_FLEET_NAME").ok())
        .or_else(|| env::var("COMPUTERNAME").ok())
        .unwrap_or_else(|| "NUC".into());
    let home = env::var("OMH_FLEET_HOME").map(PathBuf::from).unwrap_or_else(|_| {
        PathBuf::from(env::var("LOCALAPPDATA").unwrap_or_default()).join("OMH-Stock-702").join("hermes-home")
    });
    let token = fs::read_to_string(dir.join("token.txt")).map(|s| s.trim().to_string()).unwrap_or_default();
    if token.len() < 24 {
        log(&dir, "token missing or too short");
        return;
    }
    let port: u16 = env::var("OMH_FLEET_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(19130);
    // After a reboot the logon task can start before Tailscale has an IP; wait up to 10 minutes.
    let mut ip_opt = tailscale_ip();
    let mut waited = 0;
    while ip_opt.is_none() && waited < 120 {
        if waited == 0 {
            log(&dir, "no Tailscale 100.x IPv4 yet; waiting for Tailscale (up to 10 min)");
        }
        thread::sleep(std::time::Duration::from_secs(5));
        waited += 1;
        ip_opt = tailscale_ip();
    }
    let Some(ip) = ip_opt else {
        log(&dir, "no Tailscale 100.x IPv4 found after waiting; refusing to bind");
        return;
    };
    let listener = match TcpListener::bind((ip, port)) {
        Ok(l) => l,
        Err(e) => {
            log(&dir, &format!("bind {}:{} failed: {}", ip, port, e));
            return;
        }
    };
    log(&dir, &format!("listening on {}:{} home={} name={}", ip, port, home.display(), name));
    let cfg = Arc::new(Cfg { name, home, token, port });
    for stream in listener.incoming().flatten() {
        let cfg = cfg.clone();
        thread::spawn(move || handle(stream, cfg));
    }
}

#[cfg(test)]
mod session_filter_tests {
    use super::*;

    fn memory_db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "create table sessions (id text, source text, title text, started_at real,
                 last_activity_at real, model text, message_count integer, hidden integer);
             create table messages (id integer, session_id text, role text, content text, timestamp real);",
        ).unwrap();
        db
    }

    fn add(db: &Connection, id: &str, source: Option<&str>, hidden: i64) {
        db.execute(
            "insert into sessions values (?1, ?2, ?1, 1, 1, '', 1, ?3)",
            rusqlite::params![id, source, hidden],
        ).unwrap();
    }

    fn ids(db: &Connection, fresh_all: bool) -> HashSet<String> {
        session_list(db, fresh_all).iter()
            .map(|v| v["id"].as_str().unwrap().to_string())
            .collect()
    }

    #[test]
    fn fresh_sessions_include_cli_and_messaging_conversations() {
        let db = memory_db();
        let included = [
            "local", "desktop", "tui", "gui", "oneshot", "tool", "subagent",
            "cli", "slack", "telegram", "discord", "whatsapp", "email", "kanban",
        ];
        for source in included {
            add(&db, source, Some(source), 0);
        }
        for source in ["webhook", "msgraph_webhook", "internal", "system", "", "unknown"] {
            add(&db, &format!("excluded-{}", source), Some(source), 0);
        }
        add(&db, "null-source", None, 0);
        add(&db, "hidden-cli", Some("cli"), 1);
        add(&db, "hidden-slack", Some("slack"), 1);

        let expected: HashSet<String> = included.iter().map(|s| s.to_string()).collect();
        assert_eq!(ids(&db, true), expected);
    }

    #[test]
    fn desktop_session_list_keeps_its_original_filter() {
        let db = memory_db();
        for source in ["local", "desktop", "tui", "gui", "cli", "slack", "subagent"] {
            add(&db, source, Some(source), 0);
        }
        let expected: HashSet<String> = ["local", "desktop", "tui", "gui"]
            .iter().map(|s| s.to_string()).collect();
        assert_eq!(ids(&db, false), expected);
    }
}

#[cfg(test)]
mod usage_tests {
    use super::*;

    #[test]
    fn usage_rows_aggregates_session_model_usage() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "create table session_model_usage (
                session_id text, model text, billing_provider text,
                api_call_count integer, input_tokens integer, output_tokens integer,
                cache_read_tokens integer, cache_write_tokens integer, reasoning_tokens integer,
                actual_cost_usd real, estimated_cost_usd real, cost_status text,
                first_seen real, last_seen real
            );
            insert into session_model_usage values
                ('s1','deepseek/deepseek-v4.1-flash-1214','custom:openkodo',3,1000,200,500,0,50,0.0,0.01,'estimated',100.0,150.0),
                ('s2','deepseek/deepseek-v4.1-flash-1214','custom:openkodo',2,500,100,250,10,25,0.0,0.02,'estimated',120.0,200.0);"
        ).unwrap();
        let rows = usage_rows_from_db(&db, "nuc1");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["calls"], 5);
        assert_eq!(rows[0]["input"], 1500);
        assert_eq!(rows[0]["output"], 300);
        assert!(rows[0]["actual"].is_null());
        assert!((rows[0]["estimated"].as_f64().unwrap() - 0.00040725).abs() < 1e-9);
    }

    #[test]
    fn usage_rows_estimates_deepseek_v41_flash_when_db_cost_missing() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "create table session_model_usage (
                session_id text, model text, billing_provider text,
                api_call_count integer, input_tokens integer, output_tokens integer,
                cache_read_tokens integer, cache_write_tokens integer, reasoning_tokens integer,
                actual_cost_usd real, estimated_cost_usd real, cost_status text,
                first_seen real, last_seen real
            );
            insert into session_model_usage values
                ('s1','deepseek-v4.1-flash-1214','custom:openkodo',10,1000000,500000,2000000,0,100000,0.0,0.0,'unknown',100.0,200.0);"
        ).unwrap();
        let rows = usage_rows_from_db(&db, "nuc1");
        assert_eq!(rows.len(), 1);
        assert!(rows[0]["actual"].is_null());
        let est = rows[0]["estimated"].as_f64().unwrap();
        assert!((est - 0.456).abs() < 1e-9, "got {}", est);
    }

    #[test]
    fn usage_rows_handles_missing_table() {
        let db = Connection::open_in_memory().unwrap();
        assert!(usage_rows_from_db(&db, "nuc1").is_empty());
    }
}


#[cfg(test)]
mod deepseek_peak_tests {
    use super::*;

    #[test]
    fn peak_boundaries_weekends_and_holidays() {
        // 2026-12-30 Wednesday, 2027-01-01 Friday (Chinese holiday), 2027-01-02 Saturday.
        let wed = 1798588800.0;
        assert_eq!(deepseek_civil_date((wed as i64) / 86400), 20261230);
        for (h, expected) in [(0, false), (1, true), (3, true), (4, false), (5, false), (6, true), (9, true), (10, false), (23, false)] {
            assert_eq!(deepseek_is_peak(wed + h as f64 * 3600.0), expected, "hour {}", h);
        }
        assert!(!deepseek_is_peak(wed + 2.0 * 86400.0 + 3600.0));
        assert!(!deepseek_is_peak(wed + 3.0 * 86400.0 + 3600.0));
    }

    #[test]
    fn mixed_usage_rows_split_by_session_message_times() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "create table messages(session_id text, role text, timestamp real);
             insert into messages values ('s','assistant',1798588800),
                ('s','assistant',1798592400),('s','assistant',1798594200),('s','user',1798588900);"
        ).unwrap();
        let f = deepseek_peak_fraction(&db, "s", Some(1798588800.0), Some(1798596000.0));
        assert!((f - 2.0 / 3.0).abs() < 1e-9);
        let f = deepseek_peak_fraction(&db, "none", Some(1798588800.0), Some(1798596000.0));
        assert!((f - 0.5).abs() < 1e-9);
        assert_eq!(deepseek_peak_fraction(&db, "s", Some(1798592400.0), Some(1798592400.0)), 1.0);
    }
}
