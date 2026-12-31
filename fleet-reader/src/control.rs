//! Fleet control: authenticated dispatch / session / stop / health for SCAR's fleet-control CLI.
//! Talks to this PC's Fresh OMH 7.0.2 gateway through the same attach bridge OMH Desktop uses
//! (omh/tui/attach/gateway_attach.py over stdio JSON-RPC), so dispatched tasks are real Desktop
//! sessions (source local/tui) visible in OMH Desktop and SCAR's all-nucs view.
//! Reads state.db read-only. Never touches SOUL.md. Never logs tokens.

use super::*;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::sync::Mutex;
use std::time::{Duration, Instant};

static RUNS_LOCK: Mutex<()> = Mutex::new(());

fn local_appdata() -> PathBuf {
    PathBuf::from(env::var("LOCALAPPDATA").unwrap_or_default())
}

fn runs_path() -> PathBuf {
    exe_dir().join("fleet-control-runs.json")
}

fn load_runs() -> Vec<Value> {
    fs::read_to_string(runs_path()).ok().and_then(|s| serde_json::from_str::<Vec<Value>>(&s).ok()).unwrap_or_default()
}

fn save_runs(runs: &[Value]) {
    let keep = if runs.len() > 200 { &runs[runs.len() - 200..] } else { runs };
    let _ = fs::write(runs_path(), serde_json::to_vec_pretty(keep).unwrap_or_default());
}

fn valid_sid(s: &str) -> bool {
    !s.is_empty() && s.len() <= 128 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' || c == ':')
}

fn port_open(port: u16) -> bool {
    let addr: SocketAddr = format!("127.0.0.1:{}", port).parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(800)).is_ok()
}

struct Attach {
    child: Child,
    stdin: Option<ChildStdin>,
    rx: Receiver<String>,
    next_id: u64,
}

impl Attach {
    fn start() -> Result<Attach, String> {
        let la = local_appdata();
        let stock = la.join("OMH-Stock-702");
        let py = env::var("OMH_FLEET_PYTHON").map(PathBuf::from).unwrap_or_else(|_| stock.join("desktop-hermes-runtime").join("Scripts").join("python.exe"));
        let attach = stock.join("venv").join("Lib").join("site-packages").join("omh").join("tui").join("attach").join("gateway_attach.py");
        let src_root = env::var("HERMES_PYTHON_SRC_ROOT").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(r"C:\hermes\payload\hermes-agent"));
        if !py.exists() {
            return Err(format!("Hermes python not found at {}", py.display()));
        }
        if !attach.exists() {
            return Err(format!("OMH gateway attach bridge not found at {}", attach.display()));
        }
        let site = stock.join("venv").join("Lib").join("site-packages");
        let mut cmd = Command::new(&py);
        cmd.arg(&attach)
            .current_dir(&stock)
            .env("HERMES_HOME", stock.join("hermes-home"))
            .env("OMH_HOME", stock.join("omh-home"))
            .env("PYTHONPATH", format!("{};{}", site.display(), src_root.display()))
            .env("PYTHONIOENCODING", "utf-8")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = cmd.spawn().map_err(|e| format!("spawn attach bridge: {}", e))?;
        let stdin = Some(child.stdin.take().ok_or("no stdin")?);
        let stdout = child.stdout.take().ok_or("no stdout")?;
        let (tx, rx) = channel();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                match line {
                    Ok(l) => {
                        if tx.send(l).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });
        let a = Attach { child, stdin, rx, next_id: 1 };
        let deadline = Instant::now() + Duration::from_secs(40);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err("gateway attach bridge did not become ready".into());
            }
            match a.rx.recv_timeout(left) {
                Ok(line) => {
                    if let Ok(v) = serde_json::from_str::<Value>(&line) {
                        if v["params"]["type"].as_str() == Some("gateway.ready") {
                            return Ok(a);
                        }
                    }
                }
                Err(_) => return Err("gateway attach bridge closed before ready".into()),
            }
        }
    }

    fn call(&mut self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let frame = json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}).to_string();
        writeln!(self.stdin.as_mut().ok_or("bridge stdin closed")?, "{}", frame).map_err(|e| format!("write {}: {}", method, e))?;
        if let Some(s) = self.stdin.as_mut() {
            let _ = s.flush();
        }
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(format!("{} timed out", method));
            }
            match self.rx.recv_timeout(left) {
                Ok(line) => {
                    if let Ok(v) = serde_json::from_str::<Value>(&line) {
                        if v.get("id").and_then(|x| x.as_u64()) == Some(id) {
                            if let Some(err) = v.get("error") {
                                return Err(format!("{}: {}", method, err.get("message").and_then(|m| m.as_str()).unwrap_or("error")));
                            }
                            return Ok(v.get("result").cloned().unwrap_or(Value::Null));
                        }
                    }
                }
                Err(_) => return Err(format!("attach bridge closed during {}", method)),
            }
        }
    }

    fn close(mut self) {
        // Close stdin so the bridge exits; the gateway keeps running the submitted turn.
        drop(self.stdin.take());
        let child = &mut self.child;
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

impl Drop for Attach {
    fn drop(&mut self) {
        if let Ok(None) = self.child.try_wait() {
            let _ = self.child.kill();
        }
    }
}

struct Msg {
    id: i64,
    role: String,
    content: String,
    tool: String,
    ts: Option<f64>,
}

fn session_messages(db: &Connection, sid: &str, limit: usize) -> Vec<Msg> {
    let mut out = vec![];
    let Ok(mut st) = db.prepare(
        "select id, role, coalesce(content,''), coalesce(tool_name,''), timestamp from messages where session_id=?1 order by id desc limit ?2",
    ) else {
        return out;
    };
    if let Ok(rows) = st.query_map(rusqlite::params![sid, limit as i64], |r| {
        Ok(Msg { id: r.get::<_, i64>(0).unwrap_or(0), role: text(r, 1), content: text(r, 2), tool: text(r, 3), ts: num(r, 4) })
    }) {
        for m in rows.flatten() {
            out.push(m);
        }
    }
    out.reverse();
    out
}

fn session_row(db: &Connection, sid: &str) -> Option<Value> {
    db.query_row(
        "select id, source, coalesce(title,''), started_at, last_activity_at, coalesce(model,''), coalesce(message_count,0), ended_at, coalesce(end_reason,'') from sessions where id=?1",
        [sid],
        |r| {
            Ok(json!({
                "id": text(r, 0), "source": text(r, 1), "title": text(r, 2), "started_at": num(r, 3),
                "last_activity_at": num(r, 4), "model": text(r, 5), "message_count": num(r, 6),
                "ended_at": num(r, 7), "end_reason": text(r, 8),
            }))
        },
    )
    .ok()
}

/// Latest turn state: (state, reply, last_user_id)
fn turn_state(msgs: &[Msg]) -> (String, String) {
    let Some(last_user) = msgs.iter().rposition(|m| m.role == "user") else {
        return ("idle".into(), String::new());
    };
    let after = &msgs[last_user + 1..];
    let reply = after.iter().rev().find(|m| m.role == "assistant" && !m.content.trim().is_empty());
    match reply {
        Some(r) => ("done".into(), r.content.clone()),
        None => ("running".into(), String::new()),
    }
}

fn children(db: &Connection, sid: &str) -> Vec<Value> {
    let mut out = vec![];
    let Ok(mut st) = db.prepare("select id, source, coalesce(title,''), started_at, coalesce(message_count,0) from sessions where parent_session_id=?1 order by started_at desc limit 30") else {
        return out;
    };
    if let Ok(rows) = st.query_map([sid], |r| {
        Ok(json!({"id": text(r, 0), "source": text(r, 1), "title": text(r, 2), "started_at": num(r, 3), "messages": num(r, 4)}))
    }) {
        for v in rows.flatten() {
            out.push(v);
        }
    }
    out
}

pub fn session_view(cfg: &Cfg, sid: &str) -> (u16, Value) {
    if !valid_sid(sid) {
        return (400, json!({"error": "invalid session_id"}));
    }
    let Ok(db) = open_ro(&cfg.home.join("state.db")) else {
        return (500, json!({"error": "state.db unavailable"}));
    };
    let Some(row) = session_row(&db, sid) else {
        return (404, json!({"error": "session not found", "session_id": sid}));
    };
    let msgs = session_messages(&db, sid, 60);
    let (state, reply) = turn_state(&msgs);
    let list: Vec<Value> = msgs
        .iter()
        .filter(|m| m.role == "user" || m.role == "assistant" || m.role == "tool")
        .map(|m| json!({"id": m.id, "role": m.role, "tool": m.tool, "text": clip(&m.content, 4000), "at": m.ts}))
        .collect();
    let tracked = load_runs().iter().rev().find(|r| r["session_id"].as_str() == Some(sid)).cloned();
    let stopped = tracked.as_ref().and_then(|t| t["stopped_at"].as_f64()).is_some();
    (
        200,
        json!({
            "machine": cfg.name,
            "session_id": sid,
            "session": row,
            "state": if stopped && state == "running" { "stopped".to_string() } else { state },
            "reply": clip(&reply, 12000),
            "messages": list,
            "subagents": children(&db, sid),
            "tracked": tracked,
        }),
    )
}

fn max_msg_id(db: &Connection, sid: &str) -> i64 {
    db.query_row("select coalesce(max(id),0) from messages where session_id=?1", [sid], |r| r.get(0)).unwrap_or(0)
}

pub fn dispatch(cfg: &Cfg, body: &Value) -> (u16, Value) {
    let prompt = body.get("prompt").and_then(|p| p.as_str()).unwrap_or("").trim().to_string();
    if prompt.is_empty() || prompt.len() > 60000 {
        return (400, json!({"error": "prompt required (1..60000 bytes)"}));
    }
    let want_sid = body.get("session_id").and_then(|s| s.as_str()).unwrap_or("").trim().to_string();
    if !want_sid.is_empty() && !valid_sid(&want_sid) {
        return (400, json!({"error": "invalid session_id"}));
    }
    let title = body.get("title").and_then(|s| s.as_str()).map(|s| clip(s.trim(), 100)).filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("SCAR fleet: {}", clip(&one_line(&prompt), 60)));
    let wait = body.get("wait").and_then(|w| w.as_bool()).unwrap_or(false);
    let timeout = body.get("timeout_s").and_then(|t| t.as_u64()).unwrap_or(240).clamp(5, 900);

    let before_max = if want_sid.is_empty() {
        0
    } else {
        open_ro(&cfg.home.join("state.db")).map(|db| max_msg_id(&db, &want_sid)).unwrap_or(0)
    };

    let mut a = match Attach::start() {
        Ok(a) => a,
        Err(e) => return (502, json!({"error": e})),
    };
    let sid = if want_sid.is_empty() {
        match a.call("session.create", json!({"title": title}), Duration::from_secs(60)) {
            Ok(r) => r.get("stored_session_id").or_else(|| r.get("session_id")).and_then(|s| s.as_str()).unwrap_or("").to_string(),
            Err(e) => {
                a.close();
                return (502, json!({"error": e}));
            }
        }
    } else {
        match a.call("session.resume", json!({"session_id": want_sid}), Duration::from_secs(60)) {
            Ok(_) => want_sid.clone(),
            Err(e) => {
                a.close();
                return (502, json!({"error": e, "session_id": want_sid}));
            }
        }
    };
    if sid.is_empty() {
        a.close();
        return (502, json!({"error": "gateway returned no session_id"}));
    }
    let submit = a.call("prompt.submit", json!({"session_id": sid, "text": prompt}), Duration::from_secs(60));
    a.close();
    let submit = match submit {
        Ok(v) => v,
        Err(e) => return (502, json!({"error": e, "session_id": sid})),
    };
    let run_id = submit.get("admission_id").and_then(|s| s.as_str()).unwrap_or("").to_string();
    let status = submit.get("status").and_then(|s| s.as_str()).unwrap_or("").to_string();
    {
        let _g = RUNS_LOCK.lock();
        let mut runs = load_runs();
        runs.push(json!({"session_id": sid, "run_id": run_id, "title": title, "dispatched_at": now(), "continued": !want_sid.is_empty(), "before_max": before_max}));
        save_runs(&runs);
    }
    log(&exe_dir(), &format!("control dispatch session={} run={} wait={}", sid, run_id, wait));

    let mut state = "running".to_string();
    let mut reply = String::new();
    if wait {
        let deadline = Instant::now() + Duration::from_secs(timeout);
        loop {
            thread::sleep(Duration::from_millis(1500));
            if let Ok(db) = open_ro(&cfg.home.join("state.db")) {
                let msgs: Vec<Msg> = session_messages(&db, &sid, 80).into_iter().filter(|m| m.id > before_max).collect();
                let (s, r) = turn_state(&msgs);
                if s == "done" {
                    state = s;
                    reply = r;
                    break;
                }
            }
            if Instant::now() > deadline {
                state = "timeout_still_running".into();
                break;
            }
        }
    }
    (
        200,
        json!({
            "ok": true, "machine": cfg.name, "session_id": sid, "run_id": run_id,
            "submit_status": status, "state": state, "reply": clip(&reply, 12000), "title": title,
        }),
    )
}

pub fn stop(cfg: &Cfg, body: &Value) -> (u16, Value) {
    let mut targets: Vec<String> = vec![];
    if let Some(s) = body.get("session_id").and_then(|s| s.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        if !valid_sid(&s) {
            return (400, json!({"error": "invalid session_id"}));
        }
        targets.push(s);
    } else {
        // No session given: stop every fleet-dispatched session whose latest turn is still running.
        let runs = load_runs();
        if let Ok(db) = open_ro(&cfg.home.join("state.db")) {
            let mut seen = std::collections::HashSet::new();
            for r in runs.iter().rev() {
                let Some(sid) = r["session_id"].as_str() else { continue };
                if !seen.insert(sid.to_string()) || r["stopped_at"].as_f64().is_some() {
                    continue;
                }
                let before = r["before_max"].as_i64().unwrap_or(0);
                let msgs: Vec<Msg> = session_messages(&db, sid, 80).into_iter().filter(|m| m.id > before).collect();
                if turn_state(&msgs).0 == "running" {
                    targets.push(sid.to_string());
                }
            }
        }
    }
    if targets.is_empty() {
        return (200, json!({"ok": true, "machine": cfg.name, "stopped": [], "note": "no running fleet-dispatched session"}));
    }
    let mut a = match Attach::start() {
        Ok(a) => a,
        Err(e) => return (502, json!({"error": e})),
    };
    let mut results = vec![];
    for sid in &targets {
        let res = match a.call("session.resume", json!({"session_id": sid}), Duration::from_secs(60)) {
            Ok(_) => a.call("session.interrupt", json!({"session_id": sid}), Duration::from_secs(30)),
            Err(e) => Err(e),
        };
        match res {
            Ok(v) => results.push(json!({"session_id": sid, "ok": true, "result": v})),
            Err(e) => results.push(json!({"session_id": sid, "ok": false, "error": e})),
        }
    }
    a.close();
    {
        let _g = RUNS_LOCK.lock();
        let mut runs = load_runs();
        for r in runs.iter_mut() {
            let sid = r["session_id"].as_str().unwrap_or("").to_string();
            if results.iter().any(|x| x["ok"].as_bool() == Some(true) && x["session_id"].as_str() == Some(sid.as_str())) {
                r["stopped_at"] = json!(now());
            }
        }
        save_runs(&runs);
    }
    log(&exe_dir(), &format!("control stop targets={}", targets.len()));
    (200, json!({"ok": true, "machine": cfg.name, "stopped": results}))
}


#[repr(C)]
#[derive(Default, Clone, Copy)]
struct FileTime {
    lo: u32,
    hi: u32,
}

#[repr(C)]
struct MemoryStatusEx {
    length: u32,
    memory_load: u32,
    total_phys: u64,
    avail_phys: u64,
    total_page: u64,
    avail_page: u64,
    total_virt: u64,
    avail_virt: u64,
    avail_ext: u64,
}

#[cfg(windows)]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetSystemTimes(idle: *mut FileTime, kernel: *mut FileTime, user: *mut FileTime) -> i32;
    fn GlobalMemoryStatusEx(buf: *mut MemoryStatusEx) -> i32;
}

fn ft(f: FileTime) -> u64 {
    ((f.hi as u64) << 32) | f.lo as u64
}

/// Cheap RAM/CPU sample (CPU averaged over ~250 ms). Windows only.
pub fn system_stats() -> Value {
    #[cfg(windows)]
    unsafe {
        let mut ms = MemoryStatusEx { length: std::mem::size_of::<MemoryStatusEx>() as u32, memory_load: 0, total_phys: 0, avail_phys: 0, total_page: 0, avail_page: 0, total_virt: 0, avail_virt: 0, avail_ext: 0 };
        let mem_ok = GlobalMemoryStatusEx(&mut ms) != 0;
        let (mut i1, mut k1, mut u1) = (FileTime::default(), FileTime::default(), FileTime::default());
        let (mut i2, mut k2, mut u2) = (FileTime::default(), FileTime::default(), FileTime::default());
        let a = GetSystemTimes(&mut i1, &mut k1, &mut u1) != 0;
        thread::sleep(Duration::from_millis(250));
        let b = GetSystemTimes(&mut i2, &mut k2, &mut u2) != 0;
        let cpu = if a && b {
            let idle = ft(i2).saturating_sub(ft(i1)) as f64;
            let total = (ft(k2).saturating_sub(ft(k1)) + ft(u2).saturating_sub(ft(u1))) as f64;
            if total > 0.0 { json!(((1.0 - idle / total) * 1000.0).round() / 10.0) } else { Value::Null }
        } else {
            Value::Null
        };
        let gb = |x: u64| (x as f64 / 1_073_741_824.0 * 100.0).round() / 100.0;
        return json!({
            "cpu_percent": cpu,
            "ram_total_gb": if mem_ok { json!(gb(ms.total_phys)) } else { Value::Null },
            "ram_used_gb": if mem_ok { json!(gb(ms.total_phys.saturating_sub(ms.avail_phys))) } else { Value::Null },
            "ram_used_percent": if mem_ok { json!(ms.memory_load) } else { Value::Null },
        });
    }
    #[cfg(not(windows))]
    {
        json!({})
    }
}

fn is_running_subagent(state: &str) -> bool {
    !matches!(state.to_lowercase().as_str(), "completed" | "done" | "failed" | "stopped" | "cancelled" | "canceled" | "error" | "interrupted" | "timeout")
}

/// Read-only overview of this PC's Fresh OMH activity.
pub fn overview(cfg: &Cfg) -> Value {
    let mut sessions_total = 0usize;
    let mut open_sessions = 0usize;
    let mut running_turns: Vec<Value> = vec![];
    let mut active_recent = 0usize;
    let mut latest: Option<f64> = None;
    let mut latest_title = String::new();
    let mut sub_running: Vec<Value> = vec![];
    let mut sub_total = 0usize;
    if let Ok(db) = open_ro(&cfg.home.join("state.db")) {
        let list = desktop_sessions(&db);
        sessions_total = list.len();
        let t = now();
        for s in &list {
            let sid = s["id"].as_str().unwrap_or("");
            let upd = s["updated"].as_f64();
            if let Some(u) = upd {
                if latest.map(|l| u > l).unwrap_or(true) {
                    latest = Some(u);
                    latest_title = s["title"].as_str().unwrap_or("").to_string();
                }
                if t - u < 900.0 {
                    active_recent += 1;
                }
            }
            let ended: Option<f64> = db.query_row("select ended_at from sessions where id=?1", [sid], |r| Ok(num(r, 0))).unwrap_or(None);
            if ended.is_none() {
                open_sessions += 1;
            }
            let msgs = session_messages(&db, sid, 40);
            if turn_state(&msgs).0 == "running" && upd.map(|u| t - u < 3600.0).unwrap_or(false) {
                running_turns.push(json!({"session_id": sid, "title": s["title"], "updated": upd}));
            }
        }
        let subs = subagents(&db);
        sub_total = subs.len();
        for s in subs {
            if is_running_subagent(s["state"].as_str().unwrap_or("")) {
                sub_running.push(json!({"id": s["id"], "state": s["state"], "goal": clip(s["goal"].as_str().unwrap_or(""), 120)}));
            }
        }
    }
    let mut kanban_counts = serde_json::Map::new();
    let mut kanban_running: Vec<Value> = vec![];
    for b in boards(&cfg.home) {
        for t in b["tasks"].as_array().cloned().unwrap_or_default() {
            let st = t["status"].as_str().unwrap_or("unknown").to_string();
            let n = kanban_counts.get(&st).and_then(|v| v.as_u64()).unwrap_or(0) + 1;
            kanban_counts.insert(st.clone(), json!(n));
            if matches!(st.as_str(), "running" | "in_progress" | "doing") {
                kanban_running.push(json!({"board": b["name"], "id": t["id"], "title": t["title"], "status": st}));
            }
        }
    }
    json!({
        "desktop_sessions": sessions_total,
        "open_sessions": open_sessions,
        "sessions_active_15m": active_recent,
        "running_turns": running_turns.len(),
        "running_turn_sessions": running_turns.into_iter().take(10).collect::<Vec<_>>(),
        "subagents_total": sub_total,
        "subagents_running": sub_running.len(),
        "running_subagents": sub_running.into_iter().take(10).collect::<Vec<_>>(),
        "kanban_by_status": kanban_counts,
        "kanban_running": kanban_running.into_iter().take(10).collect::<Vec<_>>(),
        "latest_activity_at": latest,
        "latest_activity_age_s": latest.map(|l| (now() - l).round()),
        "latest_activity_title": latest_title,
    })
}

pub fn health(cfg: &Cfg) -> (u16, Value) {
    let gw = gateway_status(&cfg.home);
    let runs = load_runs();
    let mut active = vec![];
    let mut recent = vec![];
    if let Ok(db) = open_ro(&cfg.home.join("state.db")) {
        let mut seen = std::collections::HashSet::new();
        for r in runs.iter().rev() {
            let Some(sid) = r["session_id"].as_str() else { continue };
            if !seen.insert(sid.to_string()) {
                continue;
            }
            let before = r["before_max"].as_i64().unwrap_or(0);
            let msgs: Vec<Msg> = session_messages(&db, sid, 80).into_iter().filter(|m| m.id > before).collect();
            let (mut st, reply) = turn_state(&msgs);
            if st == "running" && r["stopped_at"].as_f64().is_some() {
                st = "stopped".into();
            }
            if st == "running" {
                active.push(sid.to_string());
            }
            if recent.len() < 8 {
                recent.push(json!({"session_id": sid, "title": r["title"], "state": st, "dispatched_at": r["dispatched_at"], "reply": clip(&one_line(&reply), 200)}));
            }
        }
    }
    let la = local_appdata();
    let bridge = la.join("OMH-Stock-702").join("venv").join("Lib").join("site-packages").join("omh").join("tui").join("attach").join("gateway_attach.py").exists();
    (
        200,
        json!({
            "ok": true,
            "machine": cfg.name,
            "hostname": env::var("COMPUTERNAME").unwrap_or_default(),
            "reader": "omh-fleet-reader",
            "control": true,
            "version": "0.2.1",
            "gateway_19121_reachable": port_open(19121),
            "gateway": gw,
            "attach_bridge_present": bridge,
            "active_fleet_runs": active.len(),
            "active_sessions": active,
            "recent_fleet_runs": recent,
            "online": true,
            "overview": overview(cfg),
            "system": system_stats(),
            "time": now(),
        }),
    )
}
