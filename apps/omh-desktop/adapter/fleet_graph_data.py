"""Live fleet workflow graph projection for OMH Desktop Gateway > Graph (Astra Rose design).

Read-only: queries each NUC's fleet-reader /v1/snapshot in parallel and shapes the
response for the Astra fleet constellation graph. Never writes to any machine or DB.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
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
    }


def _fetch_raw_snapshot(reader_factory, alias):
    try:
        reader = reader_factory(alias)
        return reader._get("/v1/snapshot")
    except Exception:
        return None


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

    return {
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
