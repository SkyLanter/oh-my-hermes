// Live data for the Rose Tide phone page. Reads the omher store (bridge over the phone relay) and the fleet feed
// served by the Rust phone helper. Nothing here invents data.
import { phonePage, remoteOnly } from "../../app/remote";
import { getStore, selectAsks, selectSidebarBots } from "../../state/store";
import type { ChatItem, Step } from "../../state/store";
import { threadKey } from "../../threads/types";
import { chipsFor } from "../../chat/parts/Attach";

type AnyRec = Record<string, unknown>;

const E = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface FleetMachine {
  id: string;
  name: string;
  online: boolean;
  gateway: string;
  active_agents: number;
  updated: number;
  sessions: FleetSession[];
  tasks: FleetTask[];
}
export interface FleetSession {
  id: string;
  source: string;
  title: string;
  preview: string;
  updated: number;
  started_at: number;
  children: number;
  messages: number;
}
export interface FleetTask {
  id: string;
  board: string;
  title: string;
  status: string;
  assignee: string;
  created_at: number;
}
export interface FleetFeed {
  at: number;
  machines: FleetMachine[];
}

const fleet: { feed: FleetFeed | null; error: string; sessions: Map<string, AnyRec> } = { feed: null, error: "", sessions: new Map() };

async function pollFleet() {
  try {
    const r = await fetch("/rose/fleet", { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) throw new Error("fleet " + r.status);
    fleet.feed = (await r.json()) as FleetFeed;
    fleet.error = "";
  } catch (e) {
    fleet.error = e instanceof Error ? e.message : String(e);
  }
  (window as unknown as { ROSE?: { refresh(): void } }).ROSE?.refresh();
}

export async function fleetSession(machine: string, sid: string): Promise<AnyRec | null> {
  const key = machine + "/" + sid;
  try {
    const r = await fetch("/rose/session?machine=" + encodeURIComponent(machine) + "&id=" + encodeURIComponent(sid), { cache: "no-store" });
    if (!r.ok) return fleet.sessions.get(key) ?? null;
    const j = (await r.json()) as AnyRec;
    fleet.sessions.set(key, j);
    return j;
  } catch {
    return fleet.sessions.get(key) ?? null;
  }
}

const clock = (ts: number | null | undefined) => {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: false }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const ago = (ts: number | null | undefined) => {
  if (!ts) return "";
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return Math.round(s / 86400) + " d ago";
};

/** Minimal, safe markdown: paragraphs, bold, italic, inline code, fenced code, lists, links. Mermaid fences are
 *  drawn by the diagram renderer when it has loaded. */
export function md(src: string, diagram: (code: string) => string | null): string {
  const lines = String(src ?? "").replace(/\r/g, "").split("\n");
  let html = "";
  let para: string[] = [];
  let list: string[] | null = null;
  const inline = (t: string) =>
    E(t)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const flush = () => {
    if (para.length) html += "<p>" + para.map(inline).join("<br>") + "</p>";
    para = [];
    if (list) html += "<ul>" + list.map((l) => "<li>" + inline(l) + "</li>").join("") + "</ul>";
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^```\s*([\w-]*)/.exec(line);
    if (fence) {
      flush();
      const lang = fence[1].toLowerCase();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      const code = body.join("\n");
      const drawn = lang === "mermaid" ? diagram(code) : null;
      html += drawn ?? "<pre>" + E(code) + "</pre>";
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      if (para.length) flush();
      list ??= [];
      list.push(line.replace(/^\s*([-*]|\d+\.)\s+/, ""));
      continue;
    }
    if (/^#{1,6}\s+/.test(line)) {
      flush();
      html += "<p><b>" + inline(line.replace(/^#{1,6}\s+/, "")) + "</b></p>";
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (list) flush();
    para.push(line);
  }
  flush();
  return html;
}

const plain = (t: string) =>
  String(t ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function startLive(): void {
  const store = getStore();
  store.actions.phonePin(null);
  const opened = new Set<string>();

  const bots = () => selectSidebarBots(store.getState());
  const hermes = () => bots().find((b) => b.name === "default") ?? bots().find((b) => !b.host) ?? null;

  const kindOf = (name: string): "h" | "dot" | "slave" | "reviewer" | "bot" => {
    const b = bots().find((x) => x.name === name);
    const label = (b?.display_name || name).toLowerCase();
    if (name === hermes()?.name) return "h";
    if (/reviewer/.test(label) || /reviewer/.test(name)) return "reviewer";
    if (/^slave\s*\d/.test(label)) return "slave";
    if (/\bdot\b/.test(label)) return "dot";
    return "bot";
  };

  const machineOf = (name: string): FleetMachine | null => {
    const b = bots().find((x) => x.name === name);
    if (!b || !fleet.feed) return null;
    const peer = b.host?.peer;
    const label = b.host?.label || b.display_name;
    return (
      fleet.feed.machines.find((m) => (peer && m.id === peer) || m.name === label || m.name === b.display_name) ?? null
    );
  };

  const chatOf = (key: string) => store.getState().chats[key];

  const ensureOpen = (bot: string, thread: string | null) => {
    const key = thread ? threadKey(bot, thread) : bot;
    if (opened.has(key)) return;
    opened.add(key);
    const a = store.actions;
    if (thread) void a.openThread(bot, thread).catch(() => opened.delete(key));
    else void a.selectBot(bot).catch(() => opened.delete(key));
    void a.loadThreads(bot).catch(() => undefined);
  };

  const stepsOf = (items: ChatItem[]): Step[] => {
    const out: Step[] = [];
    for (const it of items) {
      if (it.kind === "activity") out.push(...it.turn.steps);
      if ((it.kind === "user" || it.kind === "assistant") && it.workLog) {
        for (const w of it.workLog) if (w.kind === "activity") out.push(...w.turn.steps);
      }
    }
    const seen = new Set<string>();
    return out.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const ROSE = {
    refresh: () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const w = window as unknown as { roseRender?: () => void };
        w.roseRender?.();
      }, 120);
    },
    known(id: string) {
      if (id === "dot") return true;
      if (/^fleet:/.test(id)) return true;
      return bots().some((b) => b.name === id) || !store.getState().botsRead;
    },
    writable(id: string) {
      return kindOf(id) === "h";
    },
    name(id: string) {
      if (id === "dot") return "Dot";
      if (id.startsWith("fleet:")) {
        const [, m, sid] = id.split(":");
        const mm = fleet.feed?.machines.find((x) => x.id === m);
        const s = mm?.sessions.find((x) => x.id === sid);
        return s?.title || (mm?.name ?? m) || id;
      }
      const b = bots().find((x) => x.name === id);
      return b?.display_name || id;
    },
    connBadge() {
      const c = store.getState().conn;
      return c === "open" ? '<span class="smallBadge green"><i class="dotmark green"></i>Live</span>' : '<span class="smallBadge gray"><i class="dotmark gray"></i>' + E(c === "connecting" ? "Connecting" : "Offline") + "</span>";
    },
    clock,
    ago,
    E,
    md,
    bots,
    hermes,
    kindOf,
    machineOf,
    fleet: () => fleet,
    chatOf,
    loadNative: () => import('./native'),
    phonePage,
    remoteOnly,
    asks: () => selectAsks(store.getState()),
    ensureOpen,
    async sharedThread() {
      const bot = "default";
      await store.actions.loadThreads(bot);
      const rows = store.getState().threads[bot] ?? [];
      const response = await fetch("/rose/shared-thread", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rows.map(row => row.thread)),
      });
      if (!response.ok) return null;
      const index = await response.json();
      const matched = Number.isInteger(index) ? rows[index] ?? null : null;
      if (matched) store.actions.phonePin(matched.thread);
      return matched;
    },
    stepsOf,
    store,
    threadKey,
    chipsFor,
    async saveProfile(bot: string, v: { name: string; description: string; title?: string; avatar?: string | null }) {
      const r = await fetch("/rose/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bot, ...v }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; ok?: boolean };
      if (!r.ok || j.error) throw new Error(j.error || "Save failed");
      return "Profile saved";
    },
    plain,
    fleetSession,
  };
  (window as unknown as { ROSE: typeof ROSE }).ROSE = ROSE;
  void pollFleet();
  setInterval(() => void pollFleet(), 4000);
  const sync = (force: boolean) => {
    if (!document.hidden && navigator.onLine) void store.actions.refreshPhonePin(force);
  };
  setInterval(() => sync(false), 6000);
  document.addEventListener("visibilitychange", () => sync(true));
  window.addEventListener("pageshow", () => sync(true));
  window.addEventListener("online", () => sync(true));
  store.subscribe(() => ROSE.refresh());
}
