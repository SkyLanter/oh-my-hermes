"""Live fleet workflow graph projection for OMH Desktop Gateway > Graph (Astra Rose design).

Read-only: queries each NUC's fleet-reader /v1/snapshot in parallel and shapes the
response for the Astra fleet constellation graph. Never writes to any machine or DB.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import re
import threading
import time

FLEET_MODEL_LABEL = "DeepSeek V4.1 Flash 1214"
MAX_CONSTELLATION_CHATS = 30
ACTIVE_SESSION_WINDOW_SECS = 180

SLAVE_SPECS = (
    ("s2", "nuc2", "Slave 2"),
    ("s3", "nuc3", "Slave 3"),
    ("s4", "nuc4", "Slave 4"),
)


def _clean_text(value, limit=240):
    if not isinstance(value, str):
        return ""
    text = value.replace("\0", "").replace("\r", " ").replace("\n", " ").strip()
    if len(text) > limit:
        return text[: limit - 1] + "…"
    return text


def _num(value, default=0):
    if isinstance(value, (int, float)):
        return value
    return default


def _classify_subagent_state(raw_state):
    s = str(raw_state or "").strip().lower()
    if s in ("running", "active", "in_progress", "pending", "dispatched", "queued", "working"):
        return "active"
    if s in ("failed", "error", "timed_out", "timeout", "cancelled", "canceled", "aborted"):
        return "failed"
    if s in ("completed", "done", "finished", "succeeded", "success", "delivered"):
        return "done"
    return "idle"


def _build_slave(lead_id, alias, name, raw_snap, now_ts):
    if not isinstance(raw_snap, dict):
        return {
            "id": lead_id,
            "alias": alias,
            "name": name,
            "online": False,
            "state": "offline",
            "pid": None,
            "model": FLEET_MODEL_LABEL,
            "activeAgents": 0,
            "runningCards": 0,
            "reviewCards": 0,
            "needsApproval": 0,
            "leadCards": [],
            "chats": [],
            "counts": {"active": 0, "done": 0, "idle": 0, "failed": 0, "total": 0},
            "rows": [
                ["Subagent chats", "Offline · unreachable", 0],
                ["Kanban boards and runs", "Offline · unreachable", 0],
                ["Worker and other chats", "Offline · unreachable", 0],
            ],
            "conversations": 0,
            "_tasks": [],
            "_sessions": [],
            "_subagents": [],
            "_resources": None,
            "_time": 0,
        }

    gw = raw_snap.get("gateway") or {}

    gw_state = str(gw.get("state") or "").lower()
    online = gw_state in ("running", "online") or bool(gw.get("port_listening")) or bool(gw.get("pid"))
    pid = gw.get("pid") if isinstance(gw.get("pid"), int) else None
    active_agents = int(_num(gw.get("active_agents"), 0))

    fresh = [s for s in (raw_snap.get("fresh_sessions") or []) if isinstance(s, dict)]
    subagents = [s for s in (raw_snap.get("subagents") or []) if isinstance(s, dict)]
    delegations = [d for d in (raw_snap.get("delegations") or []) if isinstance(d, dict)]
    boards = [b for b in (raw_snap.get("boards") or []) if isinstance(b, dict)]

    # Kanban boards & running lead cards
    total_cards = 0
    running_cards = 0
    review_cards = 0
    needs_approval = 0
    lead_cards = []
    for board in boards:
        bname = _clean_text(board.get("name") or "default", 60)
        for task in (board.get("tasks") or []):
            if not isinstance(task, dict):
                continue
            total_cards += 1
            st = str(task.get("status") or "").strip().lower()
            if st in ("running", "in_progress", "active"):
                running_cards += 1
                lead_cards.append({
                    "id": _clean_text(task.get("id") or "", 64),
                    "board": bname,
                    "title": _clean_text(task.get("title") or "Running card", 140),
                    "status": st,
                })
            elif st in ("review", "testing", "in_review"):
                review_cards += 1
            elif st in ("needs_approval", "approval", "waiting_user"):
                needs_approval += 1

    all_tasks = []
    for board in boards:
        bname = _clean_text(board.get("name") or "default", 60)
        for task in (board.get("tasks") or []):
            if isinstance(task, dict):
                all_tasks.append((bname, task))

    # Also collect active/recent kanban lead sessions for title/message counts
    kanban_sessions = [s for s in fresh if (s.get("source") or "") == "kanban"]
    kanban_sessions.sort(key=lambda s: _num(s.get("updated"), 0), reverse=True)
    if not lead_cards and active_agents > 0:
        for ks in kanban_sessions[:active_agents]:
            lead_cards.append({
                "id": _clean_text(ks.get("id") or "", 64),
                "board": "kanban",
                "title": _clean_text(ks.get("title") or ks.get("id") or "Lead chat", 140),
                "status": "running",
            })

    # Build real subagent chat entries (up to 30) without relying on ended_at alone:
    # 1) resumable_subagents have explicit state (running / completed / failed)
    # 2) async_delegations have explicit state
    # 3) fresh_sessions with source == 'subagent' fill remaining slots (classified by recency + active_agents + messages)
    entries = []
    seen_ids = set()

    for sa in subagents:
        sid = _clean_text(sa.get("id") or "", 80)
        if not sid or sid in seen_ids:
            continue
        seen_ids.add(sid)
        st = _classify_subagent_state(sa.get("state"))
        updated = _num(sa.get("updated_at") or sa.get("created_at"), 0)
        entries.append({
            "id": sid,
            "title": _clean_text(sa.get("goal") or sid, 160),
            "state": st,
            "updated": updated,
            "kind": "subagent",
            "parent": _clean_text(sa.get("delegation_id") or "", 64),
        })

    for dl in delegations:
        did = _clean_text(dl.get("id") or "", 80)
        if not did or did in seen_ids:
            continue
        seen_ids.add(did)
        st = _classify_subagent_state(dl.get("state"))
        updated = _num(dl.get("completed_at") or dl.get("dispatched_at"), 0)
        entries.append({
            "id": did,
            "title": _clean_text(dl.get("goal") or dl.get("summary") or did, 160),
            "state": st,
            "updated": updated,
            "kind": "delegation",
            "parent": _clean_text(dl.get("origin_session") or "", 64),
        })

    sub_sessions = [s for s in fresh if (s.get("source") or "") == "subagent"]
    for ss in sub_sessions:
        sid = _clean_text(ss.get("id") or "", 80)
        if not sid or sid in seen_ids:
            continue
        seen_ids.add(sid)
        updated = _num(ss.get("updated"), 0)
        msgs = int(_num(ss.get("messages"), 0))
        age = now_ts - updated if updated > 0 else 999999
        if online and active_agents > 0 and age <= ACTIVE_SESSION_WINDOW_SECS:
            st = "active"
        elif msgs > 0:
            st = "done"
        else:
            st = "idle"
        entries.append({
            "id": sid,
            "title": _clean_text(ss.get("title") or ss.get("preview") or sid, 160),
            "state": st,
            "updated": updated,
            "kind": "session",
            "parent": _clean_text(ss.get("parent_session_id") or "", 64),
        })

    # Prioritize active first, then failed, then done, then idle (newest first within each)
    order_rank = {"active": 0, "failed": 1, "done": 2, "idle": 3}
    entries.sort(key=lambda e: (order_rank.get(e["state"], 4), -e["updated"], e["id"]))
    capped = entries[:MAX_CONSTELLATION_CHATS]

    chats = []
    counts = {"active": 0, "done": 0, "idle": 0, "failed": 0, "total": len(capped)}
    for idx, item in enumerate(capped, start=1):
        st = item["state"]
        if st in counts:
            counts[st] += 1
        chats.append({
            "n": idx,
            "id": item["id"],
            "title": item["title"],
            "state": st,
            "updated": item["updated"],
            "kind": item["kind"],
            "parent": item["parent"],
        })

    worker_other = len([s for s in fresh if (s.get("source") or "") not in ("subagent", "kanban")])
    kanban_summary = f"{len(boards)} boards · {total_cards} cards"
    if running_cards > 0:
        kanban_summary += f" · {running_cards} running"

    rows = [
        ["Subagent chats", f"{len(sub_sessions)} chats · {len(subagents)} subagents", len(sub_sessions)],
        ["Kanban boards and runs", kanban_summary, len(boards)],
        ["Worker and other chats", f"{worker_other} chats", worker_other],
    ]

    return {
        "id": lead_id,
        "alias": alias,
        "name": name,
        "online": online,
        "state": "online" if online else "offline",
        "pid": pid,
        "model": FLEET_MODEL_LABEL,
        "activeAgents": active_agents,
        "runningCards": running_cards,
        "reviewCards": review_cards,
        "needsApproval": needs_approval,
        "leadCards": lead_cards[:8],
        "chats": chats,
        "counts": counts,
        "rows": rows,
        "conversations": len(fresh) + len(delegations),
        "_tasks": all_tasks,
        "_sessions": fresh,
        "_subagents": subagents,
        "_resources": _resources(raw_snap),
        "_time": _num(raw_snap.get("time"), 0),
    }


def _fetch_raw_snapshot(reader_factory, alias):
    try:
        reader = reader_factory(alias)
        snap = reader._get("/v1/snapshot")
    except Exception:
        return None
    # Current fleet readers report RAM/CPU on /v1/health ("system"), not on the snapshot.
    if isinstance(snap, dict) and not isinstance(snap.get("resources"), dict):
        try:
            health = reader._get("/v1/health")
            system = health.get("system") if isinstance(health, dict) else None
            if isinstance(system, dict):
                snap = dict(snap)
                snap["resources"] = system
        except Exception:
            pass
    return snap


def build_fleet_graph(reader_factory, scope="all-nucs", local_status_fn=None):
    """Build the live gateway.fleet_graph payload from all fleet NUCs + SCAR."""
    now_ts = time.time()
    aliases = ("nuc1", "nuc2", "nuc3", "nuc4")
    snaps = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {a: pool.submit(_fetch_raw_snapshot, reader_factory, a) for a in aliases}
        for a, fut in futures.items():
            try:
                snaps[a] = fut.result(timeout=3.0)
            except Exception:
                snaps[a] = None

    # SCAR local status
    scar_pid = None
    try:
        if callable(local_status_fn):
            scar_pid = local_status_fn()
    except Exception:
        scar_pid = None

    # Retarded Hermes (nuc1) — exact name "Retarded Hermes", never "Head"
    n1 = snaps.get("nuc1")
    n1_gw = (n1 or {}).get("gateway") or {}
    n1_online = isinstance(n1, dict) and (
        str(n1_gw.get("state") or "").lower() in ("running", "online")
        or bool(n1_gw.get("port_listening"))
        or bool(n1_gw.get("pid"))
    )
    n1_fresh = [s for s in ((n1 or {}).get("fresh_sessions") or []) if isinstance(s, dict)]
    n1_live = [s for s in ((n1 or {}).get("live_sessions") or []) if isinstance(s, dict)]
    n1_boards = [b for b in ((n1 or {}).get("boards") or []) if isinstance(b, dict)]
    n1_cards = sum(len(b.get("tasks") or []) for b in n1_boards)

    head = {
        "id": "nuc1",
        "alias": "nuc1",
        "name": "Retarded Hermes",
        "online": n1_online,
        "state": "online" if n1_online else "offline",
        "pid": n1_gw.get("pid") if isinstance(n1_gw.get("pid"), int) else None,
        "model": FLEET_MODEL_LABEL,
        "historyChats": len(n1_fresh) + len(n1_live),
        "activeAgents": int(_num(n1_gw.get("active_agents"), 0)),
        "boardsCount": len(n1_boards),
        "cardsCount": n1_cards,
    }

    leads = [_build_slave(lid, alias, name, snaps.get(alias), now_ts) for lid, alias, name in SLAVE_SPECS]

    gateways_online = (1 if n1_online else 0) + sum(1 for l in leads if l["online"])
    offline_slaves = [l["name"] for l in leads if not l["online"]]
    total_convs = head["historyChats"] + sum(l["conversations"] for l in leads)
    total_needs = sum(l["needsApproval"] for l in leads)
    total_review = sum(l["reviewCards"] for l in leads)

    result = {
        "fleet": True,
        "scope": scope or "all-nucs",
        "updatedAt": int(now_ts),
        "summary": {
            "readOnly": True,
            "gatewaysOnline": gateways_online,
            "gatewaysTotal": 4,
            "botsTotal": 1 + len(leads) + 1,  # Retarded Hermes + 3 slaves + SCAR
            "conversationsTotal": total_convs,
            "offlineSlaves": offline_slaves,
            "needsApproval": total_needs,
            "reviewPending": total_review,
        },
        "scar": {
            "name": "SCAR",
            "label": "Personal desktop",
            "online": True,
            "pid": scar_pid,
        },
        "head": head,
        "leads": leads,
        "pipeline": {
            "reviewerModel": FLEET_MODEL_LABEL,
            "reviewerReasoning": "High",
            "dotLabel": "Reviews results",
            "doneLabel": "Approved by Boss",
        },
    }
    return _add_v2(result, snaps, leads, now_ts)


# ---------------------------------------------------------------------------
# Astra v2 live telemetry: per-card location, stage progress, resources,
# packets from real stage changes, timeline events, idle ages. Read-only.
# ---------------------------------------------------------------------------

IDLE_ALERT_SECS = 300
RECENT_DONE_SECS = 3 * 3600
PACK_WINDOW_SECS = 240
TIMELINE_WINDOW_SECS = 12 * 3600
MAX_JOBS = 40
MAX_EVENTS = 240

STAGE_PROGRESS = {"queued": 0, "lead": 35, "pack": 60, "review": 80, "dot": 92, "done": 100}
STAGE_ORDER = {"queued": 0, "lead": 1, "pack": 2, "review": 3, "dot": 4, "done": 5}

_RID_RE = re.compile(r"rid:\s*([A-Za-z0-9_.:-]+)", re.I)
_PACK_RE = re.compile(r"\bpack(?:ing|ed)?\b", re.I)
_TEST_RE = re.compile(r"\btests?\b", re.I)

_V2_LOCK = threading.Lock()
_V2_PREV = {}        # job key -> {"stage":..., "node":..., "host":...}
_V2_PACK_SEEN = {}   # slave id -> last time a pack session was active
_V2_EVENTS = []      # observed transitions (real poll times)
_V2_STARTED = time.time()
_V2_SEEDED = {"v": False}


def _resources(raw):
    if not isinstance(raw, dict):
        return None
    r = raw.get("resources")
    if not isinstance(r, dict):
        return None
    def pct(v):
        if isinstance(v, (int, float)) and 0 <= v <= 100:
            return int(round(v))
        return None
    out = {
        "ram": pct(r.get("ram_used_percent")),
        "cpu": pct(r.get("cpu_percent")),
        "ramUsedGb": r.get("ram_used_gb") if isinstance(r.get("ram_used_gb"), (int, float)) else None,
        "ramTotalGb": r.get("ram_total_gb") if isinstance(r.get("ram_total_gb"), (int, float)) else None,
    }
    return out


def _local_resources():
    """SCAR's own RAM/CPU, read locally (Windows GlobalMemoryStatusEx / GetSystemTimes)."""
    out = {"ram": None, "cpu": None, "ramUsedGb": None, "ramTotalGb": None}
    try:
        if os.name == "nt":
            import ctypes

            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]

            st = MEMORYSTATUSEX()
            st.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
                out["ram"] = int(st.dwMemoryLoad)
                out["ramTotalGb"] = round(st.ullTotalPhys / 1073741824.0, 2)
                out["ramUsedGb"] = round((st.ullTotalPhys - st.ullAvailPhys) / 1073741824.0, 2)
            out["cpu"] = _local_cpu()
    except Exception:
        pass
    return out


_CPU_LAST = {"v": None}


def _local_cpu():
    try:
        import ctypes
        idle = ctypes.c_ulonglong()
        kern = ctypes.c_ulonglong()
        user = ctypes.c_ulonglong()
        if not ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kern), ctypes.byref(user)):
            return None
        cur = (idle.value, kern.value + user.value)
        prev = _CPU_LAST["v"]
        _CPU_LAST["v"] = cur
        if not prev:
            return None
        di = cur[0] - prev[0]
        dt = cur[1] - prev[1]
        if dt <= 0:
            return None
        return int(round(max(0.0, min(1.0, 1.0 - di / dt)) * 100))
    except Exception:
        return None


def _rid_of(task):
    for field in ("body", "title"):
        m = _RID_RE.search(str(task.get(field) or ""))
        if m:
            return m.group(1).rstrip(".,;)")
    return ""


def _is_review_card(task):
    assignee = str(task.get("assignee") or "").strip().lower()
    title = str(task.get("title") or "")
    status = str(task.get("status") or "").strip().lower()
    # Only the uppercase TESTS marker names a reviewer card ("alert fix tests" is a build card).
    return assignee == "reviewer" or bool(re.search(r"\bTESTS\b", title)) or status in ("review", "testing", "in_review")


def _norm_title(t):
    t = re.sub(r"^\[[^\]]*\]\s*", "", str(t or "")).strip().lower()
    return t[:60]


def _match_session(task, sessions):
    """Find the kanban lead session for a card by rid or title prefix."""
    rid = _rid_of(task)
    title = _norm_title(task.get("title"))
    best = None
    for s in sessions:
        if (s.get("source") or "") != "kanban":
            continue
        st = str(s.get("title") or "")
        hit = False
        if rid and rid.lower() in st.lower():
            hit = True
        elif title and len(title) >= 12 and _norm_title(st).startswith(title[:40]):
            hit = True
        if hit and (best is None or _num(s.get("updated"), 0) > _num(best.get("updated"), 0)):
            best = s
    return best


def _pack_activity(lead, now_ts):
    """Recent PACK subagent sessions on this slave (real session titles/previews)."""
    hits = []
    for s in lead.get("_sessions") or []:
        if (s.get("source") or "") != "subagent":
            continue
        upd = _num(s.get("updated"), 0)
        if upd <= 0 or now_ts - upd > PACK_WINDOW_SECS:
            continue
        text = str(s.get("title") or "") + " " + str(s.get("preview") or "")[:200]
        if _PACK_RE.search(str(s.get("title") or "")) or re.search(r"\bPACK\b", text):
            hits.append({"id": _clean_text(s.get("id") or "", 64), "title": _clean_text(s.get("title") or "", 120), "updated": upd})
    for sa in lead.get("_subagents") or []:
        st = str(sa.get("state") or "").lower()
        if st in ("running", "active", "in_progress") and _PACK_RE.search(str(sa.get("goal") or "")):
            hits.append({"id": _clean_text(sa.get("id") or "", 64), "title": _clean_text(sa.get("goal") or "", 120), "updated": _num(sa.get("updated_at"), 0)})
    return hits


def _build_jobs(leads, now_ts):
    jobs = []
    queued = []
    events = []
    pack_state = {}
    for lead in leads:
        sid = lead["id"]
        host_name = lead["name"]
        sessions = lead.get("_sessions") or []
        tasks = lead.get("_tasks") or []
        packs = _pack_activity(lead, now_ts) if lead.get("online") else []
        # Lead cards currently running (not review cards)
        running_leads = [t for _, t in tasks if str(t.get("status") or "").lower() in ("running", "in_progress", "active") and not _is_review_card(t)]
        pack_cards = [t for t in running_leads if _PACK_RE.search(str(t.get("title") or ""))]
        packing = bool(packs) or bool(pack_cards)
        pack_state[sid] = {
            "working": packing,
            "reason": ("pack subagent active" if packs else "card in pack stage" if pack_cards else ""),
            "sessions": packs[:4],
        }
        # The lead whose results are being packed: newest active lead session among running lead cards.
        pack_target = None
        if packing and running_leads:
            scored = []
            for t in running_leads:
                sess = _match_session(t, sessions)
                scored.append((_num((sess or {}).get("updated"), 0) or _num(t.get("created_at"), 0), t.get("id")))
            scored.sort(reverse=True)
            pack_target = scored[0][1]
        if packs and not running_leads:
            pack_target = None

        sub_latest = 0
        for ss in sessions:
            if (ss.get("source") or "") == "subagent":
                sub_latest = max(sub_latest, _num(ss.get("updated"), 0))
        for bname, t in tasks:
            status = str(t.get("status") or "").strip().lower()
            created = _num(t.get("created_at"), 0)
            tid = _clean_text(t.get("id") or "", 64)
            title = _clean_text(t.get("title") or "Card", 140)
            review = _is_review_card(t)
            base = {
                "id": tid,
                "key": sid + ":" + tid,
                "title": title,
                "board": bname,
                "status": status,
                "assignee": _clean_text(t.get("assignee") or "", 40),
                "host": sid,
                "hostName": host_name,
                "rid": _clean_text(_rid_of(t), 80),
                "created": created,
                "review": review,
            }
            if created > 0 and now_ts - created <= TIMELINE_WINDOW_SECS:
                events.append({"t": created, "kind": "created", "id": tid, "title": title, "host": sid,
                               "node": sid + "-rev" if review else sid, "text": "Card created on " + host_name})
            sess = _match_session(t, sessions)
            sess_started = _num((sess or {}).get("started_at"), 0)
            sess_updated = _num((sess or {}).get("updated"), 0)
            if sess_started > 0 and now_ts - sess_started <= TIMELINE_WINDOW_SECS:
                events.append({"t": sess_started, "kind": "claimed", "id": tid, "title": title, "host": sid,
                               "node": sid + "-rev" if review else sid, "text": ("Reviewer" if review else "Lead") + " session started on " + host_name})

            if status in ("running", "in_progress", "active", "review", "testing", "in_review"):
                if review:
                    stage = "review"
                    node = sid + "-rev"
                elif packing and (t.get("id") == pack_target or t in pack_cards):
                    stage = "pack"
                    node = sid + "-pack"
                else:
                    stage = "lead"
                    node = sid
                last = max(sess_updated, created)
                # A lead waiting on its subagents is not idle while those subagents are active.
                if stage != "review" and lead.get("online") and int(_num(lead.get("activeAgents"), 0)) > 0:
                    last = max(last, sub_latest)
                idle = int(max(0, now_ts - last)) if last > 0 else 0
                jobs.append({**base, "stage": stage, "node": node, "progress": STAGE_PROGRESS[stage],
                             "progressKind": "stage", "updated": last, "idle": idle,
                             "sessionId": _clean_text((sess or {}).get("id") or "", 80),
                             "messages": int(_num((sess or {}).get("messages"), 0))})
            elif status in ("done",):
                if created > 0 and now_ts - created <= RECENT_DONE_SECS:
                    jobs.append({**base, "stage": "done", "node": "done", "progress": 100, "progressKind": "stage",
                                 "updated": max(sess_updated, created), "idle": 0,
                                 "sessionId": _clean_text((sess or {}).get("id") or "", 80),
                                 "messages": int(_num((sess or {}).get("messages"), 0))})
            elif status in ("todo", "ready", "queued"):
                queued.append({**base, "stage": "queued", "node": sid, "progress": 0, "progressKind": "stage",
                               "updated": created, "idle": int(max(0, now_ts - created)) if created else 0})

        # Subagent session start events (real started_at)
        for s in sessions:
            if (s.get("source") or "") != "subagent":
                continue
            st = _num(s.get("started_at"), 0)
            if st > 0 and now_ts - st <= TIMELINE_WINDOW_SECS:
                events.append({"t": st, "kind": "subagent", "id": _clean_text(s.get("id") or "", 64),
                               "title": _clean_text(s.get("title") or "Subagent chat", 120), "host": sid, "node": sid,
                               "text": "Subagent chat started on " + host_name})
    return jobs, queued, events, pack_state


def _track_transitions(jobs, leads, pack_state, now_ts):
    """Compare with the previous poll; emit packets only for real stage changes."""
    packets = []
    with _V2_LOCK:
        seen = set()
        names = {l["id"]: l["name"] for l in leads}
        for j in jobs:
            key = j["key"]
            seen.add(key)
            prev = _V2_PREV.get(key)
            cur = {"stage": j["stage"], "node": j["node"], "host": j["host"], "title": j["title"], "t": now_ts}
            if prev is None:
                if _V2_SEEDED["v"] and j["stage"] != "done":
                    # New card appeared on a slave: dispatched from Retarded Hermes.
                    packets.append(["rh", j["host"], j["id"]])
                    _V2_EVENTS.append({"t": now_ts, "kind": "dispatch", "id": j["id"], "title": j["title"], "host": j["host"],
                                       "node": j["node"], "text": "Card appeared on " + names.get(j["host"], j["host"])})
            elif prev["node"] != j["node"]:
                a, b = prev["node"], j["node"]
                if STAGE_ORDER.get(j["stage"], 0) >= STAGE_ORDER.get(prev["stage"], 0):
                    packets.append([a, b, j["id"]])
                else:
                    packets.append([a, b, j["id"]])
                _V2_EVENTS.append({"t": now_ts, "kind": "move", "id": j["id"], "title": j["title"], "host": j["host"],
                                   "node": b, "text": "Moved " + prev["stage"] + " -> " + j["stage"]})
            _V2_PREV[key] = cur
        for key in list(_V2_PREV.keys()):
            if key not in seen and now_ts - _V2_PREV[key]["t"] > 600:
                _V2_PREV.pop(key, None)
        for sid, ps in pack_state.items():
            was = _V2_PACK_SEEN.get(sid, False)
            if ps["working"] and not was:
                packets.append([sid, sid + "-pack", "pack"])
            _V2_PACK_SEEN[sid] = ps["working"]
        if len(_V2_EVENTS) > 400:
            del _V2_EVENTS[:-400]
        _V2_SEEDED["v"] = True
        observed = list(_V2_EVENTS)
    return packets, observed


def _add_v2(result, snaps, leads, now_ts):
    jobs, queued, events, pack_state = _build_jobs(leads, now_ts)
    packets, observed = _track_transitions(jobs, leads, pack_state, now_ts)
    events.extend(observed)
    events = [e for e in events if isinstance(e.get("t"), (int, float)) and e["t"] > 0]
    events.sort(key=lambda e: e["t"])
    if len(events) > MAX_EVENTS:
        events = events[-MAX_EVENTS:]

    # Resources per machine
    machines = {}
    scar_res = _local_resources()
    machines["scar"] = {"online": True, **scar_res}
    head = result.get("head") or {}
    n1 = snaps.get("nuc1")
    machines["rh"] = {"online": bool(head.get("online")), **(_resources(n1) or {"ram": None, "cpu": None}),
                      "snapshotTime": _num((n1 or {}).get("time"), 0) if isinstance(n1, dict) else 0}
    for lead in leads:
        machines[lead["id"]] = {"online": bool(lead.get("online")), **(lead.get("_resources") or {"ram": None, "cpu": None}),
                                "snapshotTime": lead.get("_time") or 0}
        lead["resources"] = lead.get("_resources")
        lead["pack"] = pack_state.get(lead["id"], {"working": False, "reason": "", "sessions": []})
        lead["activeSubagents"] = int(lead.get("counts", {}).get("active", 0))
    head["resources"] = _resources(n1)
    result["scar"]["resources"] = scar_res

    active_jobs = [j for j in jobs if j["stage"] != "done"]
    active_jobs.sort(key=lambda j: (j["host"], STAGE_ORDER.get(j["stage"], 0), -j["created"]))
    done_jobs = [j for j in jobs if j["stage"] == "done"]
    review_working = {}
    for lead in leads:
        sid = lead["id"]
        revs = [j for j in active_jobs if j["host"] == sid and j["stage"] == "review"]
        review_working[sid] = {"working": bool(revs) and bool(lead.get("online")), "cards": [j["id"] for j in revs]}
        if not lead.get("online"):
            lead["pack"]["working"] = False

    stale = []
    for mid, m in machines.items():
        st = m.get("snapshotTime") or 0
        if m.get("online") and st and now_ts - st > 60:
            stale.append(mid)

    result["v2"] = {
        "time": int(now_ts * 1000),
        "machines": machines,
        "jobs": (active_jobs + done_jobs)[:MAX_JOBS],
        "queued": queued[:MAX_JOBS],
        "packets": packets,
        "events": events,
        "review": review_working,
        "staleMachines": stale,
        "resourcesAvailable": any((m.get("ram") is not None) for k, m in machines.items() if k != "scar"),
    }
    for lead in leads:
        for k in ("_tasks", "_sessions", "_subagents", "_resources", "_time"):
            lead.pop(k, None)
    return result
