"""Tailscale fleet readers for Windows NUCs (read-only).

A machine alias listed in fleet-machines.json (next to this file) is read over
Tailscale HTTP from the Rust omh-fleet-reader service on that NUC, instead of
the stock POSIX SSH reader. The remote JSON is converted into the same
gateway snapshot/history shapes the Machines view already renders.
"""

from __future__ import annotations
from fleet_graph_data import build_fleet_graph

# Fast shared cache + offline circuit breaker so all-nucs never blocks on offline/slow NUCs
import threading as _threading
import time as _time

_FLEET_CACHE_LOCK = _threading.Lock()
_FLEET_RAW_CACHE = {}       # (alias, path) -> (monotonic_ts, data)
_FLEET_OFFLINE_UNTIL = {}   # alias -> monotonic_ts
_FLEET_REFRESHING = set()   # (alias, path) currently refreshing in background
_FLEET_FRESH_TTL = 5.0
_FLEET_STALE_TTL = 180.0
_FLEET_OFFLINE_BACKOFF = 10.0
_FLEET_FAST_TIMEOUT = 5.0


from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
import re
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import gateway_projection as _projection


SUBAGENT_CHANNEL = "Subagent chats"
KANBAN_CHANNEL = "Kanban boards and runs"
WORKER_CHANNEL = "Worker chats"
OTHER_CHANNEL = "Worker and other chats"
FLEET_CHANNELS = frozenset({SUBAGENT_CHANNEL, KANBAN_CHANNEL, WORKER_CHANNEL, OTHER_CHANNEL})
FLEET_MODEL = "deepseek-v4.1-flash-1214"


def project(method, data, combined=False):
    """Validate fleet snapshots, allowing read-only fleet graph categories."""
    rows = data.get("threads") if isinstance(data, dict) else None
    if method != "gateway.snapshot" or data.get("unchanged") is True or not isinstance(rows, list):
        return _projection.project(method, data, combined=combined)
    categories, checked = [], []
    for row in rows:
        category = row.get("platform") if isinstance(row, dict) else None
        if isinstance(category, str) and category in FLEET_CHANNELS:
            categories.append(category)
            checked.append({**row, "platform": "telegram"})
        else:
            categories.append(None)
            checked.append(row)
    result = _projection.project(method, {**data, "threads": checked}, combined=combined)
    for thread, category in zip(result["threads"], categories):
        if category is not None:
            thread["platform"] = category
    return result

CONFIG = Path(__file__).with_name("fleet-machines.json")
_LIMIT = 8 * 1024 * 1024


def fleet_config():
    try:
        data = json.loads(CONFIG.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    machines = data.get("machines") if isinstance(data, dict) else None
    return machines if isinstance(machines, dict) else {}


def _display_model(value):
    if not isinstance(value, str):
        return ""
    value = value.strip()
    if value in {FLEET_MODEL, "deepseek/" + FLEET_MODEL}:
        return FLEET_MODEL
    return _s(value, 192)


def _local_model():
    """Read only the local display model and provider; never change configuration."""
    home = os.environ.get("HERMES_HOME")
    if not home and os.environ.get("LOCALAPPDATA"):
        home = os.path.join(os.environ["LOCALAPPDATA"], "OMH-Stock-702", "hermes-home")
    values = {}
    if home:
        try:
            text = (Path(home) / "config.yaml").read_text(encoding="utf-8-sig")
            active = False
            for line in text.splitlines():
                if line.startswith("model:"):
                    active = True
                    continue
                if active and line and not line[0].isspace() and not line.startswith("#"):
                    break
                if active:
                    match = re.match(r"^\s+(default|provider):\s*(.*?)\s*$", line)
                    if match:
                        values[match.group(1)] = match.group(2).strip("'\"")
        except (OSError, UnicodeError):
            pass
    model = _display_model(values.get("default")) or FLEET_MODEL
    provider = values.get("provider") or ("custom:openkodo" if model == FLEET_MODEL else "")
    return model, provider


def _thread_category(channel):
    if channel in {"Subagent chat", "Spawned subagent (delegate_task)"}:
        return SUBAGENT_CHANNEL
    if channel == "Kanban board":
        return KANBAN_CHANNEL
    return OTHER_CHANNEL


COMBINED = "all-nucs"
MEMBERS = ("nuc1", "nuc2", "nuc3", "nuc4")
LABELS = {"nuc1": "Retarded Hermes", "nuc2": "Slave 2", "nuc3": "Slave 3", "nuc4": "Slave 4"}


def is_fleet(alias):
    return isinstance(alias, str) and alias in fleet_config()


def _h(*parts):
    return hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:24]


def _s(value, limit=512):
    if value is None:
        return ""
    if not isinstance(value, str):
        value = str(value)
    value = value.replace("\0", "")
    return value if len(value) <= limit else value[: limit - 1] + "…"


def _n(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


class FleetReader:
    def __init__(self, alias):
        cfg = fleet_config().get(alias) or {}
        self.alias = alias
        self.url = str(cfg.get("url", "")).rstrip("/")
        self.token = str(cfg.get("token", ""))
        self.label = str(cfg.get("label", alias))
        self.targets = {}
        if not self.url.startswith("http://100."):
            raise ValueError("Fleet machine URL must be a Tailscale http://100.x address.")

    def close(self):
        pass

    def _get_direct(self, path, timeout=_FLEET_FAST_TIMEOUT, retries=1, mark_offline=True):
        req = urllib.request.Request(self.url + path, headers={"Authorization": "Bearer " + self.token})
        last_err = None
        for attempt in range(retries + 1):
            try:
                with urllib.request.urlopen(req, timeout=timeout if attempt == 0 else max(timeout, 6.0)) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                last_err = None
                break
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
                last_err = exc
                if attempt < retries:
                    _time.sleep(0.25)
        if last_err is not None:
            if mark_offline:
                with _FLEET_CACHE_LOCK:
                    _FLEET_OFFLINE_UNTIL[self.alias] = _time.monotonic() + _FLEET_OFFLINE_BACKOFF
            raise ValueError(f"Cannot reach {self.label} over Tailscale ({self.url}).") from None
        if not isinstance(data, dict):
            raise ValueError(f"Invalid response from {self.label}.")
        now_m = _time.monotonic()
        with _FLEET_CACHE_LOCK:
            _FLEET_OFFLINE_UNTIL.pop(self.alias, None)
            _FLEET_RAW_CACHE[(self.alias, path)] = (now_m, data)
        return data

    def _bg_refresh(self, path):
        key = (self.alias, path)
        with _FLEET_CACHE_LOCK:
            if key in _FLEET_REFRESHING:
                return
            _FLEET_REFRESHING.add(key)
        def _run():
            try:
                self._get_direct(path, timeout=6.0, retries=1, mark_offline=False)
            except Exception:
                pass
            finally:
                with _FLEET_CACHE_LOCK:
                    _FLEET_REFRESHING.discard(key)
        _threading.Thread(target=_run, daemon=True).start()

    def _get(self, path):
        # History/detail requests are always direct
        if path.startswith("/v1/history"):
            return self._get_direct(path, timeout=6.0)
        now_m = _time.monotonic()
        key = (self.alias, path)
        with _FLEET_CACHE_LOCK:
            cached = _FLEET_RAW_CACHE.get(key)
            off_until = _FLEET_OFFLINE_UNTIL.get(self.alias, 0.0)
        if cached:
            age = now_m - cached[0]
            if age <= _FLEET_FRESH_TTL:
                return cached[1]
            if age <= _FLEET_STALE_TTL:
                # Return cached instantly and refresh in background!
                if now_m >= off_until:
                    self._bg_refresh(path)
                return cached[1]
        if now_m < off_until:
            raise ValueError(f"Cannot reach {self.label} over Tailscale ({self.url}).")
        try:
            return self._get_direct(path, timeout=_FLEET_FAST_TIMEOUT)
        except ValueError:
            # Kick off a longer background retry for busy NUCs (e.g. heavy SQLite load)
            self._bg_refresh(path)
            raise

    def _thread(self, key, title, preview, updated, channel, count=None, model=""):
        return {
            "id": key, "profile": self.label, "platform": "telegram", "kind": "chat",
            "channel": _s(channel, 128), "title": _s(title, 200), "preview": _s(preview, 220),
            "model": _s(model, 192), "url": "", "link_kind": "", "chat_id": "", "thread_id": "",
            "updated": _n(updated) or 0, "count": count, "thread": False,
        }

    def snapshot(self):
        data = self._get("/v1/snapshot")
        gw = data.get("gateway") or {}
        state = gw.get("state")
        threads = []
        targets = {}
        fresh = data.get("fresh_sessions")
        if not isinstance(fresh, list):
            fresh = data.get("sessions") or []
        counts = {"desktop": 0, "worker": 0, "subagent": 0, "live": 0}
        for s in fresh:
            sid = s.get("id")
            key = _h(self.alias, "s", sid)
            targets[key] = ("s", sid)
            source = s.get("source") or "local"
            if source == "subagent":
                kind, channel = "Subagent chat", "Subagent chat"
                counts["subagent"] += 1
            elif source in ("oneshot", "tool"):
                kind, channel = "Worker chat", "Worker chat"
                counts["worker"] += 1
            else:
                kind, channel = "Desktop chat", "Desktop chat"
                counts["desktop"] += 1
            threads.append(self._thread(
                key, kind + " · " + (s.get("title") or sid or ""),
                s.get("preview") or "", s.get("updated"), channel,
                s.get("messages") if isinstance(s.get("messages"), int) else None, s.get("model") or ""))
        for s in data.get("live_sessions") or []:
            sid = s.get("id")
            key = _h(self.alias, "l", sid)
            targets[key] = ("l", sid)
            counts["live"] += 1
            threads.append(self._thread(
                key, "Old Hermes :9120 · " + (s.get("title") or sid or ""),
                s.get("preview") or "", s.get("updated"), "Old Hermes :9120 chat (" + str(s.get("source") or "") + ")",
                s.get("messages") if isinstance(s.get("messages"), int) else None, s.get("model") or ""))
        known_deleg = set()
        for d in data.get("delegations") or []:
            key = _h(self.alias, "d", d.get("id"))
            known_deleg.add(d.get("id"))
            targets[key] = ("d", d.get("id"))
            threads.append(self._thread(
                key, f"Subagent · {d.get('id')} · {d.get('state')}",
                (d.get("summary") or d.get("goal") or ""), d.get("completed_at") or d.get("dispatched_at"),
                "Spawned subagent (delegate_task)"))
        for b in data.get("boards") or []:
            key = _h(self.alias, "b", b.get("name"))
            targets[key] = ("b", b.get("name"))
            tasks = b.get("tasks") or []
            preview = "; ".join(f"[{t.get('status')}] {t.get('title')}" for t in tasks[:4]) or "No cards"
            latest = max([t.get("created_at") for t in tasks if isinstance(t.get("created_at"), (int, float))] or [0])
            threads.append(self._thread(key, f"Kanban board · {b.get('name')} · {len(tasks)} cards",
                                        preview, latest, "Kanban board", len(tasks)))
        self.targets = targets
        threads.sort(key=lambda t: (-(t["updated"] or 0), t["id"]))
        for thread in threads:
            thread["profile"] = self.alias
            thread["platform"] = _thread_category(thread["channel"])
        deleg = data.get("delegations") or []
        recorded = sorted(
            (s for s in fresh if isinstance(s, dict) and _display_model(s.get("model"))),
            key=lambda s: _n(s.get("updated")) or 0, reverse=True,
        )
        model = _display_model(recorded[0].get("model")) if recorded else _local_model()[0]
        provider = "custom:openkodo" if model == FLEET_MODEL else ""
        channel_counts = {name: 0 for name in (SUBAGENT_CHANNEL, KANBAN_CHANNEL, WORKER_CHANNEL, OTHER_CHANNEL)}
        board_cards = sum(len(b.get("tasks") or []) for b in data.get("boards") or [])
        for thread in threads:
            channel_counts[thread["platform"]] += 1
        platforms = []
        for channel_name, total in channel_counts.items():
            if total or (self.alias != "nuc1" and channel_name in {SUBAGENT_CHANNEL, KANBAN_CHANNEL}):
                status = f"{total} chats"
                if channel_name == SUBAGENT_CHANNEL:
                    status += f" · {len(data.get('subagents') or [])} subagents"
                elif channel_name == KANBAN_CHANNEL:
                    status = f"{total} boards · {board_cards} cards"
                elif total == 1:
                    status = "1 chat"
                platforms.append({"name": channel_name, "state": status})
        bot = {
            "name": self.alias, "display": self.label, "host": self.url.split("//", 1)[-1],
            "state": "online" if state == "running" else "offline",
            "model": model, "provider": provider, "version": "Fresh 7.0.2",
            "pid": gw.get("pid") if isinstance(gw.get("pid"), int) else None,
            "agents": len(deleg), "omh": True, "files": [],
            "platforms": platforms,
        }
        revision = _h(json.dumps(threads, sort_keys=True), json.dumps(bot, sort_keys=True))
        return {"revision": revision, "truncated": False, "issues": 0, "bots": [bot], "threads": threads[:1500]}

    def read(self, method, params):
        if method == "gateway.fleet_graph":
            return build_fleet_graph(lambda a: FleetReader(a), scope=self.alias, local_status_fn=_local_gateway_status)
        return project(method, self._read(method, params)) if method != "gateway.status" else self._read(method, params)

    def _read(self, method, params):
        if method == "gateway.snapshot":
            snap = self.snapshot()
            if params.get("revision") == snap["revision"]:
                return {"unchanged": True}
            return snap
        if method == "gateway.status":
            return {"bots": self.snapshot()["bots"]}
        if method == "gateway.history":
            key = params.get("id")
            if key not in self.targets:
                self.snapshot()
            target = self.targets.get(key)
            if not target:
                raise LookupError()
            kind, ident = target
            query = {"kind": kind, "id": ident}
            before = params.get("before")
            if isinstance(before, str) and before:
                query["before"] = before
            data = self._get("/v1/history?" + urllib.parse.urlencode(query))
            messages = []
            for i, m in enumerate(data.get("messages") or []):
                role = m.get("role") if m.get("role") in ("user", "assistant") else "assistant"
                messages.append({
                    "id": _s(m.get("id") or str(i), 128) or str(i), "role": role,
                    "author": _s(m.get("author"), 128), "text": _s(m.get("text"), 17000),
                    "at": _n(m.get("at")),
                })
            nxt = data.get("before")
            return {"before": nxt if isinstance(nxt, str) and nxt else None, "messages": messages[-80:]}
        if method == "gateway.usage":
            data = self._get("/v1/usage")
            rows = []
            for r in data.get("rows") or []:
                if not isinstance(r, dict):
                    continue
                rows.append({
                    "profile": self.alias,
                    "model": _s(r.get("model"), 256) or "unknown",
                    "provider": _s(r.get("provider"), 256),
                    "calls": int(_n(r.get("calls")) or 0),
                    "input": int(_n(r.get("input")) or 0),
                    "output": int(_n(r.get("output")) or 0),
                    "cacheRead": int(_n(r.get("cacheRead")) or 0),
                    "cacheWrite": int(_n(r.get("cacheWrite")) or 0),
                    "reasoning": int(_n(r.get("reasoning")) or 0),
                    "actual": _n(r.get("actual")),
                    "estimated": _n(r.get("estimated")),
                    "first": _n(r.get("first")),
                    "last": _n(r.get("last")),
                })
            issues = data.get("issues") if isinstance(data.get("issues"), int) and data.get("issues") >= 0 else 0
            return {"rows": rows, "issues": issues}
        if method == "gateway.document":
            raise LookupError()
        raise ValueError("Unknown gateway view.")


class CombinedFleetReader(FleetReader):
    """Read all configured NUCs together; route each transcript to its own NUC."""

    def __init__(self):
        self.alias = COMBINED
        self.label = "All NUCs"
        configured = fleet_config().get(COMBINED) or {}
        members = configured.get("members") or list(MEMBERS)
        if (not isinstance(members, list) or not members
                or any(not isinstance(a, str) or a not in MEMBERS for a in members)
                or len(set(members)) != len(members)):
            raise ValueError("Invalid combined fleet configuration.")
        self.members = list(members)
        self.readers = {}

    def _member(self, alias):
        if alias not in self.readers:
            self.readers[alias] = FleetReader(alias)
        return self.readers[alias]

    def close(self):
        for reader in self.readers.values():
            reader.close()
        self.readers.clear()

    def _fetch(self, alias):
        try:
            reader = self._member(alias)
            snap = project("gateway.snapshot", reader.snapshot())
            return alias, snap, None
        except (OSError, LookupError, ValueError, KeyError, TypeError, AttributeError):
            return alias, None, True

    def _fetch_usage(self, alias):
        try:
            reader = self._member(alias)
            data = reader._read("gateway.usage", {})
            return alias, data, None
        except (OSError, LookupError, ValueError, KeyError, TypeError, AttributeError):
            return alias, None, True

    def snapshot(self):
        # Construct members before threading; each NUC has its own reader state.
        for alias in self.members:
            try:
                self._member(alias)
            except ValueError:
                pass
        with ThreadPoolExecutor(max_workers=len(self.members)) as pool:
            results = list(pool.map(self._fetch, self.members))
        bots, threads = [], []
        issues = 0
        truncated = False
        successes = 0
        for alias, snap, failed in results:
            label = LABELS[alias]
            if failed:
                issues += 1
                bots.append({
                    "name": alias, "display": label, "host": "", "state": "offline",
                    "model": "", "provider": "", "version": "", "pid": None,
                    "agents": 0, "omh": True, "files": [],
                    "platforms": [{"name": f"Cannot reach {label} over Tailscale", "state": "offline"}],
                })
                continue
            successes += 1
            issues += snap.get("issues") or 0
            truncated = truncated or snap["truncated"]
            bots.extend(snap["bots"])
            for thread in snap["threads"]:
                threads.append({
                    **thread,
                    "profile": alias,
                    **({"platform": OTHER_CHANNEL} if alias == "nuc1" else {}),
                    "id": alias + "::" + thread["id"],
                    "title": _s(f"[{label}] " + thread["title"], 200),
                })
        if not successes:
            raise ValueError("Cannot reach any NUC over Tailscale.")
        threads.sort(key=lambda t: (-(t["updated"] or 0), t["id"]))
        truncated = truncated or len(threads) > 1500
        threads = threads[:1500]
        bots = fleet_graph_bots(bots)
        revision = _h(json.dumps([threads, bots, issues, truncated], sort_keys=True))
        return {"revision": revision, "truncated": truncated, "issues": issues,
                "bots": bots, "threads": threads}

    def read(self, method, params):
        if method == "gateway.fleet_graph":
            return build_fleet_graph(self._member, scope="all-nucs", local_status_fn=_local_gateway_status)
        if method == "gateway.snapshot":
            snap = self.snapshot()
            if params.get("revision") == snap["revision"]:
                return {"unchanged": True}
            return project(method, snap, combined=True)
        if method == "gateway.status":
            return {"bots": self.snapshot()["bots"]}
        if method in ("gateway.history", "gateway.detail", "history", "detail"):
            ident = params.get("id")
            if not isinstance(ident, str):
                raise LookupError()
            alias, sep, key = ident.partition("::")
            if not sep or alias not in self.members or not key:
                raise LookupError()
            return self._member(alias).read("gateway.history", {**params, "id": key})
        if method == "gateway.document":
            alias = params.get("profile")
            if isinstance(alias, str) and alias in self.members:
                return self._member(alias).read(method, params)
            raise LookupError()
        if method == "gateway.usage":
            for alias in self.members:
                try:
                    self._member(alias)
                except ValueError:
                    pass
            with ThreadPoolExecutor(max_workers=len(self.members)) as pool:
                results = list(pool.map(self._fetch_usage, self.members))
            rows, issues = _local_usage_rows()
            for _alias, data, failed in results:
                if failed:
                    issues += 1
                    continue
                rows.extend(data.get("rows") or [])
                issues += data.get("issues") or 0
            rows.sort(key=lambda r: -(r.get("last") or 0))
            return project("gateway.usage", {"rows": rows, "issues": issues})
        raise ValueError("Unknown gateway view.")


def _local_gateway_status():
    """Read and verify this computer's gateway without changing it."""
    try:
        from omh.tui import bot_board as board
        base = os.environ.get("HERMES_HOME")
        home = Path(base) if base else Path(os.environ.get("LOCALAPPDATA", "")) / "OMH-Stock-702" / "hermes-home"
        if home.parent.name == "profiles":
            home = home.parent.parent
        gateway = board.read_gateway(home)
        if gateway.live and gateway.state == "running":
            return gateway.pid
    except Exception:
        pass
    return None


_DEEPSEEK_V41_FLASH_MODELS = frozenset({
    "deepseek-v4.1-flash-1214",
    "deepseek/deepseek-v4.1-flash-1214",
    "deepseek-flash",
    "deepseek/deepseek-flash",
})

# Published 2027 Chinese holidays (China time):
# https://www.gov.cn/zhengce/content/202611/content_7085101.htm
_DEEPSEEK_CHINA_HOLIDAYS = (
    ("2027-01-01", "2027-01-03"), ("2027-02-05", "2027-02-13"),
    ("2027-04-03", "2027-04-05"), ("2027-05-01", "2027-05-05"),
    ("2027-06-09", "2027-06-09"), ("2027-09-15", "2027-09-15"),
    ("2027-10-01", "2027-10-07"),
)


def _deepseek_is_peak(ts):
    import math
    from datetime import datetime, timedelta, timezone
    d = datetime.fromtimestamp(math.floor(ts), timezone.utc)
    china = (d + timedelta(hours=8)).date().isoformat()
    holiday = any(a <= china <= b for a, b in _DEEPSEEK_CHINA_HOLIDAYS)
    return d.weekday() < 5 and (1 <= d.hour < 4 or 6 <= d.hour < 10) and not holiday


def _local_deepseek_estimates(home):
    """Estimate local SCAR usage per session row, using the same rules as the Rust reader."""
    import math
    import sqlite3
    from collections import defaultdict
    from contextlib import closing
    from gateway_profiles import _label

    def valid(v):
        return float(v) if type(v) in (int, float) and math.isfinite(v) and v >= 0 else None

    estimates = defaultdict(float)
    path = (Path(home) / "state.db").resolve()
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=5)) as db:
        rows = db.execute(
            "SELECT session_id, model, billing_provider, input_tokens, output_tokens, "
            "cache_read_tokens, first_seen, last_seen FROM session_model_usage"
        ).fetchall()
        has_messages = {"session_id", "role", "timestamp"} <= {
            r[1] for r in db.execute("PRAGMA table_info(messages)")
        }
        for session, model, provider, inp, out, cread, first, last in rows:
            if not isinstance(model, str) or model.strip().lower() not in _DEEPSEEK_V41_FLASH_MODELS:
                continue
            inp, out, cread = (max(0, int(v or 0)) for v in (inp, out, cread))
            if not (inp or out or cread):
                continue
            # Official off-peak USD/1M: input 0.15, cache hit 0.003, output 0.60.
            # https://api-docs.deepseek.com/quick_start/pricing ; peak = 2x.
            base = (inp * 0.15 + cread * 0.003 + out * 0.60) / 1_000_000.0
            first, last = valid(first), valid(last)
            if first is None:
                first = last
            if last is None:
                last = first
            fraction = 0.0
            if first is not None:
                start, end = min(first, last), max(first, last)
                initial = _deepseek_is_peak(start)
                mixed = initial != _deepseek_is_peak(end)
                peak_time, t, steps = 0.0, start, 0
                while t < end and steps < 24 * 366:
                    nxt = min((math.floor(t / 3600) + 1) * 3600, end)
                    peak = _deepseek_is_peak(t)
                    if peak:
                        peak_time += nxt - t
                    if peak != initial:
                        mixed = True
                    t = nxt
                    steps += 1
                fraction = 1.0 if initial else 0.0
                if mixed:
                    times = []
                    if has_messages:
                        times = [r[0] for r in db.execute(
                            "SELECT timestamp FROM messages WHERE session_id = ? AND role = 'assistant' "
                            "AND timestamp >= ? AND timestamp <= ?", (session, start, end)
                        ) if valid(r[0]) is not None]
                    if times:
                        fraction = sum(1 for v in times if _deepseek_is_peak(v)) / len(times)
                    elif t > start:
                        fraction = peak_time / (t - start)
            if isinstance(provider, str) and provider.strip().lower() == "custom:routerplus":
                # Boss specified that RouterPlus always charges the peak rate.
                fraction = 1.0
            estimates[(_label(model) or "unknown", _label(provider))] += base * (1.0 + fraction)
    return estimates


def _local_usage_rows():
    """Read this computer's local OMH model usage (main home + profile homes)."""
    try:
        from gateway_profiles import _usage_rows
    except Exception:
        return [], 0
    fresh = Path(os.environ.get("LOCALAPPDATA", "")) / "OMH-Stock-702" / "hermes-home"
    base_env = os.environ.get("HERMES_HOME")
    base = fresh if (fresh / "state.db").is_file() else (Path(base_env) if base_env else fresh)
    homes = [base]
    profiles_dir = base / "profiles"
    if profiles_dir.is_dir():
        try:
            homes.extend(sorted(p for p in profiles_dir.iterdir() if p.is_dir()))
        except OSError:
            pass
    rows, issues = [], 0
    for home in homes:
        if not (home / "state.db").is_file():
            continue
        try:
            estimates = _local_deepseek_estimates(home)
            for row in _usage_rows(home, "scar"):
                key = (row.get("model"), row.get("provider"))
                if key in estimates:
                    row["estimated"] = estimates[key]
                rows.append(row)
        except Exception:
            issues += 1
    return rows, issues


def fleet_graph_bots(bots):
    """Gateway map: SCAR desktop -> Retarded Hermes -> Slave 2, Slave 3, Slave 4.
    The built-in map has three columns. The first lane connects SCAR to
    Retarded Hermes; the second lane continues from Retarded Hermes to the
    slave bots and each slave's own chat categories."""
    by_name = {b.get("name"): dict(b) for b in bots}
    local_model, local_provider = _local_model()

    def fallback(key):
        return {
            "name": key, "display": LABELS[key], "host": "", "state": "offline",
            "model": local_model, "provider": local_provider, "version": "", "pid": None,
            "agents": 0, "omh": True, "files": [], "platforms": [],
        }

    brain = by_name.get("nuc1") or fallback("nuc1")
    brain["display"] = "Retarded Hermes"
    brain["platforms"] = []
    brain["state"] = "shared"
    brain["host"] = "scar"
    if not brain.get("model"):
        brain["model"], brain["provider"] = local_model, local_provider

    _scar_pid = _local_gateway_status()
    desktop = {
        "name": "scar", "display": "SCAR · personal desktop", "host": "SCAR",
        "state": "online", "model": local_model, "provider": local_provider, "version": "Fresh 7.0.2",
        "pid": _scar_pid, "agents": 1, "omh": True, "files": [],
        "platforms": [],
    }
    # The renderer uses the host's name as the root label and requires each root
    # to be online. This display-only continuation lets every slave be a bot node.
    continuation = {
        "name": "Retarded Hermes", "display": "Retarded Hermes", "host": "nuc1",
        "state": "online", "model": brain["model"], "provider": brain["provider"],
        "version": brain.get("version") or "", "pid": brain.get("pid"),
        "agents": 3, "omh": True, "files": [], "platforms": [],
    }
    workers = []
    for key in ("nuc2", "nuc3", "nuc4"):
        worker = by_name.get(key) or fallback(key)
        online = worker.get("state") == "online"
        worker["display"] = LABELS[key]
        worker["state"] = "shared"
        worker["host"] = continuation["name"]
        if not worker.get("model"):
            worker["model"], worker["provider"] = local_model, local_provider
        platforms = [dict(p) for p in worker.get("platforms") or [] if p.get("name") in FLEET_CHANNELS]
        for name in (SUBAGENT_CHANNEL, KANBAN_CHANNEL):
            if not any(p["name"] == name for p in platforms):
                platforms.append({"name": name, "state": "No recorded chats" if online else "offline"})
        if not online:
            platforms = [{"name": p["name"], "state": "offline"} for p in platforms]
        worker["platforms"] = platforms
        workers.append(worker)
    return [desktop, brain, continuation, *workers]


def open_fleet(alias):
    if alias == COMBINED:
        return CombinedFleetReader()
    return FleetReader(alias)

