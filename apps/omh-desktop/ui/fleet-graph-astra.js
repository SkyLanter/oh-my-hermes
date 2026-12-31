// 1:1 Astra Rose v3 live fleet graph (Shadow DOM host bridge)
import { mountAstraV3 } from "./astra-v3/astra-v3-mount.js"

const VALID_NODES = new Set(["scar","rh","s2","s2-pack","s2-rev","s3","s3-pack","s3-rev","s4","s4-pack","s4-rev","dot","done"])
const VALID_HOSTS = new Set(["scar","rh","s2","s3","s4"])
const VALID_STATES = new Set(["active","idle","failed","done"])

let hostPanel = null
let containerEl = null
let instance = null
let lastSentTime = 0

export function isFleetGraphScope(g) {
  // "Show on graph" for one bot sets g.scope; that per-bot view keeps the bot graph.
  if (g?.scope) return false
  const alias = String(g?.alias || "").toLowerCase()
  return !alias || alias === "all-nucs" || alias === "all" || alias === "fleet"
}

function normalizeSnapshot(raw) {
  if (!raw || typeof raw !== "object") return null
  const v2 = raw.v2 || {}
  const leadsById = new Map((raw.leads || []).map(l => [l.id, l]))
  const machines = {}
  for (const id of ["scar", "rh", "s2", "s3", "s4"]) {
    const m = v2.machines?.[id] || {}
    const lead = leadsById.get(id)
    const online = id === "scar" ? true : Boolean(lead ? lead.online : (id === "rh" ? raw.head?.online : m.online))
    let ram = null
    if (online && typeof m.ram === "number" && Number.isFinite(m.ram)) {
      ram = Math.max(0, Math.min(100, Math.round(m.ram)))
    }
    const rawChats = lead?.chats || lead?.states || []
    const chats = online ? rawChats.slice(0, 30).map(item => {
      const st = typeof item === "string" ? item : item?.state
      return { state: VALID_STATES.has(st) ? st : "idle", job: item?.job || undefined }
    }) : []
    machines[id] = { online, ram, chats }
  }
  const jobs = (v2.jobs || []).map(j => {
    const host = VALID_HOSTS.has(j.host) ? j.host : "rh"
    const node = VALID_NODES.has(j.node) ? j.node : host
    const progress = Number.isFinite(Number(j.progress)) ? Math.max(0, Math.min(100, Math.round(Number(j.progress)))) : 0
    const idle = Number.isFinite(Number(j.idle)) ? Math.max(0, Math.round(Number(j.idle))) : 0
    return {
      id: String(j.id || "job"),
      title: String(j.title || j.id || "Task"),
      node,
      host,
      progress,
      idle
    }
  })
  const packets = (v2.packets || []).filter(p => Array.isArray(p) && p.length >= 3).map(p => [String(p[0]), String(p[1]), String(p[2])])
  const nowMs = Math.max(Date.now(), lastSentTime + 1, Number(v2.time) || 0)
  lastSentTime = nowMs
  const hist = raw.head?.historyChats
  return {
    time: nowMs,
    history: Number.isSafeInteger(hist) ? hist : null,
    machines,
    jobs,
    packets
  }
}

export function mountFleetGraph(panel, data) {
  if (!panel) return
  if (hostPanel !== panel || !containerEl || !containerEl.isConnected || !instance) {
    unmountFleetGraph()
    hostPanel = panel
    panel.innerHTML = ""
    panel.style.padding = "0"
    panel.style.overflow = "hidden"
    containerEl = document.createElement("div")
    containerEl.className = "astra-v3-host"
    containerEl.setAttribute("data-palette", "rose")
    containerEl.style.cssText = "width:100%;height:100%;display:block;overflow:hidden;"
    panel.append(containerEl)
    instance = mountAstraV3(containerEl)
  }
  if (data) {
    const snap = normalizeSnapshot(data)
    if (snap) instance.receive(snap)
  }
}

export function unmountFleetGraph() {
  if (instance) { try { instance.unmount() } catch {} instance = null }
  if (containerEl) { containerEl.remove(); containerEl = null }
  if (hostPanel) { hostPanel.style.padding = ""; hostPanel.style.overflow = ""; hostPanel = null }
}
