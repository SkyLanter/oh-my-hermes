/* Astra Fleet Workflow Graph (Rose theme) — live OMH Desktop integration.
   Revert: remove fleet-graph-astra.* or set localStorage['omh.disableAstraGraph']='1'. */

import { Art } from "./fleet-graph-icons.js"
import { Sky } from "./fleet-graph-stars.js"
import { esc } from "./art.js"

const { icon, model } = Art
const FLEET_ALIASES = new Set(["all-nucs", "nuc1", "nuc2", "nuc3", "nuc4"])
const MODES = ["compact", "expanded", "collapsed"]
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : ""
const pad2 = n => String(n).padStart(2, "0")
const pressed = (el, on) => el && el.setAttribute("aria-pressed", String(Boolean(on)))
const integer = new Intl.NumberFormat("en-US")

export function isFleetGraphScope(g) {
  if (!g || !FLEET_ALIASES.has(g.alias || "")) return false
  try {
    if (localStorage.getItem("omh.disableAstraGraph") === "1") return false
  } catch {}
  return true
}

function modelHtml(name) {
  return '<span class="model">' + model + esc(name || "DeepSeek V4.1 Flash 1214") + "</span>"
}

function timeAgo(ts) {
  if (!ts || !Number.isFinite(ts)) return ""
  const diff = Math.max(0, Math.floor(Date.now() / 1000 - ts))
  if (diff < 60) return diff + "s ago"
  if (diff < 3600) return Math.floor(diff / 60) + "m ago"
  if (diff < 86400) return Math.floor(diff / 3600) + "h ago"
  return Math.floor(diff / 86400) + "d ago"
}

function fingerprint(data, alias) {
  if (!data) return "null:" + (alias || "")
  const leads = (data.leads || []).map(l => [
    l.id, l.online, l.activeAgents, l.runningCards, l.counts?.active, l.counts?.done, l.counts?.idle, l.counts?.failed,
    (l.chats || []).map(c => c.id + ":" + c.state).join(","),
  ].join("|")).join(";")
  return [alias || "", data.head?.online, data.head?.historyChats, data.summary?.conversationsTotal, leads].join("::")
}

let activeInstance = null

export function unmountFleetGraph() {
  if (!activeInstance) return
  activeInstance.destroy()
  activeInstance = null
}

export function mountFleetGraph(panel, data, opts = {}) {
  if (activeInstance && activeInstance.panel === panel && activeInstance.root.isConnected) {
    activeInstance.update(data, opts)
    return
  }
  unmountFleetGraph()
  activeInstance = createInstance(panel, data, opts)
}

function createInstance(panel, initialData, initialOpts) {
  const root = document.createElement("div")
  root.className = "gwi gwi-network fm fm-astra"
  root.innerHTML = `
    <div class="gwi-title fm-title">
      <div class="title">
        <div class="headline">
          <h2 class="fm-h2" id="graph-title">Fleet workflow</h2>
          <span class="live-badge"><i></i>Live</span>
          <span class="offline-badge" hidden></span>
        </div>
        <p class="fm-sub">Loading live fleet telemetry…</p>
      </div>
      <div class="fm-tools">
        <div class="filters" role="group" aria-label="Filter workflow">
          <button data-filter="all" aria-pressed="true">All</button>
          <button data-filter="working" aria-pressed="false">${icon("activity")}Working</button>
          <button data-filter="review" aria-pressed="false">${icon("review")}Review</button>
          <button data-filter="needs" aria-pressed="false">${icon("bell")}Needs you</button>
        </div>
        <span class="divider"></span>
        <div class="menu-wrap">
          <button id="density" class="picker fm-density" aria-expanded="false">
            ${icon("layers")}<span id="density-label" class="fm-density-label">Compact</span>${icon("down")}
          </button>
          <div hidden class="menu fm-views" role="group" aria-label="Subagent display">
            <button data-view="compact">${icon("layers")}Compact${icon("check")}</button>
            <button data-view="expanded">${icon("expand")}Expanded${icon("check")}</button>
            <button data-view="collapsed">${icon("compact")}Collapsed${icon("check")}</button>
          </div>
        </div>
        <button id="isolate" class="icon-button fm-isolate" title="Focus graph" aria-label="Focus graph" aria-pressed="false">${icon("full")}</button>
        <button id="inspector" class="icon-button fm-inspector" aria-label="Show node details" title="Show node details" hidden>${icon("panel")}</button>
      </div>
    </div>
    <div class="fm-layout">
      <section class="universe" aria-label="Fleet workflow graph">
        <div class="sky" aria-hidden="true"><div class="nebula"></div><div class="light"></div><canvas id="dust" class="fm-dust"></canvas></div>
        <div class="fm-scroll" id="scroll" tabindex="0" aria-label="Workflow map. Drag to pan. Control or Command plus mouse wheel to zoom.">
          <div class="fm-frame" id="frame"><div class="fm-stage" id="stage"></div></div>
        </div>
        <div class="map-controls">
          <div class="zoom capsule">
            <button class="icon-button" data-zoom="out" title="Zoom out (−)" aria-label="Zoom out">${icon("minus")}</button>
            <button id="zoomv" class="fm-zoomv" data-zoom="reset" title="Reset zoom (0)" aria-label="Reset zoom">100%</button>
            <button class="icon-button" data-zoom="in" title="Zoom in (+)" aria-label="Zoom in">${icon("plus")}</button>
            <span class="divider"></span>
            <button class="icon-button" data-zoom="fit" title="Fit workflow (F)" aria-label="Fit workflow">${icon("fit")}</button>
          </div>
          <div class="legend">
            <span><i class="key active"></i>Active</span><span><i class="key done"></i>Done</span><span><i class="key idle"></i>Idle</span>
            <button id="motion" class="icon-button capsule fm-motion" title="Pause motion" aria-label="Pause motion"></button>
          </div>
        </div>
        <button id="unfocus" class="icon-button fm-unfocus" aria-label="Exit focus mode" title="Exit focus mode (Esc)" hidden>${icon("exit")}</button>
        <div class="fm-tip" id="tip" role="tooltip" hidden></div>
      </section>
      <button class="fm-scrim" id="scrim" aria-label="Dismiss details" tabindex="-1"></button>
      <aside class="fm-details" id="details" aria-label="Node details">
        <header class="inspector-bar">
          <div>${icon("panel")}<h2>Node details</h2></div>
          <button id="close" class="icon-button fm-close" aria-label="Close details" title="Close details (Esc)">${icon("close")}</button>
        </header>
        <div class="fm-info" id="info"></div>
      </aside>
    </div>
  `

  panel.replaceChildren(root)

  const $ = (sel, base = root) => base.querySelector(sel)
  const $$ = (sel, base = root) => [...base.querySelectorAll(sel)]

  const stage = $(".fm-stage")
  const scroll = $(".fm-scroll")
  const frame = $(".fm-frame")
  const universe = $(".universe")
  const aside = $(".fm-details")
  const info = $(".fm-info")
  const tip = $(".fm-tip")
  const dustCanvas = $(".fm-dust")
  const motionBtn = $(".fm-motion")
  const subEl = $(".fm-sub")
  const offlineBadge = $(".offline-badge")
  const densityBtn = $(".fm-density")
  const densityLabel = $(".fm-density-label")
  const viewsMenu = $(".fm-views")
  const isolateBtn = $(".fm-isolate")
  const unfocusBtn = $(".fm-unfocus")
  const inspectorBtn = $(".fm-inspector")
  const zoomVal = $(".fm-zoomv")

  const small = matchMedia("(max-width: 1199px)")
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")

  let data = null
  let opts = initialOpts || {}
  let lastFp = ""
  let leads = []
  let nodes = {}
  const leadModes = { s2: "compact", s3: "compact", s4: "compact" }

  let selected = "s2"
  let chat = 0
  let filter = "all"
  let zoom = 1
  let fit = false
  let focusMode = false
  let beforeFocus = true
  let panelOpen = !small.matches
  let stageWidth = 1
  let stageHeight = 1
  let lastStageWidth = 0
  let lastStageHeight = 0
  let manualZoom = false
  let initial = true
  let sourceButton = null

  const leadById = id => leads.find(s => s.id === id)
  const getLead = id => leadById(String(id || "").split("-")[0])
  const accent = id => "lane-" + (getLead(id)?.id || id)

  function hostFilter() {
    const a = opts.alias || data?.scope || "all-nucs"
    if (a === "nuc2") return "s2"
    if (a === "nuc3") return "s3"
    if (a === "nuc4") return "s4"
    return "all"
  }
  const shown = () => {
    const hf = hostFilter()
    return leads.filter(s => hf === "all" || hf === s.id)
  }

  function glyph(id) {
    const g = nodes[id]?.glyph || "agents"
    return '<span class="fm-glyph glyph-' + g + '">' + icon(g) + "</span>"
  }
  function equalizer() {
    return '<span class="equalizer" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
  }
  function control(attr, symbol, hint) {
    return '<button class="icon-button" ' + attr + ' title="' + esc(hint) + '" aria-label="' + esc(hint) + '">' + icon(symbol) + "</button>"
  }
  function countsHtml(s) {
    if (!s.online) {
      return '<span class="fm-counts"><span class="c-idle"><i class="key idle"></i>Offline · unreachable</span></span>'
    }
    const items = [
      ["active", s.counts.active],
      ["done", s.counts.done],
      ["idle", s.counts.idle],
    ]
    if (s.counts.failed > 0) items.push(["failed", s.counts.failed])
    return '<span class="fm-counts">' + items.map(([k, v]) =>
      '<span class="c-' + k + '"><i class="key ' + k + '"></i>' + v + " " + k + "</span>"
    ).join("") + "</span>"
  }
  function chatObj(s, n) {
    return s.chats[n - 1] || null
  }
  function chatLabel(s, n) {
    const c = chatObj(s, n)
    const st = c ? cap(c.state) : "Idle"
    const t = c?.title ? " · " + c.title : ""
    return s.name + " · Subagent chat " + pad2(n) + " · " + st + t
  }

  function markupForField(s) {
    if (!s.online && s.chats.length === 0) {
      return '<div class="star-map" role="group" aria-label="' + esc(s.name) + ' offline">' +
        '<canvas aria-hidden="true"></canvas>' +
        '<div class="offline-empty"><span>Offline</span><small>Power on Slave 4 to reconnect</small></div></div>'
    }
    return '<div class="star-map" role="group" aria-label="' + esc(s.name) + ' subagent chats">' +
      '<canvas aria-hidden="true"></canvas>' +
      s.map.points.map(p =>
        '<button data-star="' + p.n + '" data-owner="' + s.id + '" class="star-target ' + p.state + '" ' +
        'aria-label="' + esc(chatLabel(s, p.n)) + '" tabindex="' + (p.n === 1 ? 0 : -1) + '" ' +
        'style="left:' + (100 * p.x) + "%;top:" + (100 * p.y) + '%"><span>' + pad2(p.n) + "</span></button>"
      ).join("") + "</div>"
  }

  function leadCard(s) {
    const mode = leadModes[s.id] || "compact"
    const folded = mode === "collapsed"
    const expanded = mode === "expanded"
    const isWorking = s.online && (s.counts.active > 0 || s.activeAgents > 0 || s.runningCards > 0)
    const badge = !s.online
      ? '<span class="offline-pill"><i></i>Offline</span>'
      : isWorking ? equalizer() : '<span class="offline-pill"><i></i>Idle</span>'
    return '<section class="lead-card ' + accent(s.id) + " " + mode + (s.online ? "" : " is-offline") + '" data-group="' + s.id + '" aria-label="' + esc(s.name) + '">' +
      '<button class="lead-header fm-node" data-id="' + s.id + '">' + glyph(s.id) +
      '<span class="fm-text"><span class="lead-name"><b>' + esc(s.name) + "</b><small>@" + esc(s.alias) + "</small></span>" +
      modelHtml(s.model) + "</span>" + badge + "</button>" +
      (folded
        ? '<button class="folded-toggle" data-toggle="' + s.id + '" aria-expanded="false"><span class="plus-count">+' + s.chats.length + "</span> Subagent chats " + icon("down") + "</button>"
        : '<div class="fan-title"><span>Subagent chats <span class="total">' + s.chats.length + "</span></span><div>" +
          control('data-expand="' + s.id + '" aria-pressed="' + expanded + '"', expanded ? "compact" : "expand", (expanded ? "Compact" : "Expand") + " " + s.name + " chats") +
          control('data-toggle="' + s.id + '" aria-expanded="true"', "up", "Collapse " + s.name + " chats") + "</div></div>" +
          markupForField(s)) +
      "<footer>" + countsHtml(s) + "</footer></section>"
  }

  function nodeHtml(id) {
    const kind = id.includes("-") ? id.split("-")[1] : id
    const meta = nodes[id]
    const s = getLead(id)
    const offClass = s && !s.online ? " is-offline" : ""
    let text = "<b>" + esc(meta.name) + "</b>"
    if (kind === "rh") {
      const hist = integer.format(data?.head?.historyChats || 0)
      text = '<span class="fm-text">' + text + "<small>Gateway <span>·</span> " + hist + ' history chats</small></span><i class="online"></i>'
    } else if (kind === "rev") {
      text = '<span class="fm-text"><span class="review-name">' + text + '<span class="test-tag">Test · High</span></span>' + modelHtml(data?.pipeline?.reviewerModel) + "</span>"
    } else if (kind === "scar" || kind === "dot") {
      text += "<small>" + esc(meta.label) + "</small>"
    }
    const aria = s ? ' aria-label="' + esc(meta.name + " · " + meta.label) + '"' : ""
    return '<button class="fm-node node k-' + kind + " " + accent(id) + offClass + '" data-id="' + id + '"' + aria + ">" + glyph(id) + text + "</button>"
  }

  const rhythms = [
    [14,36,17,48,35,210,17,31,16,46,34,37,17,31,16],
    [25,44,27,58,56,276,28,38,25,56,55,48,25,36,25],
    [45,52,41,65,86,336,44,44,37,64,88,56,35,42,44],
  ]
  const sum = list => list.reduce((a, b) => a + b, 0)
  function rhythm(h) {
    const [a, b] = h < sum(rhythms[1]) ? rhythms : rhythms.slice(1)
    const k = clamp((h - sum(a)) / (sum(b) - sum(a)), 0, 1)
    const r = a.map((n, i) => Math.round(n + (b[i] - n) * k))
    if (h >= sum(rhythms[0])) r[5] += Math.min(h, sum(rhythms[2])) - sum(r)
    return r
  }

  function layout() {
    const sw = scroll.clientWidth
    const sh = scroll.clientHeight
    if (!sw || !sh) return
    const group = shown()
    const count = group.length
    const r = rhythm(sh)
    const wide = group.some(s => leadModes[s.id] === "expanded")
    const flat = group.every(s => leadModes[s.id] === "collapsed")
    const gap = clamp(Math.round(sw * 0.028), 22, 42)
    const pad = clamp(Math.round(sw * 0.036), 24, 52)
    const cardW = count === 1
      ? clamp(Math.round(sw * (wide ? 0.54 : 0.44)), 300, wide ? 600 : 480)
      : wide
        ? clamp(Math.round((sw - pad * 2 - gap * (count - 1)) / count), 328, 456)
        : clamp(Math.round((sw - pad * 2 - gap * (count - 1)) / count), 258, 372)
    const rowW = count * cardW + (count - 1) * gap
    const w = Math.max(sw, rowW + pad * 2)
    const cx = Math.round(w / 2)
    const fanH = flat ? 152 : wide ? Math.max(r[5] + 74, 344) : r[5]
    const y = [r[0]]
    const heights = [r[1], r[3], fanH, r[7], r[9], r[11], r[13]]
    const gaps = [r[2], r[4], r[6], r[8], r[10], r[12]]
    heights.forEach((n, i) => { if (i) y.push(y[i - 1] + heights[i - 1] + gaps[i - 1]) })
    const h = y[6] + heights[6] + r[14]
    stageWidth = w
    stageHeight = h
    stage.style.width = w + "px"
    stage.style.height = h + "px"

    const boxes = {}
    const place = (el, x, top, width, height) => {
      if (!el) return
      Object.assign(el.style, { left: Math.round(x) + "px", top: Math.round(top) + "px", width: Math.round(width) + "px", height: Math.round(height) + "px" })
      boxes[el.dataset.id || el.dataset.group] = { x: x + width / 2, top, bottom: top + height, width, height }
    }
    const pill = clamp(Math.round(cardW * 0.66), 192, 232)
    const headW = clamp(Math.round(cardW * 0.84), 240, 294)
    const packW = clamp(Math.round(cardW * 0.54), 138, 178)
    const revW = clamp(Math.round(cardW * 0.8), 214, 272)
    place($('[data-id="scar"]', stage), cx - pill / 2, y[0], pill, heights[0])
    place($('[data-id="rh"]', stage), cx - headW / 2, y[1], headW, heights[1])
    const start = cx - rowW / 2
    group.forEach((s, i) => {
      const x = start + i * (cardW + gap)
      place($('[data-group="' + s.id + '"]', stage), x, y[2], cardW, fanH)
      place($('[data-id="' + s.id + '-pack"]', stage), x + (cardW - packW) / 2, y[3], packW, heights[3])
      place($('[data-id="' + s.id + '-rev"]', stage), x + (cardW - revW) / 2, y[4], revW, heights[4])
    })
    place($('[data-id="dot"]', stage), cx - pill / 2, y[5], pill, heights[5])
    place($('[data-id="done"]', stage), cx - clamp(Math.round(pill * 0.58), 112, 134) / 2, y[6], clamp(Math.round(pill * 0.58), 112, 134), heights[6])

    const curves = []
    const lights = []
    let signal = 0
    const join = (from, to, tone, role, fromShift = 0, toShift = 0, offline = false) => {
      const a = boxes[from]
      const b = boxes[to]
      if (!a || !b) return
      const x1 = a.x + fromShift, y1 = a.bottom, x2 = b.x + toShift, y2 = b.top, span = y2 - y1
      const c1 = y1 + span * 0.48, c2 = y2 - span * 0.46
      const d = Math.abs(x1 - x2) < 1
        ? "M " + x1 + " " + y1 + " L " + x2 + " " + y2
        : "M " + x1 + " " + y1 + " C " + x1 + " " + c1 + " " + x2 + " " + c2 + " " + x2 + " " + y2
      curves.push('<path class="edge t-' + tone + (offline ? " is-offline" : "") + '" data-role="' + role + '" d="' + d + '"/>')
      if (!offline && ["split", "pack", "review", "merge"].includes(role)) {
        const dur = (3.4 + (signal % 3) * 0.5).toFixed(2)
        const delay = (-signal * 0.87).toFixed(2)
        lights.push('<span class="signal t-' + tone + '" data-role="' + role + '" style="offset-path:path(\'' + d + "\');animation-duration:" + dur + "s;animation-delay:" + delay + 's"></span>')
        signal++
      }
    }
    join("scar", "rh", "pink", "entry")
    group.forEach((s, i) => {
      const side = count === 1 ? 0 : i - (count - 1) / 2
      const tone = s.id === "s2" ? "pink" : s.id === "s3" ? "violet" : "cyan"
      const off = !s.online
      join("rh", s.id, tone, "split", side * 40, 0, off)
      join(s.id, s.id + "-pack", tone, "pack", 0, 0, off)
      join(s.id + "-pack", s.id + "-rev", "violet", "review", 0, 0, off)
      join(s.id + "-rev", "dot", "violet", "merge", 0, side * 36, off)
    })
    join("dot", "done", "green", "finish")
    const svg = $(".edges", stage)
    svg.setAttribute("viewBox", "0 0 " + w + " " + h)
    svg.innerHTML = curves.join("")
    $("#signals", stage).innerHTML = lights.join("")

    if (fit || !manualZoom) {
      const auto = Math.min(sw / stageWidth, sh / stageHeight, 1)
      zoom = fit ? auto : (auto < 0.99 ? auto : 1)
    }
    scaleStage()
    if (initial || stageWidth !== lastStageWidth || stageHeight !== lastStageHeight) {
      scroll.scrollLeft = Math.max(0, (frame.offsetWidth - sw) / 2)
      scroll.scrollTop = Math.max(0, (frame.offsetHeight - sh) / 2)
      lastStageWidth = stageWidth
      lastStageHeight = stageHeight
      initial = false
    }
  }

  function scaleStage() {
    const fw = Math.round(stageWidth * zoom)
    const fh = Math.round(stageHeight * zoom)
    const w = Math.max(scroll.clientWidth, fw)
    const h = Math.max(scroll.clientHeight, fh)
    const offset = Math.round((w - fw) / 2)
    Object.assign(frame.style, { width: w + "px", height: h + "px" })
    Object.assign(stage.style, { left: offset + "px", top: Math.round((h - fh) / 2) + "px", transform: "scale(" + zoom + ")" })
    zoomVal.textContent = Math.round(zoom * 100) + "%"
    $('[data-zoom="in"]').disabled = zoom >= 2
    $('[data-zoom="out"]').disabled = zoom <= 0.3
    Sky.setScale(zoom)
  }

  function setZoom(action, clientX, clientY) {
    hideTip()
    const rect = scroll.getBoundingClientRect()
    const px = clientX === undefined ? rect.width / 2 : clientX - rect.left
    const py = clientY === undefined ? rect.height / 2 : clientY - rect.top
    const left = (scroll.scrollLeft + px - stage.offsetLeft) / zoom
    const top = (scroll.scrollTop + py - stage.offsetTop) / zoom
    manualZoom = true
    fit = action === "fit"
    if (fit) zoom = Math.min(scroll.clientWidth / stageWidth, scroll.clientHeight / stageHeight, 1)
    else if (action === "reset") zoom = 1
    else zoom = clamp(Math.round((zoom + (action === "in" ? 0.1 : -0.1)) * 100) / 100, 0.3, 2)
    scaleStage()
    scroll.scrollLeft = left * zoom + stage.offsetLeft - px
    scroll.scrollTop = top * zoom + stage.offsetTop - py
  }

  const fact = (symbol, name, value) => "<div><dt>" + icon(symbol) + esc(name) + "</dt><dd>" + value + "</dd></div>"
  function factsHtml(id) {
    const s = getLead(id)
    const c = s && chat ? chatObj(s, chat) : null
    const head = data?.head || {}
    const scar = data?.scar || {}
    const list = {
      scar: [
        ["computer", "Machine", "SCAR"],
        ["review", "Access", "Read only"],
        ["activity", "Status", scar.pid ? "Online · PID " + scar.pid : "Online"],
      ],
      rh: [
        ["computer", "Process", head.pid ? "PID " + head.pid : (head.online ? "Online" : "Offline")],
        ["database", "Storage", "File store"],
        ["history", "History", integer.format(head.historyChats || 0) + " chats"],
        ["agents", "Lead bots", String(leads.length) + " (" + leads.filter(l => l.online).length + " online)"],
      ],
      dot: [
        ["chat", "Role", "Review"],
        ["layers", "Inputs", leads.filter(l => l.online).length + " online slaves"],
        ["done", "Next", "Boss approval"],
      ],
      done: [
        ["review", "Approval", "Boss"],
        ["dot", "Previous stage", "Dot"],
        ["done", "Outcome", "Done"],
      ],
      lead: s ? [
        ["box", "Model", modelHtml(s.model)],
        ["bolt", "Reasoning", "Low"],
        ["fan", "Fan-out", "Up to 30 chats"],
        ["activity", "Active agents", s.online ? String(s.activeAgents) + (s.runningCards ? " (" + s.runningCards + " cards)" : "") : "Offline"],
        ["computer", "Process", s.pid ? "PID " + s.pid : (s.online ? "Online" : "Unreachable")],
        ["review", "Reviewer", "Test round · High"],
      ] : [],
      rev: [
        ["box", "Model", modelHtml(data?.pipeline?.reviewerModel)],
        ["bolt", "Reasoning", "High"],
        ["review", "Round", "Test"],
        ["agents", "Lead", esc(s?.name || "")],
        ["dot", "Next", "Dot"],
      ],
      pack: [
        ["agents", "Packed by", esc(s?.name || "")],
        ["fan", "Input", (s?.chats.length || 0) + " chats"],
        ["layers", "Output", "One package"],
        ["review", "Next", "Reviewer · High"],
      ],
      chat: [
        ["agents", "Lead", esc(s?.name || "")],
        ["box", "Model", modelHtml(s?.model)],
        ["bolt", "Reasoning", "Low"],
        ["layers", "Next", "Pack results"],
        ...(c?.updated ? [["history", "Updated", esc(timeAgo(c.updated))]] : []),
      ],
    }
    const key = chat ? "chat" : s ? id.split("-")[1] || "lead" : id
    return '<dl class="fm-facts">' + (list[key] || []).map(row => fact(...row)).join("") + "</dl>"
  }

  const statusPill = (state, label) =>
    '<span class="state ' + state + '">' + (state === "active" ? equalizer() : '<i class="key ' + state + '"></i>') + esc(label) + "</span>"

  function chatSection(s) {
    if (!s.online && s.chats.length === 0) {
      return '<section class="detail-section"><p class="explanation">' + esc(s.name) + ' is currently offline and unreachable on Tailscale. Power it on to resume live telemetry.</p></section>'
    }
    const mode = leadModes[s.id] || "compact"
    return '<section class="chats detail-section"><h3>Subagent chats <span class="total">' + s.chats.length + "</span>" +
      control('data-expand="' + s.id + '"', mode === "expanded" ? "compact" : "expand", mode === "expanded" ? "Compact chat map" : "Expand chat map") +
      '</h3><div class="d-chips" role="group" aria-label="Inspect subagent chat">' +
      s.chats.map((c, i) =>
        '<button class="chip ' + c.state + '" data-chat="' + (i + 1) + '" data-owner="' + s.id + '" aria-label="' + esc(chatLabel(s, i + 1)) + '" ' +
        'aria-pressed="' + (chat === i + 1) + '" title="' + esc(chatLabel(s, i + 1)) + '"><i class="key ' + c.state + '"></i>' + pad2(i + 1) + "</button>"
      ).join("") + "</div>" + countsHtml(s) + "</section>"
  }

  function runningCardsSection(s) {
    if (!s.leadCards || !s.leadCards.length) return ""
    return '<section class="detail-section"><h3>' + icon("kanban") + 'Running lead cards <span class="total">' + s.leadCards.length + "</span></h3>" +
      '<ul class="lead-cards-list">' + s.leadCards.map(c =>
        "<li><b>" + esc(c.title) + "</b><small>" + esc(c.board + " · " + c.status) + "</small></li>"
      ).join("") + "</ul></section>"
  }

  function historyList(s) {
    return '<ul class="history-list">' + (s.rows || []).map(([key, summary, total]) => {
      const name = String(key).startsWith("Kanban") ? "kanban" : String(key).startsWith("Worker") ? "chats" : "chat"
      return "<li>" + icon(name) + "<span><b>" + esc(key) + "</b><small>" + esc(summary) + "</small></span><em>" + integer.format(total || 0) + "</em></li>"
    }).join("") + "</ul>"
  }

  function workflowList(s) {
    const steps = [
      ["scar", "SCAR"],
      ["rh", "Retarded Hermes"],
      [s.id, s.name + " · Build · Low"],
      [s.id + "-pack", "Pack results"],
      [s.id + "-rev", "Reviewer · Test round · High"],
      ["dot", "Dot reviews"],
      ["done", "Done"],
    ]
    return '<details class="workflow detail-section"><summary>Workflow ' + icon("down") + "</summary><ol>" +
      steps.map(([id, label]) => '<li><button data-go="' + id + '" ' + (selected === id ? 'aria-current="step"' : "") + ">" + esc(label) + "</button></li>").join("") +
      "</ol></details>"
  }

  function relatedSection(list) {
    return '<section class="related detail-section"><h3>Connected nodes</h3>' + list.filter(id => nodes[id]).map(id =>
      '<button data-go="' + id + '" class="' + accent(id) + '">' + glyph(id) +
      "<span><b>" + esc(nodes[id].name) + "</b><small>" + esc(nodes[id].label) + "</small></span>" + icon("right") + "</button>"
    ).join("") + "</section>"
  }

  function renderDetails(keepScroll = false) {
    if (!nodes[selected]) selected = shown()[0]?.id || "rh"
    const previous = info.scrollTop
    const wasOpen = $(".workflow", info)?.open
    Sky.detach(info)
    const id = selected
    const s = getLead(id)
    const isLead = id === s?.id
    const meta = nodes[id]
    info.className = "fm-info " + accent(id)
    let head = ""
    let body = ""
    if (chat && s && chatObj(s, chat)) {
      const c = chatObj(s, chat)
      head = '<button data-go="' + s.id + '" class="back-lead">' + icon("left") + esc(s.name) + "</button>" +
        '<div class="preview"><canvas aria-hidden="true"></canvas></div>' +
        '<div class="chat-head"><h3>Subagent chat ' + pad2(chat) + "</h3>" + statusPill(c.state, cap(c.state)) + "</div>" +
        (c.title ? '<p class="chat-goal">' + esc(c.title) + "</p>" : "")
    } else {
      chat = 0
      const leadStatus = isLead
        ? (!s.online ? statusPill("offline", "Offline") : (s.counts.active > 0 || s.activeAgents > 0 ? statusPill("active", "Working") : statusPill("idle", "Idle")))
        : ""
      head = '<div class="identity">' + glyph(id) + "<div><h3>" + esc(meta.name) + "</h3><small>" +
        (isLead ? "@" + esc(s.alias) + " <span>·</span> " : "") + esc(meta.label) + "</small></div>" + leadStatus + "</div>"
    }
    if (s) {
      if (!isLead) body = relatedSection(id.endsWith("pack") ? [s.id, s.id + "-rev"] : [s.id + "-pack", "dot"])
      if (isLead) {
        body = runningCardsSection(s) + chatSection(s) +
          '<section class="detail-section history"><h3>' + icon("history") + "History</h3>" + historyList(s) + "</section>"
      }
      body += workflowList(s)
    } else {
      const refs = {
        scar: ["rh"],
        rh: ["scar", ...shown().map(l => l.id)],
        dot: [...shown().map(l => l.id + "-rev"), "done"],
        done: ["dot"],
      }
      if (id === "done") {
        const pending = data?.summary?.needsApproval || 0
        body += '<p class="explanation">' + (pending ? pending + " item(s) waiting for Boss approval." : "Boss approval is the final step. Every merge waits for Boss.") + "</p>"
      }
      body += relatedSection(refs[id] || [])
    }
    info.innerHTML = '<section class="detail-section identity-section">' + head + factsHtml(id) + "</section>" + body
    if (chat && s && s.map.points[chat - 1]) {
      const previewCanvas = $(".preview canvas", info)
      if (previewCanvas) Sky.attach(previewCanvas, s.map, s.map.points[chat - 1])
    }
    if (keepScroll && wasOpen && $(".workflow", info)) $(".workflow", info).open = true
    info.scrollTop = keepScroll ? previous : 0
  }

  function markSelected() {
    $$("[data-id]", stage).forEach(n => {
      const on = n.dataset.id === selected && !aside.hidden
      pressed(n, on)
      const item = n.closest(".lead-card") || n
      item.classList.toggle("selected", on)
    })
    $$("[data-star]", stage).forEach(b => {
      const active = b.dataset.owner === selected && +b.dataset.star === chat && !aside.hidden
      pressed(b, active)
    })
  }

  function setHighlights() {
    stage.dataset.filter = filter
    $$("[data-filter]").forEach(b => pressed(b, b.dataset.filter === filter))
    Sky.highlight(filter === "working")
  }

  function showPanel(open) {
    panelOpen = open
    aside.hidden = !open
    inspectorBtn.hidden = open
    inspectorBtn.setAttribute("aria-expanded", String(open))
    root.classList.toggle("panel-open", open)
    if (open && data) renderDetails()
    else Sky.detach(info)
    markSelected()
  }

  function select(id, n = 0, source = null, preservePanel = false) {
    if (!Object.hasOwn(nodes, id)) return
    if (source && stage.contains(source)) sourceButton = source
    selected = id
    chat = n
    if (focusMode) {
      focusMode = false
      root.classList.remove("focus-mode")
      updateFocusButton()
    }
    showPanel(preservePanel ? panelOpen && !small.matches : true)
    hideTip()
  }

  function reveal(id) {
    const target = $('[data-group="' + id + '"], [data-id="' + id + '"]', stage)
    if (!target) return
    const sr = scroll.getBoundingClientRect()
    const tr = target.getBoundingClientRect()
    scroll.scrollTo({
      left: scroll.scrollLeft + (tr.left + tr.width / 2) - (sr.left + sr.width / 2),
      top: scroll.scrollTop + (tr.top + tr.height / 2) - (sr.top + sr.height / 2),
      behavior: reduced.matches ? "auto" : "smooth",
    })
  }

  function setMode(mode, onlyId = null) {
    const targets = onlyId ? [leadById(onlyId)].filter(Boolean) : shown()
    targets.forEach(s => { leadModes[s.id] = mode })
    renderStage()
    if (panelOpen) renderDetails(true)
  }

  function updateFocusButton() {
    pressed(isolateBtn, focusMode)
    unfocusBtn.hidden = !focusMode
  }
  function toggleFocus() {
    focusMode = !focusMode
    if (focusMode) beforeFocus = panelOpen
    root.classList.toggle("focus-mode", focusMode)
    showPanel(focusMode ? false : beforeFocus)
    updateFocusButton()
  }

  function hideTip() { tip.hidden = true }
  function showTip(b) {
    const s = leadById(b.dataset.owner)
    const n = +b.dataset.star
    if (!s) return
    const c = chatObj(s, n)
    const box = b.getBoundingClientRect()
    const r = universe.getBoundingClientRect()
    tip.hidden = false
    tip.className = "fm-tip " + accent(s.id)
    const st = c?.state || "idle"
    const shortTitle = c?.title ? " <span>·</span> " + esc(c.title.slice(0, 42)) : ""
    tip.innerHTML = '<i class="key ' + st + '"></i>Chat ' + pad2(n) + " <span>·</span> " + cap(st) + shortTitle
    tip.style.left = clamp(box.left - r.left + box.width / 2 - tip.offsetWidth / 2, 6, r.width - tip.offsetWidth - 6) + "px"
    tip.style.top = (box.top - r.top < 44 ? box.bottom - r.top + 4 : box.top - r.top - tip.offsetHeight - 4) + "px"
  }

  function renderStage() {
    if (!data) return
    hideTip()
    Sky.detach(stage)
    const group = shown()
    stage.innerHTML =
      '<svg class="edges" aria-hidden="true"></svg><div id="signals" aria-hidden="true"></div>' +
      nodeHtml("scar") + nodeHtml("rh") +
      group.map(leadCard).join("") +
      group.map(s => nodeHtml(s.id + "-pack")).join("") +
      group.map(s => nodeHtml(s.id + "-rev")).join("") +
      nodeHtml("dot") + nodeHtml("done")
    layout()
    group.forEach(s => {
      const canvas = $('[data-group="' + s.id + '"] canvas', stage)
      if (canvas && s.map) Sky.attach(canvas, s.map)
    })
    const density = group.length && group.every(s => leadModes[s.id] === leadModes[group[0].id]) ? leadModes[group[0].id] : "mixed"
    densityLabel.textContent = cap(density)
    $$("[data-view]", viewsMenu).forEach(el => pressed(el, el.dataset.view === density))
    markSelected()
    setHighlights()
  }

  function applyData(nextData, nextOpts) {
    opts = nextOpts || opts
    if (!nextData || !nextData.fleet) {
      if (!data) {
        stage.innerHTML = '<div class="fm-loading">Reading live fleet workflow…</div>'
      }
      return
    }
    const fp = fingerprint(nextData, opts.alias)
    if (fp === lastFp) return
    lastFp = fp
    data = nextData

    // Build summary bar
    const sum = data.summary || {}
    subEl.innerHTML =
      "Read only <b>·</b> " + (sum.gatewaysOnline ?? 0) + "/" + (sum.gatewaysTotal ?? 4) + " gateways online" +
      " <b>·</b> " + (sum.botsTotal ?? 5) + " bots" +
      " <b>·</b> " + integer.format(sum.conversationsTotal || 0) + " conversations"
    const offlineList = sum.offlineSlaves || []
    if (offlineList.length) {
      offlineBadge.hidden = false
      offlineBadge.textContent = offlineList.join(", ") + " offline"
    } else {
      offlineBadge.hidden = true
    }

    // Build nodes & constellation maps
    nodes = {
      scar: { name: "SCAR", glyph: "computer", label: data.scar?.label || "Personal desktop" },
      rh: { name: "Retarded Hermes", glyph: "gateway", label: "Gateway" },
      dot: { name: "Dot", glyph: "dot", label: data.pipeline?.dotLabel || "Reviews results" },
      done: { name: "Done", glyph: "done", label: data.pipeline?.doneLabel || "Approved by Boss" },
    }
    leads = (data.leads || []).map(raw => {
      const states = (raw.chats || []).map(c => c.state)
      const lead = { ...raw, states }
      lead.map = Sky.constellation(lead)
      nodes[lead.id] = { name: lead.name, glyph: "lead" + lead.id[1], label: lead.online ? "Lead bot" : "Offline" }
      nodes[lead.id + "-pack"] = { name: "Pack results", glyph: "layers", label: lead.name + " · One package" }
      nodes[lead.id + "-rev"] = { name: "Reviewer", glyph: "review", label: lead.name + " · Test round" }
      return lead
    })

    // Ensure selected node stays valid for the current scope
    const visibleIds = new Set(["scar", "rh", "dot", "done"])
    shown().forEach(s => {
      visibleIds.add(s.id)
      visibleIds.add(s.id + "-pack")
      visibleIds.add(s.id + "-rev")
    })
    if (!visibleIds.has(selected)) {
      selected = shown()[0]?.id || "rh"
      chat = 0
    }

    renderStage()
    if (panelOpen) renderDetails(true)
  }

  // Motion controls handled by Sky.init (reduced-motion safe)

  // Event listeners (all cleaned up in destroy())
  function onClick(e) {
    const b = e.target.closest("button")
    const picker = b?.closest(".picker")
    if (picker === densityBtn) {
      const open = densityBtn.getAttribute("aria-expanded") === "false"
      densityBtn.setAttribute("aria-expanded", String(open))
      viewsMenu.hidden = !open
      return
    }
    densityBtn.setAttribute("aria-expanded", "false")
    viewsMenu.hidden = true
    if (!b) return
    const d = b.dataset
    if (d.view) { setMode(d.view); densityBtn.focus(); return }
    if (d.filter) {
      filter = d.filter
      setHighlights()
      if (filter === "working") {
        const s = getLead(selected) || shown().find(l => l.online) || shown()[0]
        if (s) select(s.id, 0, b, true)
      } else if (filter === "review") {
        select("dot", 0, b, true)
      } else if (filter === "needs") {
        select("done", 0, b, true)
      }
      return
    }
    if (d.zoom) { setZoom(d.zoom); return }
    if (b.classList.contains("fm-close") || b.classList.contains("fm-scrim")) { showPanel(false); return }
    if (b.classList.contains("fm-inspector")) { showPanel(true); return }
    if (b.classList.contains("fm-isolate") || b.classList.contains("fm-unfocus")) { toggleFocus(); return }
    
    if (d.id) { select(d.id, 0, b); return }
    if (d.go) { select(d.go); reveal(d.go); return }
    if (d.star || d.chat) {
      select(d.owner, +(d.star || d.chat), b)
      if (d.chat && !small.matches) reveal(d.owner)
      return
    }
    if (d.expand || d.toggle) {
      const s = leadById(d.expand || d.toggle)
      if (!s) return
      const cur = leadModes[s.id] || "compact"
      const next = d.expand ? (cur === "expanded" ? "compact" : "expanded") : (cur === "collapsed" ? "compact" : "collapsed")
      setMode(next, s.id)
    }
  }

  let drag = null
  function onPointerDown(e) {
    if (e.button !== 0 || e.target.closest("button")) return
    drag = { x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop }
    scroll.classList.add("dragging")
    scroll.setPointerCapture(e.pointerId)
  }
  function onPointerMove(e) {
    if (!drag) return
    scroll.scrollLeft = drag.left - (e.clientX - drag.x)
    scroll.scrollTop = drag.top - (e.clientY - drag.y)
  }
  function onPointerUp() {
    drag = null
    scroll.classList.remove("dragging")
  }
  function onWheel(e) {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    setZoom(e.deltaY < 0 ? "in" : "out", e.clientX, e.clientY)
  }
  function onMouseOver(e) {
    const b = e.target.closest("[data-star]")
    if (b) showTip(b)
  }
  function onMouseOut(e) {
    if (e.target.closest("[data-star]")) hideTip()
  }
  function onKeyDown(e) {
    if (!root.isConnected || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target.closest("input, textarea, select")) return
    const key = e.key
    if (key === "Escape") {
      if (densityBtn.getAttribute("aria-expanded") === "true") {
        densityBtn.setAttribute("aria-expanded", "false")
        viewsMenu.hidden = true
      } else if (focusMode) toggleFocus()
      else if (panelOpen) showPanel(false)
      hideTip()
      return
    }
    if (["ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"].includes(key) && document.activeElement?.dataset?.star) {
      e.preventDefault()
      const b = document.activeElement
      const all = $$("[data-star]", b.parentElement)
      const delta = (key === "ArrowRight" || key === "ArrowDown") ? 1 : -1
      const next = (+b.dataset.star - 1 + delta + all.length) % all.length
      all.forEach((t, i) => { t.tabIndex = i === next ? 0 : -1 })
      all[next].focus()
      return
    }
    if (key === "f" || key === "F") { e.preventDefault(); setZoom("fit") }
    else if (key === "0") { e.preventDefault(); setZoom("reset") }
    else if (key === "+" || key === "=") { e.preventDefault(); setZoom("in") }
    else if (key === "-") { e.preventDefault(); setZoom("out") }
  }

  root.addEventListener("click", onClick)
  scroll.addEventListener("pointerdown", onPointerDown)
  scroll.addEventListener("pointermove", onPointerMove)
  scroll.addEventListener("pointerup", onPointerUp)
  scroll.addEventListener("pointercancel", onPointerUp)
  scroll.addEventListener("wheel", onWheel, { passive: false })
  stage.addEventListener("mouseover", onMouseOver)
  stage.addEventListener("mouseout", onMouseOut)
  document.addEventListener("keydown", onKeyDown)

  const stopSky = Sky.init(universe, motionBtn, dustCanvas)
  showPanel(panelOpen)

  const ro = new ResizeObserver(() => {
    if (data) layout()
  })
  ro.observe(scroll)

  applyData(initialData, initialOpts)

  return {
    panel,
    root,
    update: applyData,
    destroy() {
      ro.disconnect()
      if (typeof stopSky === "function") stopSky()
      Sky.detach(root)
      root.removeEventListener("click", onClick)
      scroll.removeEventListener("pointerdown", onPointerDown)
      scroll.removeEventListener("pointermove", onPointerMove)
      scroll.removeEventListener("pointerup", onPointerUp)
      scroll.removeEventListener("pointercancel", onPointerUp)
      scroll.removeEventListener("wheel", onWheel)
      stage.removeEventListener("mouseover", onMouseOver)
      stage.removeEventListener("mouseout", onMouseOut)
      document.removeEventListener("keydown", onKeyDown)
      if (root.isConnected) root.remove()
    },
  }
}
