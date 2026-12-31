import { esc, icon, spin } from "./art.js"
import { mark } from "./render.js"
import { modelLabel, distinctModelLabels } from "./modelLabel.js"
import { platformIcon } from "./gateway-icons.js"
import { botMark } from "./gateway-mark.js"
import { machineStrip } from "./gateway-machines.js"

const integer = new Intl.NumberFormat("en-US")
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const number = n => integer.format(n)
const count = (n, noun) => `${number(n)} ${noun}${n === 1 ? "" : "s"}`
const cash = n => n == null ? "—" : n > 0 && n < .01 ? "&lt;$0.01" : dollars.format(n)
const nameOf = bot => bot.display || bot.name

function heading(g, title, detail) {
  const options = g.bots.map(bot => {
    const label = bot.display && bot.display !== bot.name ? `${bot.display} · ${bot.name}` : bot.name
    return `<option value="${esc(bot.name)}"${g.scope === bot.name ? " selected" : ""}>${esc(label)}</option>`
  })
  return `<div class="gwi-title"><div><h2>${title}</h2><small>${detail}</small></div>
    <select data-gw="scope" aria-label="Filter by bot"><option value="">All bots</option>${options.join("")}</select></div>`
}

// Each leaf occupies one grid row. Keep connector positions proportional so
// a multi-platform bot stays centered between its first and last channel.
function branches(sizes) {
  const total = sizes.reduce((sum, size) => sum + size, 0)
  let offset = 0
  const paths = sizes.map(size => {
    const y = 100 * (offset + size / 2) / total
    offset += size
    return `<path vector-effect="non-scaling-stroke" d="M0 50 C48 50 52 ${y} 100 ${y}"/>`
  })
  return `<span class="gwi-links" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">${paths.join("")}</svg></span>`
}

function botNode(bot, label, detail, glyph, detailIcon = "", hint = detail) {
  const alias = label !== bot.name ? `<span class="gw-alias">@${esc(bot.name)}</span>` : ""
  return `<button class="gwi-node" data-gw="bot" data-key="${esc(bot.name)}" title="${esc(bot.name + " · " + hint)}">
    ${glyph}<span><span class="gw-bot-title"><b class="clip">${esc(label)}</b>${alias}</span>
    <small class="clip">${detailIcon}${esc(detail)}</small></span></button>`
}

function channelNode(profile, channel) {
  const { name, state, total } = channel
  const label = name.slice(0, 1).toUpperCase() + name.slice(1)
  const detail = state || "History only"
  const content = `${platformIcon(name)}<span><b class="clip">${esc(label)}</b>
    <small class="clip"><span class="gw-state gw-${esc(state || "history")}"><i></i>${esc(detail)}</span></small></span>`
  if (!total) return `<div class="gwi-node">${content}</div>`
  return `<button class="gwi-node" data-gw="filter" data-key="${esc(name)}" data-profile="${esc(profile)}"
    title="${esc(profile + " · " + label)} · ${count(total, "conversation")}">${content}
    <span class="gwi-count">${number(total)}${icon("right")}</span></button>`
}

function botBranch({ bot, channels }) {
  const model = bot.model || "No default model"
  const node = botNode(bot, nameOf(bot), modelLabel(model), botMark(bot.name), bot.model ? mark(bot.model, bot.provider) : "", model)
  if (!channels.length) {
    const files = bot.files?.length || 0
    return `<div class="gwi-bot">${node}<i></i>
      <button class="gwi-local" data-gw="bot" data-key="${esc(bot.name)}" title="No channel history · Open ${esc(bot.name)}">
        ${icon(files ? "file" : "agents")} ${files ? count(files, "profile file") : "View profile"}${icon("right")}</button></div>`
  }
  return `<div class="gwi-bot">${node}${branches(channels.map(() => 1))}
    <div class="gwi-channels">${channels.map(c => channelNode(bot.name, c)).join("")}</div></div>`
}

function gatewayLane(host, members, expanded) {
  members.sort((a, b) => b.total - a.total || b.channels.length - a.channels.length)
  const limit = 3
  // Keep the disclosure and its three visible routes in place. A large
  // roster must not push the host and the focused control off screen.
  const shown = members.slice(0, limit)
  const rest = expanded && members.length > limit
    ? `<div class="gwi-roster" role="group" aria-label="${esc(host?.name || "Unverified")} · More bots">
        ${members.slice(limit).map(botBranch).join("")}</div>` : ""
  const detail = host ? `PID ${host.pid} · ${count(members.length, "bot")}` : ""
  const gateway = host ? botNode(host, host.name, detail, icon("gateway")) :
    `<span class="gwi-offline">${icon("pause")}No verified gateway</span>`
  const toggle = members.length <= limit ? "" : `<button class="gwi-more" data-gw="cluster" data-key="${esc(host?.name || "@unverified")}"
    aria-expanded="${expanded}">${icon("down")}${expanded ? "Show fewer" : "Show " + count(members.length - limit, "more bot")}</button>`
  return `<div class="gwi-group"><div class="gwi-lane">${gateway}
    ${host ? branches(shown.map(m => m.channels.length || 1)) : "<i></i>"}
    <div>${shown.map(botBranch).join("")}</div></div>${toggle}${rest}</div>`
}

// History survives a gateway shutdown. Only draw the gateway edge when the
// profile reader verified which process serves this bot on this machine.
export function gatewayGraph(g) {
  const hosts = new Map(g.bots.filter(bot => bot.state === "online").map(bot => [bot.name, bot]))
  const bots = g.bots.filter(bot => !g.scope || bot.name === g.scope)
  const threads = g.threads.filter(t => !g.scope || t.profile === g.scope)
  const history = new Map()
  for (const t of threads) {
    if (!history.has(t.profile)) history.set(t.profile, new Map())
    const counts = history.get(t.profile)
    counts.set(t.platform, (counts.get(t.platform) || 0) + 1)
  }
  const groups = new Map()
  for (const bot of bots) {
    const host = hosts.get(bot.state === "online" ? bot.name : bot.state === "shared" ? bot.host : "")
    if (!groups.has(host)) groups.set(host, [])
    const counts = history.get(bot.name) || new Map()
    const states = new Map(bot.platforms.map(p => [p.name, p.state]))
    const channels = [...new Set([...counts.keys(), ...states.keys()])].map(name => ({
      name, total: counts.get(name) || 0, state: states.get(name),
    }))
    groups.get(host).push({ bot, channels, total: channels.reduce((sum, c) => sum + c.total, 0) })
  }
  const lanes = [...groups].sort(([a], [b]) => Number(!!b) - Number(!!a))
  const summary = [count(groups.size - Number(groups.has(undefined)), "gateway"), count(bots.length, "bot"),
    count(threads.length, "conversation")].join(" · ")
  const recent = threads.slice(0, 5).map(t => `<button data-gw="thread" data-key="${esc(t.id)}">
    ${platformIcon(t.platform)}<span><span class="clip">${esc(t.title || t.channel || t.platform)}</span>
    <small class="clip">${esc(t.profile)}</small></span>${icon("right")}</button>`)
  const detail = g.alias ? `SSH · Read only · ${esc(g.alias)} · ${summary}` : summary
  return `<section class="gwi gwi-network">${machineStrip(g)}${heading(g, "Gateway map", detail)}
    <div class="gwi-layout">${lanes.length ? `<div class="gwi-map">
      <div class="gwi-head"><span>${icon("gateway")}Gateway</span><span>${icon("agents")}Bot &amp; model</span><span>${icon("chat")}Platforms &amp; files</span></div>
      ${lanes.map(([host, members]) => gatewayLane(host, members, g.cluster === (host?.name || "@unverified"))).join("")}</div>` :
    `<p class="dim">${g.alias ? "No bots found on this machine." : "No local bots found."}</p>`}
    ${recent.length ? `<div class="gwi-recent"><h3>${icon("clock")} Recent conversations</h3>${recent.join("")}</div>` : ""}
    </div></section>`
}

function totals(rows) {
  const sum = { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, actual: null, estimated: null }
  for (const row of rows) {
    for (const key of Object.keys(sum)) {
      if (Number.isFinite(row[key])) sum[key] = (sum[key] ?? 0) + row[key]
    }
  }
  return sum
}

function breakdown(rows, sum) {
  const details = [
    ["Cache read", number(sum.cacheRead)], ["Cache write", number(sum.cacheWrite)],
    ["Reasoning", number(sum.reasoning)], ["Recorded", cash(sum.actual)], ["Estimated cost (DeepSeek API price)", cash(sum.estimated)],
  ]
  return `<div class="gwi-detail">
    <div class="gwi-stats">${details.map(([label, value]) => `<div><small>${label}</small><b>${value}</b></div>`).join("")}</div>
    ${rows.sort((a, b) => b.calls - a.calls).map(row => `<button class="gwi-row" data-gw="bot" data-key="${esc(row.profile)}">
      <span class="gwi-account">${botMark(row.profile)}<span class="clip">${esc(row.profile)}</span></span><span>${number(row.calls)}</span>
      <span>${number(row.input)}</span><span>${number(row.output)}</span>${icon("right")}</button>`).join("")}</div>`
}

// Provider names toggle (Usage tab). Saved in localStorage; default shows names.
export function providerNamesHidden() {
  try { return localStorage.getItem("omh.hideProviderNames") === "1" } catch { return false }
}
export function setProviderNamesHidden(hidden) {
  try { localStorage.setItem("omh.hideProviderNames", hidden ? "1" : "0") } catch {}
}
const PROVIDER_ALIASES = new Map([["custom:openkodo", 0], ["openkodo", 0], ["custom:routerplus", 1], ["routerplus", 1]])
function providerKey(row) {
  const provider = String(row.provider || "").toLowerCase()
  const host = String(row.baseHost || row.billingBaseUrl || "").toLowerCase()
  if (provider.includes("vercel") || host.includes("vercel")) return "Vercel"
  if (provider.includes("openkodo") || host.includes("openkodo")) return "OpenKodo"
  if (provider.includes("routerplus") || host.includes("routerplus")) return "RouterPlus"
  return row.provider || "Unknown provider"
}
function usageRange() {
  try { return localStorage.getItem("omh.usageRange") || "all" } catch { return "all" }
}
export function tokensPanelMode() {
  try {
    const v = localStorage.getItem("omh.usageTokensPanel")
    return (v === "compact" || v === "closed") ? v : "full"
  } catch { return "full" }
}
export function setTokensPanelMode(mode) {
  const v = (mode === "compact" || mode === "closed") ? mode : "full"
  try { localStorage.setItem("omh.usageTokensPanel", v) } catch {}
}
function inUsageRange(row, range) {
  if (!range || range === "all") return true
  const last = Number(row.last || row.first || 0)
  if (!last) return true
  const now = Date.now() / 1000
  const day = 86400
  if (range === "today") {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    return last >= start.getTime() / 1000
  }
  if (range === "7d") return last >= now - 7 * day
  if (range === "30d") return last >= now - 30 * day
  return true
}
function providerTotalsHtml(rows) {
  const hide = providerNamesHidden()
  const mode = tokensPanelMode()
  const groups = new Map()
  for (const row of rows) {
    const key = providerKey(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  if (!groups.has("Vercel")) groups.set("Vercel", [])
  const order = ["OpenKodo", "RouterPlus", "Vercel"]
  const keys = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b)
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    return a.localeCompare(b)
  })
  const alias = new Map()
  const label = key => {
    if (!hide) return key
    if (!alias.has(key)) alias.set(key, alias.size)
    return "Provider " + String.fromCharCode(65 + (alias.get(key) % 26))
  }
  const sumOf = list => {
    const sum = totals(list)
    const input = sum.input || 0
    const cache = sum.cacheRead || 0
    const output = sum.output || 0
    const total = input + cache + output
    const cost = Number.isFinite(sum.estimated) ? cash(sum.estimated) : (Number.isFinite(sum.actual) ? cash(sum.actual) : "—")
    return { calls: sum.calls || 0, input, cache, output, total, cost }
  }
  const grandSum = sumOf(rows)
  const range = usageRange()
  const opts = [["all","All time"],["today","Today"],["7d","Last 7 days"],["30d","Last 30 days"]].map(([v,t]) => `<option value="${v}" ${range===v?"selected":""}>${t}</option>`).join("")
  const modeBtns = `<span class="gwi-tmodes" role="group" aria-label="Tokens panel size">
    <button type="button" data-gw="tokensPanel" data-key="full" aria-pressed="${mode==="full"}">Full</button>
    <button type="button" data-gw="tokensPanel" data-key="compact" aria-pressed="${mode==="compact"}">Compact</button>
    <button type="button" data-gw="tokensPanel" data-key="closed" aria-pressed="${mode==="closed"}">Close</button>
  </span>`

  if (mode === "closed") {
    return `<div class="gwi-providers is-closed">
      <div class="gwi-providers-head gwi-head-click" data-gw="tokensPanel" data-key="full" role="button" tabindex="0" title="Click to expand Tokens by provider">
        <b>Tokens by provider <small class="gwi-closed-hint">(closed · click to open)</small></b>
        <span class="gwi-head-right">${modeBtns}</span>
      </div>
    </div>`
  }

  if (mode === "compact") {
    const chips = keys.map(k => {
      const m = sumOf(groups.get(k))
      return `<span class="gwi-pchip"><b>${esc(label(k))}</b> ${number(m.total)} tok · ${m.cost}</span>`
    }).join("")
    return `<div class="gwi-providers is-compact">
      <div class="gwi-providers-head">
        <b>Tokens by provider</b>
        <span class="gwi-head-right"><label>Date range <select data-gw="usageRange" aria-label="Usage date range">${opts}</select></label>${modeBtns}</span>
      </div>
      <div class="gwi-compact-bar">
        <span class="gwi-pchip gwi-pchip-grand"><b>Total</b> ${number(grandSum.total)} tok · ${number(grandSum.calls)} calls · ${grandSum.cost}</span>
        ${chips}
      </div>
    </div>`
  }

  const line = (name, m, cls) => `<div class="gwi-prow ${cls || ""}"><span title="${esc(name)}">${esc(name)}</span><span>${number(m.calls)}</span><span>${number(m.input)}</span><span>${number(m.cache)}</span><span>${number(m.output)}</span><span>${number(m.total)}</span><span>${m.cost}</span></div>`
  const body = keys.map(k => line(label(k), sumOf(groups.get(k)))).join("")
  const grand = line("Grand total", grandSum, "gwi-grand")
  return `<div class="gwi-providers is-full">
    <div class="gwi-providers-head">
      <b>Tokens by provider</b>
      <span class="gwi-head-right"><label>Date range <select data-gw="usageRange" aria-label="Usage date range">${opts}</select></label>${modeBtns}</span>
    </div>
    <div class="gwi-prow gwi-phead"><span>Provider</span><span>Calls</span><span>Input (uncached)</span><span>Cache-hit input</span><span>Output</span><span>Total tokens</span><span>Cost</span></div>
    ${body}${grand}
  </div>`
}
function providerLabel(provider) {
  const raw = provider || "Unknown provider"
  if (!providerNamesHidden()) return raw
  const k = String(raw).toLowerCase()
  if (!PROVIDER_ALIASES.has(k)) PROVIDER_ALIASES.set(k, PROVIDER_ALIASES.size)
  return "Provider " + String.fromCharCode(65 + (PROVIDER_ALIASES.get(k) % 26))
}
function providerCostLabel(i) {
  if (!providerNamesHidden()) return ["OpenKodo", "RouterPlus", "Other"][i]
  return "Provider " + String.fromCharCode(65 + i)
}

function usageRow({ key, rows, sum }, peak, expanded, label) {
  const { model, provider } = rows[0]
  const input = peak ? 100 * sum.input / peak : 0
  const output = peak ? 100 * sum.output / peak : 0
  return `<div class="gwi-model">
    <button class="gwi-row" data-gw="model" data-key="${esc(key)}" aria-expanded="${expanded}">
      <span class="gwi-name" title="${esc(model)}">${mark(model, providerNamesHidden() ? "" : provider)}<span><b class="clip">${esc(label || "Unknown model")}</b>
        <small class="clip">${esc(providerLabel(provider))} · ${count(rows.length, "bot")}</small></span></span>
      <span>${number(sum.calls)}</span><span>${number(sum.input)}</span><span>${number(sum.output)}</span>${icon("down")}
      <span class="gwi-bar" aria-hidden="true"><i style="width:${input}%"></i><i style="width:${output}%"></i></span>
    </button>${expanded ? breakdown(rows, sum) : ""}</div>`
}

export function gatewayUsage(g) {
  const title = heading(g, "Model usage", "All time · Machine history, including background calls")
  if (!g.usage) return `<section class="gwi">${title}<p class="row dim" role="status">${spin} Reading usage…</p></section>`
  const range = usageRange()
  const rows = g.usage.rows.filter(row => (!g.scope || row.profile === g.scope) && inUsageRange(row, range))
  const groups = new Map()
  for (const row of rows) {
    const key = JSON.stringify([row.provider, row.model])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  // Cache and reasoning counts can overlap input/output. Report them
  // separately in the detail view. Never substitute an estimate for a bill.
  const models = [...groups].map(([key, group]) => ({ key, rows: group, sum: totals(group) }))
  const volume = m => m.sum.input + m.sum.output
  models.sort((a, b) => volume(b) - volume(a) || b.sum.calls - a.sum.calls)
  const labels = distinctModelLabels(models.map(m => m.rows[0]))
  const peak = models.length ? volume(models[0]) : 0
  const providerCosts = [0, 0, 0]
  for (const row of rows) {
    if (Number.isFinite(row.estimated)) providerCosts[row.provider === "custom:openkodo" ? 0 : row.provider === "custom:routerplus" ? 1 : 2] += row.estimated
  }
  const providerCostNote = providerCosts.map((v, i) => providerCostLabel(i) + " $" + v.toFixed(v > 0 && v < 0.01 ? 4 : 2)).join(" · ")
  const hideNames = providerNamesHidden()
  const providerToggle = `<button type="button" class="gwi-provider-toggle" data-gw="providerNames" aria-pressed="${hideNames}" title="${hideNames ? "Show provider names" : "Hide provider names"}">${hideNames ? "Provider names: hidden" : "Provider names: shown"}</button>`
  const rateNote = hideNames ? "One provider is counted at 2× at all times; other providers: DeepSeek peak or off-peak rates by time." : "RouterPlus: 2× at all times; other providers: DeepSeek peak or off-peak rates by time."
  const sum = totals(rows)
  const summary = [
    ["Calls", number(sum.calls), "usage"], ["Input tokens", number(sum.input), "arrow"], ["Output tokens", number(sum.output), "arrow"],
    ["Recorded cost", cash(sum.actual), "review"], ["Estimated cost (DeepSeek API price)", cash(sum.estimated), "clock"],
  ]
  const warning = g.usage.issues ? `<p class="gwi-warning" role="status">Usage unavailable for ${count(g.usage.issues, "source")}.</p>` : ""
  return `<section class="gwi">${title}${warning}${!models.length ? '<p class="dim">No model usage recorded.</p>' :
    `<div class="gwi-summary"><div class="gwi-stats">
      ${summary.map(([label, value, glyph]) => `<div><small>${icon(glyph)}${label}</small><b>${value}</b></div>`).join("")}</div>
      <small>Costs cover known amounts only. Estimates can overlap recorded costs.</small><br><small>Estimated cost by provider: ${providerCostNote}. ${rateNote}</small></div>
    ${providerTotalsHtml(rows)}<div class="gwi-usage-tools">${providerToggle}</div>
    <label class="gw-model-search">${icon("search")}<input id="gw-model-find" data-gw="find-model" type="search" aria-label="Find model or provider" placeholder="${hideNames ? "Find model" : "Find model or provider"}" autocomplete="off"></label>
    <div class="gwi-list"><div class="gwi-row"><span>${hideNames ? "Model" : "Model &amp; provider"} (${number(models.length)})</span>
      <span>Calls</span><span>Input</span><span>Output</span></div>
      ${models.map((m, i) => usageRow(m, peak, g.model === m.key, labels[i])).join("")}<p class="gwi-none" hidden>No matching models.</p></div>`}</section>`
}
