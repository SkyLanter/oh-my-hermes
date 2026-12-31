// 1:1 Astra Rose v3 Shadow DOM mount (verbatim Astra CSS/HTML/JS, live data only)
const BODY_HTML = "\n  <div class=\"gw proto\" id=\"gateway\">\n    <header class=\"gw-top\">\n      <button id=\"home\" class=\"gw-home\" aria-label=\"Gateway overview\" title=\"Gateway overview\">\n        <span data-icon=\"left\"></span><img src=\"./astra-v3/assets/wing.svg\" alt=\"\"><strong>Gateway</strong>\n      </button>\n      <nav aria-label=\"Gateway views\" id=\"tabs\"></nav>\n      <div class=\"gw-tools\">\n        <div class=\"menu-wrap\">\n          <button id=\"host\" class=\"picker\" aria-controls=\"hosts\" aria-expanded=\"false\">\n            <span data-icon=\"computer\"></span><span id=\"host-label\">all-nucs</span><span data-icon=\"down\"></span>\n          </button>\n          <div hidden class=\"menu\" id=\"hosts\" role=\"group\" aria-label=\"Machine\"></div>\n        </div>\n        <span class=\"divider\"></span>\n        <span class=\"gw-status\" title=\"Example connection status\"><i></i>Simulation</span>\n        <button class=\"icon-button\" id=\"refresh\" aria-label=\"Refresh view\" title=\"Refresh view\"><span data-icon=\"refresh\"></span></button>\n      </div>\n    </header>\n    <main class=\"gwi gwi-network fm\" id=\"panel\">\n      <div class=\"gwi-title fm-title\">\n        <div class=\"title\">\n          <div class=\"headline\">\n            <h2 id=\"graph-title\">Fleet workflow</h2>\n            <span class=\"example\"><span data-icon=\"flask\"></span>Example state</span>\n          </div>\n          <p>SSH <b>·</b> Read only <b>·</b> 2 gateways <b>·</b> 6 bots <b>·</b> 649 conversations</p>\n        </div>\n        <div class=\"fm-tools\">\n          <div class=\"filters\" role=\"group\" aria-label=\"Filter workflow\">\n            <button data-filter=\"all\" aria-pressed=\"true\">All</button>\n            <button data-filter=\"working\" aria-pressed=\"false\"><span data-icon=\"activity\"></span>Working</button>\n            <button data-filter=\"review\" aria-pressed=\"false\"><span data-icon=\"review\"></span>Review</button>\n            <button data-filter=\"needs\" aria-pressed=\"false\"><span data-icon=\"bell\"></span>Needs you</button>\n          </div>\n          <span class=\"divider\"></span>\n          <div class=\"menu-wrap\">\n            <button id=\"density\" aria-controls=\"views\" aria-expanded=\"false\" class=\"picker\">\n              <span data-icon=\"layers\"></span><span id=\"density-label\">Compact</span><span data-icon=\"down\"></span>\n            </button>\n            <div class=\"menu\" id=\"views\" role=\"group\" aria-label=\"Subagent display\" hidden></div>\n          </div>\n          <button class=\"icon-button\" id=\"isolate\" title=\"Focus graph\" aria-label=\"Focus graph\" aria-pressed=\"false\"><span data-icon=\"full\"></span></button>\n          <button class=\"icon-button\" id=\"inspector\" aria-label=\"Show node details\" title=\"Show node details\" aria-controls=\"details\" hidden><span data-icon=\"panel\"></span></button>\n        </div>\n      </div>\n      <div class=\"fm-layout\">\n        <section class=\"universe\" aria-labelledby=\"graph-title\" id=\"universe\">\n          <div class=\"sky\" aria-hidden=\"true\"><div class=\"nebula\"></div><div class=\"light\"></div><canvas id=\"dust\"></canvas></div>\n          <div id=\"scroll\" tabindex=\"0\" aria-label=\"Workflow map. Drag to pan. Control or Command plus mouse wheel to zoom.\">\n            <div id=\"frame\"><div class=\"fm-stage\" id=\"stage\"></div></div>\n          </div>\n          <div class=\"map-controls\">\n            <div class=\"zoom capsule\">\n              <button class=\"icon-button\" data-zoom=\"out\" title=\"Zoom out (−)\" aria-label=\"Zoom out\"><span data-icon=\"minus\"></span></button>\n              <button id=\"zoomv\" data-zoom=\"reset\" title=\"Reset zoom (0)\" aria-label=\"Reset zoom\">100%</button>\n              <button class=\"icon-button\" data-zoom=\"in\" title=\"Zoom in (+)\" aria-label=\"Zoom in\"><span data-icon=\"plus\"></span></button>\n              <span class=\"divider\"></span>\n              <button class=\"icon-button\" data-zoom=\"fit\" title=\"Fit workflow (F)\" aria-label=\"Fit workflow\"><span data-icon=\"fit\"></span></button>\n            </div>\n            <div class=\"legend\"><button class=\"capsule\" id=\"skySwitch\" title=\"Switch nebula\"></button>\n              <span><i class=\"key active\"></i>Active</span><span><i class=\"key done\"></i>Done</span><span><i class=\"key idle\"></i>Idle</span>\n              <button id=\"motion\" class=\"icon-button capsule\" title=\"Pause motion\" aria-label=\"Pause motion\"></button>\n            </div>\n          </div>\n          <button class=\"icon-button\" id=\"unfocus\" aria-label=\"Exit focus mode\" title=\"Exit focus mode (Esc)\" hidden><span data-icon=\"exit\"></span></button>\n          <div id=\"tip\" role=\"tooltip\" hidden></div>\n        </section>\n        <button id=\"scrim\" aria-label=\"Dismiss details\" tabindex=\"-1\"></button>\n        <aside class=\"fm-details\" id=\"details\" aria-label=\"Node details\" hidden>\n          <header class=\"inspector-bar\">\n            <div><span data-icon=\"panel\"></span><h2>Node details</h2></div>\n            <button id=\"close\" class=\"icon-button\" aria-label=\"Close details\" title=\"Close details (Esc)\"><span data-icon=\"close\"></span></button>\n          </header>\n          <div id=\"info\"></div>\n        </aside>\n      </div>\n    </main>\n  </div>\n  <dialog id=\"sheet\" aria-labelledby=\"sheet-title\"></dialog>\n  <div id=\"notice\" role=\"status\"></div>\n  <noscript>Enable JavaScript to view the fleet graph.</noscript>\n";
export function mountAstraV3(hostEl) {
  const _sr = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
  _sr.innerHTML =
    '<link rel="stylesheet" href="./astra-v3/app/dag.css">' +
    '<link rel="stylesheet" href="./astra-v3/app/gateway-insights.css">' +
    '<link rel="stylesheet" href="./astra-v3/app/themes.css">' +
    '<link rel="stylesheet" href="./astra-v3/proto.css">' +
    '<link rel="stylesheet" href="./astra-v3/flow.css">' +
    BODY_HTML;
  const api = { receive: () => {}, fit: () => {}, _cleanup: [] };
/* Local, stroke-based substitutes for the desktop shell's icon and bot helpers. */
const Art = (() => {
  const paths = {
    left: 'M15 5l-7 7 7 7',
    right: 'M9 5l7 7-7 7',
    down: 'M5 9l7 7 7-7',
    up: 'M5 15l7-7 7 7',
    close: 'M6 6l12 12M6 18L18 6',
    plus: 'M5 12h14M12 5v14',
    minus: 'M5 12h14',
    computer: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 20.5h8m-4-3V20"/>',
    chat: 'M5 19.7l-2 1V5.8A1.8 1.8 0 014.8 4h14.4A1.8 1.8 0 0121 5.8v9.4a1.8 1.8 0 01-1.8 1.8H9zM7.4 8.6h9.2M7.4 12.5h5.8',
    chats: 'M3 18V5q0-2 2-2h10q2 0 2 2v7q0 2-2 2H8L3 18ZM9 17v.5Q9 19 11 19h5l5 3V9q0-1-1-1',
    agents: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1a5 5 0 015-5h3a5 5 0 015 5v1M16 4.6a3.5 3.5 0 010 6.8M17.7 14.4c2.3.5 3.8 2.2 3.8 5.6"/>',
    graph: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/><path d="M5 16v-4h14v4M12 8v4"/>',
    usage: 'M4 4v15q0 1 1 1h15M9 15v-4M14 15V5M19 15V8',
    refresh: 'M20 4v6h-6M4 20v-6h6M4.1 9a8.3 8.3 0 0115.8.6M4.1 14.4A8.3 8.3 0 0020 15',
    flask: 'M9 3h6m-5 0v6L4 19q-.8 2 1.8 2h12.4q2.6 0 1.8-2L14 9V3M7 14h10',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2.7"/><path d="M14.5 4v16"/>',
    fit: '<rect x="7" y="8" width="10" height="8" rx="1.5"/><path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4"/>',
    full: 'M8 3H4q-1 0-1 1v4m13-5h4q1 0 1 1v4M3 16v4q0 1 1 1h4m13-5v4q0 1-1 1h-4',
    exit: 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5',
    expand: 'M14 4h6v6M20 4l-6 6M10 20H4v-6M4 20l6-6',
    compact: 'M20 10h-6V4m0 6 6-6M4 14h6v6m0-6-6 6',
    layers: 'M2 7l10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
    box: 'M3.2 7 12 2l8.8 5v10L12 22l-8.8-5ZM3.6 7.3l8.4 4.8 8.4-4.8M12 12v9.7M8 4.5l8.5 4.9',
    gateway: '<circle cx="12" cy="5.5" r="3"/><circle cx="5" cy="18" r="3"/><circle cx="19" cy="18" r="3"/><path d="M8 18h8M6.5 15l4-7m3 0 4 7"/>',
    stars: '<path d="M11.3 4.5c.9 5.7 2.4 7.2 8.2 8.1-5.8 1-7.3 2.5-8.2 8.2-.9-5.7-2.4-7.2-8.2-8.2 5.8-.9 7.3-2.4 8.2-8.1ZM19 2v5m-2.5-2.5h5M5 18v4m-2-2h4"/>',
    bolt: 'M14 2 4.5 13H11l-1 9 9.5-12H13z',
    activity: 'M2 12h5l3-8 4.1 16 3.1-8H22',
    review: '<path d="m12 2 8 3v6c0 5-3.2 8.5-8 11-4.8-2.5-8-6-8-11V5zM8.5 11.7l2.6 2.6 4.7-5"/>',
    done: '<circle cx="12" cy="12" r="9.3"/><path d="m7.8 12 3 3 5.6-5.8"/>',
    check: 'm4.5 12 5 5 10-10',
    pause: '<path d="M9 6v12M15 6v12" stroke-width="2.8"/>',
    play: 'm7 5 11 7-11 7Z',
    bell: 'M4 17c2-3 2-4 2-8a6 6 0 0112 0c0 4 0 5 2 8ZM10 20a2.3 2.3 0 004 0',
    history: 'M3 4v5h5M3 9a9 9 0 118 12 9 9 0 01-7-5M12 7v5l3 2',
    kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7.5 7v10M12 7v5m4.5-5v7"/>',
    fan: '<circle cx="12" cy="5" r="2.3"/><circle cx="5" cy="18.5" r="2.3"/><circle cx="19" cy="18.5" r="2.3"/><path d="M12 7.5v4.3M5 16v-1a3 3 0 013-3h8a3 3 0 013 3v1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0016 0V5M4 12a8 3 0 0016 0"/>',
    lead2: '<path stroke-width="2.6" d="M12 3v17M8 21h8M4.4 4c0 5-2 11 7.6 11s7.6-6 7.6-11"/>',
    lead3: '<path stroke-width="2.6" d="M12 2.5 21.5 12 12 21.5 2.5 12Z"/><path d="m12 8.2 3.8 3.8-3.8 3.8L8.2 12Z" fill="currentColor" stroke="none"/>',
    lead4: '<path d="m12 2 8.8 5v10L12 22l-8.8-5V7Z" stroke-width="2.3"/><path d="M12 6.7 16.7 9.4v5.2L12 17.3l-4.7-2.7V9.4Z" fill="currentColor" stroke="none"/>',
    dot: Array.from({length:6},(_,i)=>'<path transform="rotate('+i*60+' 12 12)" stroke-width="1.65" d="M9 13.732V6.38L13.2 3.955A5.6 5.6 0 0 1 21.31 10.58"/>').join('')
  }
  function icon(name) {
    const body = paths[name]
    return '<svg class="i i-' + name + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (body[0] === '<' ? body : '<path d="' + body + '"/>') + '</svg>'
  }
  const model = '<svg class="modelmark" aria-hidden="true" viewBox="0 0 28 22" fill="#6799ff"><path d="M26.6 3c-.5 2.2-2.1 3.3-3.8 3.9.1-2.1-1.6-4.7-3.2-5.2-1.1 2.2-.9 4.5.5 6.6l-3.4 3.5C13.3 8.4 10 5.1 6.5 5.3 2.3 5.5 0 9.1 1 13c1.3 5.1 6.4 7.8 12.3 7.6 5-.1 9.2-4 9.9-9.3 2.5-1.5 4.5-5.6 3.4-8.3ZM3.3 10.6c1.2-6.4 8.8 3.5 11.6 6C11.4 18.5 2.6 15 3.3 10.6Z"/><circle cx="8" cy="12.8" r="1.05"/></svg>'
  return { icon, model }
})()

/* The data owns the state. Coordinates are in a 320 × 144 artboard and never
   encode a chat ID. Only the active list is eligible to receive a link. */
const Sky = (() => {
  const layouts = {
    s2: {
      stars: [[24,91],[56,46],[88,104],[111,70],[132,20],[164,83],[177,121],[202,46],[238,76],[258,23],[299,56],[279,112]],
      lines: [[0,1],[0,2],[1,3],[2,3],[3,4],[3,5],[4,7],[5,7],[5,6],[7,8],[6,8],[8,9],[9,10],[8,11]]
    },
    s3: {
      stars: [[22,47],[65,98],[101,37],[146,66],[166,119],[212,89],[226,22],[255,56],[296,102]],
      lines: [[0,1],[1,2],[2,3],[1,3],[3,4],[3,6],[4,5],[5,7],[6,7],[7,8]]
    },
    s4: {
      stars: [[23,85],[83,29],[130,87],[196,51],[244,107],[293,32]],
      lines: [[0,1],[1,2],[2,3],[3,4],[4,5],[3,5]]
    }
  }
  const colors = {
    s2: [255, 99, 175], s3: [182, 118, 255], s4: [75, 199, 255],
    done: [105, 233, 193], idle: [139, 119, 153], failed: [170, 106, 116]
  }
  const TAU = Math.PI * 2
  const rgba = (rgb, a) => 'rgba(' + rgb.join(',') + ',' + a + ')'
  const mix = (a, b, x) => a.map((c, i) => c * (1 - x) + b[i] * x)
  const white = [255,255,255]
  function random(seed) {
    return () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296
  }
  function distance(x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((x - a[0])*dx + (y - a[1])*dy) / (dx*dx + dy*dy)))
    return Math.hypot(x - a[0] - dx*t, y - a[1] - dy*t)
  }

  // Place the remaining chats deterministically in the negative space. Keep
  // them away from the *segments* too, so a passing link never looks attached.
  function constellation(lead) {
    const spec = layouts[lead.id]
    const rand = random(Number(lead.id.slice(1))*367)
    const positions = [], links = []
    const points = lead.states.map((state, i) => ({ state, n: i + 1, seed: rand() }))
    const active = points.filter(p => p.state === 'active')
    const scatter = (working) => {
      let best = -1, candidate
      for (let attempt = 0; attempt < 120; attempt++) {
        const x = 16 + rand()*288, y = 12 + rand()*120
        let score = 300
        for (const [a,b] of positions) score = Math.min(score, Math.hypot(x-a, y-b))
        if (!working) for (const [a,b] of links) score = Math.min(score, distance(x, y, positions[a], positions[b])*1.65)
        // Stop at a comfortable spacing to avoid pushing every dot to a boundary.
        if (score > 30.5) return [x,y]
        if (score > best) { best = score; candidate = [x,y] }
      }
      return candidate
    }
    const place = (p, pos) => {
      positions.push(pos)
      p.x = pos[0] / 320
      p.y = pos[1] / 144
    }
    active.forEach((p,i) => place(p, spec.stars[i] || scatter(true)))
    if (active.length === spec.stars.length) links.push(...spec.lines)
    else {
      // A minimum spanning tree keeps the fan connected if the sample counts change.
      const linked = new Set([0])
      while (linked.size < active.length) {
        let shortest = Infinity, edge
        for (const a of linked) positions.forEach(([x,y], b) => {
          if (linked.has(b)) return
          const length = Math.hypot(x-positions[a][0], y-positions[a][1])
          if (length < shortest) { shortest = length; edge = [a,b] }
        })
        linked.add(edge[1])
        links.push(edge)
      }
    }
    for (const p of points) if (p.state !== 'active') place(p, scatter(false))
    return { id:lead.id, points, active, links:links.map(([a,b]) => [active[a], active[b]]) }
  }

  function surface(size) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    return canvas.getContext('2d')
  }
  function gradient(ctx, x, y, r, color, stops) {
    const g = ctx.createRadialGradient(x,y,0, x,y,r)
    for (const [t,a,m=0] of stops) g.addColorStop(t, rgba(m ? mix(color,white,m) : color,a))
    ctx.fillStyle = g
    ctx.fillRect(x-r, y-r, 2*r, 2*r)
  }

  // Bake one set of optical layers per hue. The photosphere and two ribbons
  // have independent angular velocities. No pixel work or blur in the frame loop.
  const atlas = new Map()
  function sprites(kind) {
    if (atlas.has(kind)) return atlas.get(kind)
    const c = colors[kind], size = 108, half = size/2
    const hot = mix(c,white,.76), low = c.map(v=>v*.61)
    const shell = surface(size), filament = surface(size)
    const base = shell.createImageData(size,size), thread = filament.createImageData(size,size)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (x+.5-half)/half, dy = (y+.5-half)/half
      const r = Math.hypot(dx,dy)
      if (r > 1) continue
      const theta = Math.atan2(dy, dx)
      const vortex = theta*2 + 8*r + .46*Math.sin(5*theta - 6*r) + .36*Math.cos(theta+10*r)
      const flow = Math.pow(.5+.5*Math.sin(vortex),3)
      const core = Math.exp(-r*r*9)
      const rim = Math.exp(-Math.pow((r-.93)*27,2))
      const arc = Math.sin(3*theta + r*12 + .65*Math.sin(theta*2+8*r))
      const fine = Math.pow(.5 + .5*arc, 9)
      const grain = Math.cos(16*theta - 35*r)*Math.sin(45*r - 6*theta)
      const i = (y*size + x)*4
      for (let k=0; k<3; k++) {
        const gas = low[k]+(c[k]-low[k])*(.3+flow*1.38+.11*grain)
        base.data[i+k] = gas + (255-gas)*Math.min(1,core*1.87+flow*.47+rim*.63)
        thread.data[i+k] = hot[k]
      }
      base.data[i+3] = Math.min(1,(1-r)*28)*255
      thread.data[i+3] = (fine*.87+core*.42)*255*Math.min(1,(1-r)*9)
    }
    shell.putImageData(base,0,0)
    filament.putImageData(thread,0,0)
    const halo = surface(192)
    gradient(halo,96,96,96,c,[[0,.96,.6],[.12,.91,.25],[.19,.7,.08],[.26,.34],[.38,.16],[.58,.07],[1,0]])
    const flare = surface(192)
    flare.translate(96,96)
    for (let j=0; j<4; j++) {
      const ray = flare.createLinearGradient(0,0,96,0)
      ray.addColorStop(0,rgba(white,1))
      ray.addColorStop(.26,rgba(hot,.98))
      ray.addColorStop(.58,rgba(c,.61))
      ray.addColorStop(1,rgba(c,0))
      flare.fillStyle = ray
      flare.beginPath()
      flare.moveTo(0,-13)
      flare.bezierCurveTo(20,-2,40,-1.5,96,0)
      flare.bezierCurveTo(40,1.5,20,2,0,13)
      flare.fill()
      flare.rotate(Math.PI/2)
    }
    const dot = surface(64)
    gradient(dot,32,32,32,c,[[0,1,.86],[.12,1,.53],[.19,.9],[.23,.37],[.42,.12],[1,0]])
    // Bake diagonal diffraction spikes into the same flare.
    const rays = surface(192)
    rays.drawImage(flare.canvas,0,0)
    rays.translate(96,96)
    rays.rotate(Math.PI/4)
    rays.globalAlpha = .49
    rays.drawImage(flare.canvas,-76,-76,152,152)
    const set = { shell:shell.canvas, thread:filament.canvas, halo:halo.canvas, flare:rays.canvas, dot:dot.canvas }
    atlas.set(kind,set)
    return set
  }

  function disc(ctx, r, sprite, spin) {
    ctx.save()
    ctx.rotate(spin)
    ctx.drawImage(sprite.shell,-r,-r,r*2,r*2)
    ctx.rotate(-spin*2)
    ctx.globalAlpha = .86
    ctx.drawImage(sprite.thread,-r,-r,r*2,r*2)
    const core = r*1.62
    ctx.drawImage(sprite.dot,-core,-core,2*core,2*core)
    ctx.restore()
  }

  // A 16×16 sheet lets even a 90-active fleet use one blit per moving
  // photosphere. The magnified inspector alone draws the full-size layers.
  function discSheet(sprite) {
    const sheet = surface(16*48)
    for (let i=0; i<256; i++) {
      sheet.setTransform(1,0,0,1,(i%16)*48+24,(i>>4)*48+24)
      disc(sheet,23,sprite,i*TAU/256)
    }
    return sheet.canvas
  }
  function star(ctx, x, y, r, sprite, phase, seed, hero) {
    const spin = phase*(.48+.34*seed) + seed*23 + .14*Math.sin(phase*.98+seed*10)
    const flicker = (1+Math.sin(phase*1.55+seed*63))*.5
    const twinkle = Math.pow((1+Math.sin(phase*1.12+seed*44))*.5,11)
    const light = r*(5.12+flicker*.72+twinkle*.54)
    ctx.drawImage(sprite.halo, x-light,y-light,light*2,light*2)
    const ray = r*((hero ? 2.15 : 2.5) + seed + twinkle*1.42)
    ctx.globalAlpha = .32+twinkle*.66
    ctx.drawImage(sprite.flare, x-ray,y-ray*1.13,ray*2,ray*2.26)
    ctx.globalAlpha = 1
    if (!hero && !reduce.matches) {
      if (!sprite.discs) sprite.discs = discSheet(sprite)
      const idx = Math.round(spin*256/TAU) & 255
      ctx.drawImage(sprite.discs,(idx%16)*48,(idx>>4)*48,48,48,x-r,y-r,r*2,r*2)
    } else {
      ctx.save()
      ctx.translate(x,y)
      disc(ctx,r,sprite,spin)
      ctx.restore()
    }
  }

  function link(ctx, a, b) {
    ctx.moveTo(a.px,a.py)
    ctx.lineTo(b.px,b.py)
  }
  function buildStill(field) {
    const {ctx, map, w, h, ratio, hero, focus} = field
    const back = document.createElement('canvas')
    back.width = ctx.canvas.width
    back.height = ctx.canvas.height
    const bg = back.getContext('2d')
    bg.scale(ratio,ratio)
    const c = colors[map.id]
    const big = field.fieldSize > 1
    const rand = random(333 + Number(map.id[1]))
    for (let i=0; i<w*h/225; i++) {
      const x = rand()*w, y = rand()*h, s = .25+rand()*.93
      bg.fillStyle = rgba(white,rand()*.42+.08)
      bg.fillRect(x,y,s,s)
    }
    if (!hero) {
      bg.beginPath()
      for (const [a,b] of field.lines) link(bg,a,b)
      bg.lineJoin = bg.lineCap = 'round'
      bg.shadowBlur = 7*ratio
      bg.shadowColor = rgba(c,.9)
      bg.strokeStyle = rgba(c,.21)
      bg.lineWidth = 3.4
      bg.stroke()
      bg.shadowBlur = 0
      bg.lineWidth = big ? 1.35 : 1.12
      bg.strokeStyle = rgba(mix(c,white,.37),.82)
      bg.stroke()
    }
    for (const p of field.points) {
      const {px:x,py:y,state} = p
      if (state === 'active') continue
      const r = hero ? 19 : (2.95+p.seed*.78)*field.fieldSize
      bg.globalAlpha = focus ? .17 : 1
      if (state === 'done' && !hero) {
        bg.globalAlpha *= .8
        bg.drawImage(sprites('done').halo, x-r*3.3,y-r*3.3,r*6.6,r*6.6)
        bg.beginPath()
        bg.arc(x,y,r,0,TAU)
        bg.fillStyle = '#9ce4c5'
        bg.fill()
        gradient(bg,x,y,r,colors.done,[[0,.74,.87],[.55,.48,.3],[1,0]])
      } else if (state !== 'done') {
        bg.fillStyle = 'rgba(49,39,58,.9)'
        bg.strokeStyle = rgba(colors[state], .87)
        bg.lineWidth = hero ? 2 : 1.1
        bg.beginPath()
        bg.arc(x,y,r*.9,0,TAU)
        bg.fill()
        bg.stroke()
      }
      bg.globalAlpha = 1
    }
    field.back = back
  }

  function draw(field, t) {
    const {ctx, map, hero, points, lines, fieldSize} = field
    ctx.setTransform(1,0,0,1,0,0)
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(field.back,0,0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.scale(field.ratio, field.ratio)
    const sprite = sprites(hero?.state==='done' ? 'done' : map.id)
    if (!hero) {
      for (let i=0; i<lines.length; i++) {
        const [a,b] = lines[i]
        const u = ((t*.38 + i*.357 + a.seed)*.67) % 1 * 3
        if (u>1) continue
        const x=a.px+(b.px-a.px)*u, y=a.py+(b.py-a.py)*u
        const d = 5.4*fieldSize
        const tail = Math.min(u,.055)
        ctx.globalAlpha = .75
        ctx.drawImage(sprite.dot,x-(b.px-a.px)*tail-d,y-(b.py-a.py)*tail-d,2*d,2*d)
        ctx.globalAlpha = 1
        ctx.drawImage(sprite.dot,x-d,y-d,2*d,2*d)
        ctx.drawImage(sprite.halo,x-d*1.5,y-d*1.5,3*d,3*d)
      }
    }
    for (const p of points) {
      if (p.state !== 'active' && !(hero && p.state === 'done')) continue
      const r = hero ? 27 : (6.03 + p.seed*2.56) * fieldSize
      star(ctx,p.px,p.py,r,sprite,t,p.seed,hero)
    }
  }

  let frame = 0, previous = null, elapsed = 1.74, manualPause = false
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const fields = new Map()
  let scale = 1
  function resize(field) {
    const {ctx, map, hero} = field
    const canvas = ctx.canvas
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) { field.back = null; return }
    const ratio = Math.max(1.65,Math.min(2.5,devicePixelRatio*(hero ? 1 : scale)))
    if (field.back && ratio === field.ratio && w === field.w && h === field.h) return
    canvas.width = Math.round(w*ratio)
    canvas.height = Math.round(h*ratio)
    field.w=w; field.h=h; field.ratio=ratio
    // The canvas bleeds into the surrounding padding to avoid clipping the halos.
    const padX = hero ? 0 : 7, padY = hero ? 0 : 12
    const width=w-padX*2, height=h-padY*2
    field.fieldSize = hero ? 1 : Math.min(1.58,Math.max(.84, Math.min(width/300, height/126)))
    // Each view has its own projection. A detail preview cannot move the main stars.
    field.points = (hero ? [hero] : map.points).map(p=>({
      ...p, px:hero?w/2:padX+width*p.x, py:hero?h/2:padY+height*p.y
    }))
    field.lines = hero ? [] : map.links.map(([a,b])=>[field.points[a.n-1], field.points[b.n-1]])
    buildStill(field)
    draw(field,elapsed)
  }
  const observer = new ResizeObserver(entries=>{
    for (const entry of entries) {
      const f = fields.get(entry.target)
      if (f) resize(f)
    }
  })
  const canRun = () => !reduce.matches && !manualPause && !document.hidden
  function animate(now) {
    frame = 0
    if (!canRun()) return
    // One capped clock for all constellations, with no catch-up after sleep.
    if (previous === null || now - previous >= 1000/30 - 1) {
      elapsed += previous === null ? 0 : Math.min((now-previous)/1000,.075)
      previous = now
      fields.forEach(field=>{ if (field.back && field.visible && field.moving) draw(field,elapsed) })
    }
    for (const field of fields.values()) {
      if (field.visible && field.back && field.moving) { frame = requestAnimationFrame(animate); break }
    }
  }
  function wake() {
    if (!frame && canRun()) frame = requestAnimationFrame(animate)
  }
  const visibility = new IntersectionObserver(entries=>{
    entries.forEach(e=>{ const f=fields.get(e.target); if(f) f.visible=e.isIntersecting })
    wake()
  })
  function attach(canvas, map, hero=null) {
    const moving = hero ? ['active','done'].includes(hero.state) : map.active.length > 0
    const field = {ctx:canvas.getContext('2d'), map, hero, focus:false, visible:true, moving}
    fields.set(canvas,field)
    observer.observe(canvas)
    visibility.observe(canvas)
    resize(field)
    wake()
  }
  function detach(root) {
    for (const [canvas] of fields) if (root.contains(canvas)) {
      observer.unobserve(canvas)
      visibility.unobserve(canvas)
      fields.delete(canvas)
    }
  }
  function setScale(z) {
    scale = z
    fields.forEach(resize)
    wake()
  }
  function highlight(focus) {
    fields.forEach(field=>{
      if (!field.hero && field.focus!==focus) {
        field.focus=focus
        if(field.back) {buildStill(field);draw(field,elapsed)}
      }
    })
  }

  function init(universe, button) {
    const dust = _sr.getElementById('dust')
    const ctx = dust.getContext('2d')
    function paintDust() {
      const w = dust.clientWidth, h = dust.clientHeight
      const dpr = Math.min(1.5,devicePixelRatio)
      dust.width = w*dpr; dust.height = h*dpr
      ctx.scale(dpr,dpr)
      const rand = random(4104)
      for (let i=0; i<w*h/1420; i++) {
        const x=rand()*w, y=rand()*h
        const c = rand()<.65 ? [255,221,244] : [199,197,255]
        const z=rand()
        if (z > .984) {
          gradient(ctx,x,y,10,c,[[0,1],[.12,.31],[.53,.06],[1,0]])
          ctx.globalAlpha = .8
          ctx.drawImage(sprites(rand()<.5?'s3':'s2').flare, x-10,y-10,20,20)
          ctx.globalAlpha = 1
        }
        ctx.fillStyle = rgba(c,.16+rand()*.68)
        ctx.beginPath(); ctx.arc(x,y,.24+z*z*.81,0,TAU); ctx.fill()
      }
    }
    new ResizeObserver(paintDust).observe(dust)
    let pointerFrame = 0
    universe.addEventListener('pointermove', e=>{
      if(!canRun() || pointerFrame || e.pointerType==='touch') return
      pointerFrame=requestAnimationFrame(()=>{
        pointerFrame=0
        if(!canRun()) return
        const rect=universe.getBoundingClientRect()
        const dx = (e.clientX-rect.left)/rect.width-.5, dy=(e.clientY-rect.top)/rect.height-.5
        dust.style.transform='translate3d('+dx*16+'px,'+dy*16+'px,0)'
      })
    })
    universe.addEventListener('pointerleave',()=>{if(canRun()) dust.style.transform='' })
    function sync() {
      previous = null
      if (frame) { cancelAnimationFrame(frame);frame=0 }
      _sr.getElementById('gateway')?.classList.toggle('paused',!canRun())
      button.hidden = reduce.matches
      button.innerHTML = Art.icon(manualPause ? 'play' : 'pause')
      button.title = manualPause ? 'Resume motion' : 'Pause motion'
      button.setAttribute('aria-label',button.title)
      wake()
    }
    button.addEventListener('click',()=>{manualPause=!manualPause;sync()})
    reduce.addEventListener('change',sync)
    document.addEventListener('visibilitychange',sync)
    sync()
  }
  return { init, attach, detach, constellation, setScale, highlight }
})()

// Each triple is one current transfer. No timers synthesize activity.
const Flow=(()=>{
  function setup(){
    const btn=_sr.querySelector('#skySwitch')
    const sky=_sr.querySelector('.sky')
    const key='omh.disableRoseTide'
    function sync(){
      let off=false
      try{off=localStorage.getItem(key)==='1'}catch{}
      if(sky){sky.dataset.sky='rose';sky.classList.toggle('rose-tide-off',off)}
      if(btn){btn.textContent=off?'Rose Tide · Off':'Rose Tide';btn.setAttribute('aria-pressed',String(!off))}
    }
    if(btn) btn.onclick=()=>{
      let off=false
      try{off=localStorage.getItem(key)==='1';localStorage.setItem(key,off?'0':'1')}catch{}
      sync()
    }
    sync()
  }
  function track(attrs,path,x,y,u,v){
    return '<g '+attrs+'><title></title>'+['base','bloom','core','glint'].map(k=>'<path class="'+k+'" d="'+path+'"/>').join('')+
      '<circle cx="'+x+'" cy="'+y+'" r="2.7"/><circle cx="'+u+'" cy="'+v+'" r="2.7"/></g>'
  }
  function signal(a,b,kind,tone,path,long){
    return '<i hidden data-edge="'+a+':'+b+'" class="pulse wire-'+kind+(long?' long':'')+'" style="--wire:var(--'+tone+');offset-path:path(\''+path+'\')"></i>'
  }
  function paint(stage,snap,stale,replay){
    const traffic=new Map()
    for(const [a,b,id] of snap.packets){
      const key=a+':'+b
      if(!traffic.has(key))traffic.set(key,[])
      traffic.get(key).push(id)
    }
    for(const pulse of stage.querySelectorAll('.pulse')){
      const key=pulse.dataset.edge
      const line=stage.querySelector('g[data-edge="'+key+'"]')
      const offline=key.split(':').some(k=>snap.machines[k.split('-')[0]]?.online===false)
      const items=traffic.get(key)||[]
      const count=offline||(stale&&!replay)?0:items.length
      line.classList.toggle('broken',offline)
      line.classList.toggle('sending',count>0)
      line.classList.toggle('still',replay)
      line.style.setProperty('--weight',Math.min(4,1.65+.8*Math.log2(count||1)))
      const title=line.querySelector('title')
      title.textContent=offline?'Offline':stale&&!replay?'Stale feed':count?count+' in flight · '+[...new Set(items)].join(', '):'Idle'
      pulse.hidden=!count||replay
      pulse.dataset.volume=count
      pulse.dataset.jobs=items.join(', ')
      pulse.style.setProperty('--size',Math.min(7,3+count)+'px')
    }
  }
  return {setup,track,signal,paint}
})()

;(() => {
  'use strict'
  const { icon, model } = Art
  const $ = (s, ctx=_sr) => ctx.querySelector(s)
  const $$ = (s, ctx=_sr) => [...ctx.querySelectorAll(s)]
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
  const pressed = (el, on) => el.setAttribute('aria-pressed', String(on))
  const number = n => String(n).padStart(2,'0')
  const machine = 'DeepSeek V4.1 Flash 1214'
  const modelName = '<span class="model">' + model + machine + '</span>'
  const leads = [
    {id:'s2', name:'Slave 2', alias:'nuc2', active:12, done:14, idle:4,
      rows:[['Subagent chats','48 chats · 33 subagents',48],['Kanban boards and runs','5 boards · 10 cards',5],['Worker and other chats','66 chats',66]]},
    {id:'s3', name:'Slave 3', alias:'nuc3', active:9, done:17, idle:4,
      rows:[['Kanban boards and runs','10 boards · 10 cards',10],['Subagent chats','45 chats · 42 subagents',45],['Worker and other chats','57 chats',57]]},
    {id:'s4', name:'Slave 4', alias:'nuc4', active:6, done:20, idle:4,
      rows:[['Worker and other chats','3 chats',3],['Subagent chats','33 chats · 31 subagents',33],['Kanban boards and runs','6 boards · 11 cards',6]]}
  ]
  const params = new URLSearchParams(location.search)
  const modes = ['compact','expanded','collapsed']
  const leadById = id => leads.find(s=>s.id===id)
  const getLead = id => leadById(id.split('-')[0])
  const stage = $('#stage'), scroll = $('#scroll'), frame = $('#frame'), aside = $('#details')
  const info = $('#info'), tip = $('#tip'), sheet = $('#sheet')
  const small = matchMedia('(max-width: 1199px)')
  const nodes = {
    scar: {name:'SCAR',glyph:'computer', label:'Personal desktop'},
    rh: {name:'Retarded Hermes',glyph:'gateway',label:'Gateway'},
    dot: {name:'Dot',glyph:'dot',label:'Reviews results'},
    done: {name:'Done',glyph:'done',label:'Approved by Boss'}
  }
  const pattern = ['done','active','done','done','active','idle','done','active','done','done']
  leads.forEach((s,i)=>{
    // Preserve the original example IDs and state counts in every view.
    const pool = {active:s.active,done:s.done,idle:s.idle}
    s.states = Array.from({length:s.active+s.done+s.idle},(_,k)=>{
      const want = pattern[(k+i*3)%pattern.length]
      const key = pool[want] ? want : Object.keys(pool).find(name=>pool[name]>0)
      pool[key]--
      return key
    })
    s.map = Sky.constellation(s)
    const inParam = k => (params.get(k)||'').split(',').includes(s.id)
    s.mode = inParam('collapse')?'collapsed':inParam('expand')?'expanded':'compact'
    nodes[s.id]={name:s.name, glyph:'lead'+s.id[1], label:'Lead bot'}
    nodes[s.id+'-pack']={name:'Pack results',glyph:'layers',label:s.name+' · One package'}
    nodes[s.id+'-rev']={name:'Reviewer',glyph:'review',label:s.name+' · Test round'}
  })
  let selected = Object.hasOwn(nodes,params.get('select')) ? params.get('select') : 's2'
  let chat = 0, filter = 'all', host = 'all', zoom = 1, fit = false, focusMode = false
  let panelOpen = !small.matches, stageWidth = 1, stageHeight = 1, initial = true
  let sourceButton, lastStageWidth = 0, lastStageHeight = 0, manualZoom = false
  const shown = () => leads.filter(s=>host==='all'||host===s.id)
  const accent = id => 'lane-' + (getLead(id)?.id || id)
  function glyph(id) {
    return '<span class="fm-glyph glyph-' + nodes[id].glyph + '">' + icon(nodes[id].glyph) + '</span>'
  }
  function counts(s) {
    return '<span class="fm-counts">' + (s.failed?['active','done','idle','failed']:['active','done','idle']).map(k=>
      '<span class="c-'+k+'"><i class="key '+k+'"></i>'+s[k]+' '+k+'</span>'
    ).join('')+'</span>'
  }
  function equalizer() {
    return '<span class="equalizer" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
  }
  function control(attr, symbol, hint) {
    return '<button class="icon-button" '+attr+' title="'+hint+'" aria-label="'+hint+'">'+icon(symbol)+'</button>'
  }
  function chatLabel(s, n) {
    return s.name + ' · Subagent chat ' + number(n) + ' · ' + cap(s.states[n-1])
  }
  function markupForField(s) {
    return '<div class="star-map" role="group" aria-label="'+s.name+' subagent chats">'+
      '<canvas aria-hidden="true"></canvas>'+s.map.points.map(p=>
        '<button data-star="'+p.n+'" data-owner="'+s.id+'" class="star-target '+p.state+'" '+
        'aria-label="'+chatLabel(s,p.n)+'" tabindex="'+(p.n===1?0:-1)+'" style="left:'+(100*p.x)+'%;top:'+(100*p.y)+'%">'+
        '<span>'+number(p.n)+'</span></button>').join('')+
      '</div>'
  }
  function leadCard(s) {
    const folded = s.mode==='collapsed', expanded = s.mode==='expanded'
    return '<section class="lead-card '+accent(s.id)+' '+s.mode+'" data-group="'+s.id+'" aria-label="'+s.name+'">'+
      '<button class="lead-header fm-node" data-id="'+s.id+'">'+glyph(s.id)+
        '<span class="fm-text"><span class="lead-name"><b>'+s.name+'</b><small>@'+s.alias+'</small></span>'+modelName+'</span>'+equalizer()+'</button>'+
      (folded ?
        '<button class="folded-toggle" data-toggle="'+s.id+'" aria-expanded="false"><span class="plus-count">+'+s.states.length+'</span> Subagent chats '+icon('down')+'</button>' :
        '<div class="fan-title"><span>Subagent chats <span class="total">'+s.states.length+'</span></span><div>'+
          control('data-expand="'+s.id+'" aria-pressed="'+expanded+'"',expanded?'compact':'expand',(expanded?'Compact':'Expand')+' '+s.name+' chats')+
          control('data-toggle="'+s.id+'" aria-expanded="true"','up','Collapse '+s.name+' chats')+'</div></div>'+
        markupForField(s))+
      '<footer>'+counts(s)+'</footer></section>'
  }
  function node(id) {
    const kind = id.includes('-')?id.split('-')[1]:id
    const {name,label} = nodes[id]
    let text = '<b>'+name+'</b>'
    if (kind==='rh') text = '<span class="fm-text">'+text+'<small>Gateway <span>·</span> 376 history chats</small></span><i class="online"></i>'
    if (kind==='rev') text = '<span class="fm-text"><span class="review-name">'+text+'<span class="test-tag">Test · High</span></span>'+modelName+'</span>'
    if (kind==='scar'||kind==='dot') text += '<small>'+label+'</small>'
    const aria = getLead(id) ? ' aria-label="'+name+' · '+label+'"' : ''
    return '<button class="fm-node node k-'+kind+' '+accent(id)+'" data-id="'+id+'" '+aria+'>'+glyph(id)+text+'</button>'
  }
  function renderStage() {
    if(!snap)return
    hideTip()
    Sky.detach(stage)
    const group = shown()
    stage.innerHTML = '<svg class="edges" aria-hidden="true" id="edges"></svg><div id="signals" aria-hidden="true"></div>'+
      node('scar')+node('rh')+group.map(leadCard).join('')+
      group.map(s=>node(s.id+'-pack')).join('')+
      group.map(s=>node(s.id+'-rev')).join('')+node('dot')+node('done')
    layout()
    group.forEach(s=>{
      const canvas = $('[data-group="'+s.id+'"] canvas',stage)
      if (canvas) Sky.attach(canvas,s.map)
    })
    const density = group.every(s=>s.mode===group[0].mode) ? group[0].mode : 'mixed'
    $('#density-label').textContent = cap(density)
    $$('[data-view]').forEach(el=>pressed(el,el.dataset.view===density))
    decorate()
    markSelected()
    setHighlights()
  }

  // Interpolate the vertical rhythm rather than shrinking the text to fit.
  // [top, SCAR, gap, gateway, split, fan, gap, pack, gap, review, merge, Dot, gap, Done, bottom]
  const rhythms = [
    [14,36,17,48,35,210,17,31,16,46,34,37,17,31,16],
    [25,44,27,58,56,276,28,38,25,56,55,48,25,36,25],
    [45,52,41,65,86,336,44,44,37,64,88,56,35,42,44]
  ]
  const sum = list=>list.reduce((a,b)=>a+b,0)
  function rhythm(h) {
    const [a,b]=h<sum(rhythms[1]) ? rhythms : rhythms.slice(1)
    const k = clamp((h-sum(a))/(sum(b)-sum(a)),0,1)
    const r = a.map((n,i)=>Math.round(n+(b[i]-n)*k))
    if (h>=sum(rhythms[0])) r[5]+=Math.min(h,sum(rhythms[2]))-sum(r)
    return r
  }
  function layout() {
    if(!snap)return
    const sw=scroll.clientWidth, sh=scroll.clientHeight
    if (!sw || !sh) return
    const group=shown()
    const minWidth=group.length===1 ? 472 : 906
    const w=stageWidth=Math.max(minWidth,sw)
    // Spend some of the breathing room on labels before resorting to zoom.
    const extra=group.some(s=>s.mode==='expanded') ? 130 : 0
    const middle=w/2, metrics=rhythm(sh-extra)
    const narrow = w<1010
    const gap=clamp(Math.round(w*.034),22,57)
    const width=group.length===1 ? Math.min(530,w-90) : clamp(Math.floor((w-2*gap-Math.max(w*.096,54))/3),267,414)
    const x=i=>middle+(i-(group.length-1)/2)*(width+gap)
    const [top,scarH,g1,hermesH,g2,fieldH,g3,packH,g4,revH,g5,dotH,g6,doneH,bottom]=metrics
    const pos={}
    let y=top
    stage.classList.toggle('short',fieldH<243)
    stage.classList.toggle('narrow',narrow)
    function put(id,cx,top,width,height) {
      const el = $('[data-group="'+id+'"]',stage) || $('[data-id="'+id+'"]',stage)
      const left=Math.round(cx-width/2)
      Object.assign(el.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'})
      pos[id]={cx:left+width/2,t:top,b:top+height}
    }
    put('scar',middle,y,456,scarH)
    y+=scarH+g1
    put('rh',middle,y,512,hermesH)
    y+=hermesH+g2
    const heights=group.map(s=>{
      if(s.mode==='collapsed') return fieldH<243 ? 122 : 140
      return s.mode==='expanded' ? fieldH+extra : fieldH
    })
    const band=Math.max(...heights)
    group.forEach((s,i)=>put(s.id,x(i),y,width,heights[i]))
    y+=band+g3
    group.forEach((s,i)=>put(s.id+'-pack',x(i),y,150,packH))
    y+=packH+g4
    group.forEach((s,i)=>put(s.id+'-rev',x(i),y,Math.min(width-12,262),revH))
    y+=revH+g5
    put('dot',middle,y,214,dotH)
    y+=dotH+g6
    put('done',middle,y,110,doneH)
    stageHeight=y+doneH+bottom
    stage.style.width=w+'px'
    stage.style.height=stageHeight+'px'
    drawEdges(pos,w,stageHeight)
    const factor=Math.min(1,sw/w,sh/stageHeight)
    if (fit) zoom=factor
    else if (initial || !manualZoom) {
      // Preserve a legible, pannable route on phones. Fit still shows all lanes.
      zoom=sw<650 ? clamp(sh/stageHeight,.74,.96) : Math.max(.72,factor)
      initial=false
    }
    scaleStage()
    if (sw!==lastStageWidth || sh!==lastStageHeight) {
      scroll.scrollLeft=(scroll.scrollWidth-sw)/2
      lastStageWidth=sw
      lastStageHeight=sh
    }
    stage.dataset.ready='1'
  }
  function drawEdges(pos,w,h) {
    const curves=[], lights=[]
    function join(a,b,tone,kind,dx=0,ex=0) {
      const x1=pos[a].cx+dx, x2=pos[b].cx+ex, y1=pos[a].b, y2=pos[b].t
      const bend = x1!==x2
      const dy=(y2-y1)*.57
      const path = 'M'+x1+' '+y1+(bend?' C'+x1+' '+(y1+dy)+' '+x2+' '+(y2-dy)+' ':' L')+x2+' '+y2
      tone=({entry:'pink',lead:'pink',pack:'cyan',review:'violet',merge:'violet',finish:'green'})[kind]
      const attrs='data-edge="'+a+':'+b+'" class="wire wire-'+kind+'" style="--wire:var(--'+tone+')"'
      curves.push(Flow.track(attrs,path,x1,y1,x2,y2))
      lights.push(Flow.signal(a,b,kind,tone,path,bend))
    }
    join('scar','rh','cyan','entry')
    const group=shown()
    group.forEach((s,i)=>{
      const side=i-(group.length-1)/2
      const tone=['pink','violet','cyan'][Number(s.id[1])-2]
      join('rh',s.id,tone,'lead',side*44)
      join(s.id,s.id+'-pack',tone,'pack')
      join(s.id+'-pack',s.id+'-rev','violet','review')
      join(s.id+'-rev','dot','violet','merge',0,side*36)
    })
    join('dot','done','green','finish')
    const svg=$('#edges')
    svg.setAttribute('viewBox','0 0 '+w+' '+h)
    svg.innerHTML=curves.join('')
    $('#signals').innerHTML=lights.join('')
    if(snap)packets()
  }
  function scaleStage() {
    const fw=Math.round(stageWidth*zoom), fh=Math.round(stageHeight*zoom)
    const w=Math.max(scroll.clientWidth,fw), h=Math.max(scroll.clientHeight,fh)
    const offset=Math.round((w-fw)/2)
    Object.assign(frame.style,{width:w+'px',height:h+'px'})
    Object.assign(stage.style,{left:offset+'px',top:Math.round((h-fh)/2)+'px',transform:'scale('+zoom+')'})
    $('#zoomv').textContent=Math.round(zoom*100)+'%'
    $('[data-zoom="in"]').disabled=zoom>=2
    $('[data-zoom="out"]').disabled=zoom<=.3
    Sky.setScale(zoom)
  }
  function setZoom(action,clientX,clientY) {
    hideTip()
    const rect=scroll.getBoundingClientRect()
    const px=clientX===undefined?rect.width/2:clientX-rect.left
    const py=clientY===undefined?rect.height/2:clientY-rect.top
    const left=(scroll.scrollLeft+px-stage.offsetLeft)/zoom
    const top=(scroll.scrollTop+py-stage.offsetTop)/zoom
    manualZoom=true
    fit=action==='fit'
    if(fit) zoom=Math.min(scroll.clientWidth/stageWidth,scroll.clientHeight/stageHeight,1)
    else if(action==='reset') zoom=1
    else zoom=clamp(Math.round((zoom + (action==='in' ? .1 : -.1))*100)/100,.3,2)
    scaleStage()
    scroll.scrollLeft=left*zoom+stage.offsetLeft-px
    scroll.scrollTop=top*zoom+stage.offsetTop-py
  }

  // The inspector shares the same IDs, states, and history rows as the graph.
  const fact = (symbol,name,value)=>'<div><dt>'+icon(symbol)+name+'</dt><dd>'+value+'</dd></div>'
  function facts(id) {
    const s=getLead(id)
    const list={
      scar:[['computer','Machine','SCAR'],['graph','Connection','SSH'],['review','Access','Read only']],
      rh:[['computer','Machine','NUC 1'],['history','History',(snap.history??'—')+' chats'],['agents','Lead bots',leads.length]],
      dot:[['chat','Role','Review'],['layers','Inputs','Reviewed packages'],['done','Next','Boss approval']],
      done:[['review','Approval','Boss'],['dot','Previous stage','Dot'],['done','Outcome','Done']],
      lead:[['box','Model',modelName],['bolt','Reasoning','Low'],['fan','Fan-out','Up to 30 chats'],['review','Reviewer','Test round · High']],
      rev:[['box','Model',modelName],['bolt','Reasoning','High'],['review','Round','Test'],['agents','Lead',s?.name],['dot','Next','Dot']],
      pack:[['agents','Packed by',s?.name],['fan','Input',s?.states.length+' chats'],['layers','Output','One package'],['review','Next','Reviewer · High']],
      chat:[['agents','Lead',s?.name],['box','Model',modelName],['bolt','Reasoning','Low'],['layers','Next','Pack results']]
    }
    const key=chat?'chat':s?id.split('-')[1]||'lead':id
    return '<dl class="fm-facts">'+list[key].map(row=>fact(...row)).join('')+'</dl>'
  }
  const status = (state,label)=>'<span class="state '+state+'">'+(state==='active'?equalizer():'<i class="key '+state+'"></i>')+label+'</span>'
  function chatSection(s) {
    return '<section class="chats detail-section"><h3>Subagent chats <span class="total">'+s.states.length+'</span>'+
      control('data-expand="'+s.id+'"',s.mode==='expanded'?'compact':'expand',s.mode==='expanded'?'Compact chat map':'Expand chat map')+
      '</h3><div class="d-chips" role="group" aria-label="Inspect subagent chat">'+s.states.map((state,i)=>
        '<button class="chip '+state+'" data-chat="'+(i+1)+'" data-owner="'+s.id+'" aria-label="'+chatLabel(s,i+1)+'" '+
        'aria-pressed="'+(chat===i+1)+'" title="'+chatLabel(s,i+1)+'"><i class="key '+state+'"></i>'+number(i+1)+'</button>'
      ).join('')+'</div>'+counts(s)+'</section>'
  }
  function historyList(s) {
    return '<ul class="history-list">'+s.rows.map(([key,summary,total])=>{
      const name=key.startsWith('Kanban')?'kanban':key.startsWith('Worker')?'chats':'chat'
      return '<li>'+icon(name)+'<span><b>'+key+'</b><small>'+summary+'</small></span><em>'+total+'</em></li>'
    }).join('')+'</ul>'
  }
  function workflow(s) {
    const steps=[['scar','SCAR'],['rh',nodes.rh.name],[s.id,s.name+' · Build · Low'],[s.id+'-pack','Pack results'],[s.id+'-rev','Reviewer · Test round · High'],['dot','Dot reviews'],['done','Done']]
    return '<details class="workflow detail-section"><summary>Workflow '+icon('down')+'</summary><ol>'+
      steps.map(([id,label])=>'<li><button data-go="'+id+'" '+(selected===id?'aria-current="step"':'')+'>'+label+'</button></li>').join('')+'</ol></details>'
  }
  function related(list) {
    return '<section class="related detail-section"><h3>Connected nodes</h3>'+list.map(id=>
      '<button data-go="'+id+'" class="'+accent(id)+'">'+glyph(id)+'<span><b>'+nodes[id].name+'</b><small>'+nodes[id].label+'</small></span>'+icon('right')+'</button>'
    ).join('')+'</section>'
  }
  function renderDetails(keepScroll=false) {
    if(!snap)return
    const previous=info.scrollTop
    const open=$('.workflow',info)?.open
    Sky.detach(info)
    const id=selected, s=getLead(id), isLead=id===s?.id
    const {name,label}=nodes[id]
    info.className=accent(id)
    let head='', body=''
    if (chat) {
      const state=s.states[chat-1]
      head='<button data-go="'+s.id+'" class="back-lead">'+icon('left')+s.name+'</button>'+
        '<div class="preview"><canvas aria-hidden="true"></canvas></div>'+
        '<div class="chat-head"><h3>Subagent chat '+number(chat)+'</h3>'+status(state,cap(state))+'</div>'
    } else {
      head='<div class="identity">'+glyph(id)+'<div><h3>'+name+'</h3><small>'+
        (isLead?'@'+s.alias+' <span>·</span> ':'')+label+'</small></div>'+
        (isLead?(snap.machines[id].online?status('active',jobsFor(id).length?'Working':'Online'):status('idle','Offline')):'')+'</div>'
    }
    if (s) {
      if(!isLead) body=related(id.endsWith('pack')?[s.id,s.id+'-rev']:[s.id+'-pack','dot'])
      if(isLead) body=(s.states.length?chatSection(s):'')+(external?'':'<section class="detail-section history"><h3>'+icon('history')+'History</h3>'+historyList(s)+'</section>')
      body+=workflow(s)
    } else {
      const refs={scar:['rh'],rh:['scar',...shown().map(l=>l.id)],dot:[...shown().map(l=>l.id+'-rev'),'done'],done:['dot']}
      if(!external&&id==='done') body+='<p class="explanation">Boss approval is the final step. No approval is pending in this example.</p>'
      body+=related(refs[id])
    }
    info.innerHTML='<section class="detail-section identity-section">'+head+facts(id)+'</section>'+jobsPanel(id)+body
    if (chat) Sky.attach($('.preview canvas',info),s.map,s.map.points[chat-1])
    if (keepScroll && open && $('.workflow',info)) $('.workflow',info).open=true
    info.scrollTop=keepScroll?previous:0
  }
  function markSelected() {
    $$('[data-id]',stage).forEach(n=>{
      const on=n.dataset.id===selected && !aside.hidden
      pressed(n,on)
      const item=n.closest('.lead-card')||n
      item.classList.toggle('selected',on)
    })
    $$('[data-star]',stage).forEach(b=>{
      const active=b.dataset.owner===selected && +b.dataset.star===chat && !aside.hidden
      pressed(b,active)
    })
  }
  function showPanel(open) {
    panelOpen=open
    aside.hidden=!open
    $('#inspector').hidden=open
    $('#inspector').setAttribute('aria-expanded',String(open))
    $('#gateway').classList.toggle('panel-open',open)
    if(open) {
      renderDetails()
      if(small.matches && !aside.contains((_sr.activeElement||document.activeElement))) $('#close').focus({preventScroll:true})
    } else {
      Sky.detach(info)
      if(aside.contains((_sr.activeElement||document.activeElement)) && !focusMode) (sourceButton?.isConnected ? sourceButton : $('#inspector')).focus({preventScroll:true})
    }
    markSelected()
  }
  function select(id,n=0,source,preservePanel=false) {
    if(!Object.hasOwn(nodes,id)) return
    if(source && stage.contains(source)) sourceButton=source
    selected=id;chat=n
    if(focusMode) { focusMode=false; $('#gateway').classList.remove('focus-mode');updateFocusButton() }
    showPanel(preservePanel ? panelOpen && !small.matches : true)
    hideTip()
  }

  // Filters leave the route visible for context while isolating the matching stages.
  function setHighlights() {
    stage.dataset.filter=filter
    $$('[data-filter]').forEach(b=>pressed(b,b.dataset.filter===filter))
    Sky.highlight(filter==='working')
  }
  function changeFilter(key) {
    const was=filter
    filter=key
    setHighlights()
    if(key==='working') {
      const s=getLead(selected)||shown()[0]
      if(shown().some(a=>a.mode==='collapsed')) {
        for (const a of shown()) if(a.mode==='collapsed') a.mode='compact'
        renderStage()
      }
      select(s.id,0,null,true)
    }
    if(key==='review') select((shown().find(s=>reviewing(s.id+'-rev'))||shown()[0]).id+'-rev',0,null,true)
    if(key==='needs') {
      const issue=snap.jobs.find(j=>j.idle>=300)?.node||ids.find(k=>!snap.machines[k].online)
      select(issue||'done')
      if(!issue)notify('No current alerts')
    }
    if(key==='all' && was!=='all') select((getLead(selected)||shown()[0]).id,0,null,true)
    if(key!=='all') reveal(selected)
  }
  function reveal(id) {
    const target=$('[data-group="'+id+'"]',stage)||$('[data-id="'+id+'"]',stage)
    if(!target) return
    const b=target.getBoundingClientRect(), r=scroll.getBoundingClientRect()
    if(b.top<r.top||b.bottom>r.bottom) scroll.scrollTop+=b.top-r.top+(b.height-r.height)/2
    if(b.left<r.left||b.right>r.right) scroll.scrollLeft+=b.left-r.left+(b.width-r.width)/2
  }
  function setMode(mode,id) {
    if(id) leadById(id).mode=mode
    else shown().forEach(s=>s.mode=mode)
    renderStage()
    if(panelOpen) renderDetails(true)
    if(id) reveal(id)
  }
  function chooseHost(id) {
    host=id
    $('#host-label').textContent=host==='all'?'all-nucs':leadById(host).alias
    $$('[data-host]').forEach(el=>pressed(el,el.dataset.host===host))
    filter='all'
    selected=shown()[0].id;chat=0
    initial=true;fit=false;manualZoom=false
    renderStage()
    showPanel(panelOpen)
    scroll.scrollTop=0
    scroll.scrollLeft=(scroll.scrollWidth-scroll.clientWidth)/2
  }
  function updateFocusButton() {
    pressed($('#isolate'),focusMode)
    $('#unfocus').hidden=!focusMode
  }
  let beforeFocus=true
  function toggleFocus() {
    focusMode=!focusMode
    if(focusMode) beforeFocus=panelOpen
    $('#gateway').classList.toggle('focus-mode',focusMode)
    showPanel(focusMode?false:beforeFocus)
    updateFocusButton()
    const toggle=focusMode?$('#unfocus'):$('#isolate')
    toggle.focus({preventScroll:true})
  }
  function hideTip() { tip.hidden=true }
  function tooltip(b) {
    const s=leadById(b.dataset.owner), n=+b.dataset.star
    const box=b.getBoundingClientRect(), r=$('#universe').getBoundingClientRect()
    tip.hidden=false
    tip.className=accent(s.id)
    const state=s.states[n-1]
    tip.innerHTML='<i class="key '+state+'"></i>Chat '+number(n)+' <span>·</span> '+cap(state)
    tip.innerHTML+=' · '+place(s.id)+' · '+safe(snap.machines[s.id].chats[n-1]?.job)
    tip.style.left=clamp(box.left-r.left+box.width/2-tip.offsetWidth/2,6,r.width-tip.offsetWidth-6)+'px'
    tip.style.top=(box.top-r.top<44 ? box.bottom-r.top+4 : box.top-r.top-tip.offsetHeight-4)+'px'
  }
  function stepStar(b,key) {
    const group=b.parentElement
    const all=$$('[data-star]',group)
    const next=(+b.dataset.star-1+key+all.length)%all.length
    all.forEach((t,i)=>t.tabIndex=i===next?0:-1)
    all[next].focus()
  }
  const hostNames=[['all','all-nucs'],...leads.map(s=>[s.id,s.alias])]
  function setupShell() {
    $$('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon))
    $('#tabs').innerHTML=Object.entries({bots:'agents',conversations:'chat',graph:'graph',usage:'usage'}).map(([key,i])=>
      '<button data-tab="'+key+'" aria-label="'+cap(key)+'" aria-pressed="'+(key==='graph')+'">'+icon(i)+'<span>'+cap(key)+'</span></button>'
    ).join('')
    $('#hosts').innerHTML=hostNames.map(([id,label])=>
      '<button data-host="'+id+'" aria-pressed="'+(id==='all')+'">'+icon('computer')+label+icon('check')+'</button>'
    ).join('')
    $('#views').innerHTML=modes.map((mode,i)=>
      '<button data-view="'+mode+'">'+icon(['layers','expand','compact'][i])+cap(mode)+icon('check')+'</button>'
    ).join('')
  }
  function menus(picker) {
    $$('.picker').forEach(p=>{
      const open=picker===p && p.getAttribute('aria-expanded')==='false'
      p.setAttribute('aria-expanded',String(open))
      $('#'+p.getAttribute('aria-controls')).hidden=!open
    })
  }

  // Shell navigation stays local and read-only. It only summarizes the same
  // sample that supplies the graph, never queries a gateway or runs a job.
  function summary(tab) {
    if(external){notify('Open this view in OMH Desktop');return}
    const group=shown()
    const names={home:'Gateway',bots:'Bots',conversations:'Conversations',usage:'Usage'}
    let content=''
    if(tab==='conversations') content=group.map(s=>'<h3>'+s.name+'</h3>'+historyList(s)).join('')
    else if(tab==='usage') content=group.map(s=>'<h3>'+s.name+' · '+s.states.length+' chats</h3>'+counts(s)).join('')
    else {
      if(tab==='home') content+='<p>SSH · Read only · 2 gateways · 6 bots · 649 conversations</p>'
      content+=related(['rh',...group.map(s=>s.id),'dot'])
    }
    sheet.innerHTML='<header><h2 id="sheet-title">'+names[tab]+'</h2><span class="example">Example state</span>'+
      control('data-dismiss','close','Return to graph')+'</header><div class="summary-content">'+content+'</div>'
    sheet.showModal()
  }
  let noticeTimer
  function notify(text) {
    $('#notice').textContent=text
    clearTimeout(noticeTimer)
    noticeTimer=setTimeout(()=>$('#notice').textContent='',2200)
  }

  function bind() {
    _sr.addEventListener('click',e=>{
      if(!snap)return
      const b=e.target.closest('button')
      const picker=b?.closest('.picker')
      menus(picker)
      if(!b||picker) return
      const d=b.dataset
      if(d.tab && d.tab!=='graph') summary(d.tab)
      if(b.id==='home') summary('home')
      if('dismiss' in d) sheet.close()
      if(b.id==='refresh') {
        renderStage()
        if(panelOpen) renderDetails(true)
        notify(external?'View refreshed':'Example refreshed')
      }
      if(d.host) { chooseHost(d.host);$('#host').focus() }
      if(d.view) { setMode(d.view);$('#density').focus() }
      if(d.filter) changeFilter(d.filter)
      if(d.zoom) setZoom(d.zoom)
      if(b.id==='close'||b.id==='scrim') showPanel(false)
      if(b.id==='inspector') showPanel(true)
      if(b.id==='isolate'||b.id==='unfocus') toggleFocus()
      if(d.id) select(d.id,0,b)
      if(d.go) {
        if(sheet.open) sheet.close()
        select(d.go)
        reveal(d.go)
      }
      if(d.star||d.chat) {
        select(d.owner,+(d.star||d.chat),b)
        if(d.chat && !small.matches) {
          reveal(d.owner)
          $('[data-chat="'+d.chat+'"]',info).focus({preventScroll:true})
        }
      }
      if(d.expand||d.toggle) {
        const s=leadById(d.expand||d.toggle)
        const next=d.expand?(s.mode==='expanded'?'compact':'expanded'):(s.mode==='collapsed'?'compact':'collapsed')
        const target=info.contains(b)?info:stage
        setMode(next,s.id)
        $('[data-'+(d.expand?'expand':'toggle')+'="'+s.id+'"]',target)?.focus({preventScroll:true})
      }
    })
    sheet.addEventListener('click',e=>{if(e.target===sheet) {
      const r=sheet.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) sheet.close()
    }})
    document.addEventListener('keydown',e=>{
      if(sheet.open) return
      if(!snap)return
      const key=e.key
      if(key==='Tab' && small.matches && panelOpen) {
        const list=$$('button:not([disabled]), summary',aside).filter(el=>el.offsetWidth>0)
        const edge=e.shiftKey?list[0]:list.at(-1)
        if((_sr.activeElement||document.activeElement)===edge) { e.preventDefault(); (e.shiftKey?list.at(-1):list[0]).focus() }
      }
      if(key==='Escape') {
        const picker=$('.picker[aria-expanded=true]')
        if(picker) {menus();picker.focus()}
        else if(focusMode) toggleFocus()
        else if(panelOpen) showPanel(false)
        hideTip()
      }
      if(e.ctrlKey||e.metaKey||e.altKey) return
      if(['ArrowLeft','ArrowUp','ArrowDown','ArrowRight'].includes(key)) {
        const dir=['ArrowLeft','ArrowUp'].includes(key)?-1:1
        if(e.target.matches('[data-star]')) { e.preventDefault(); stepStar(e.target,dir) }
        const menu=e.target.closest('.menu-wrap')
        if(menu) {
          e.preventDefault()
          if($('.menu',menu).hidden) menus($('.picker',menu))
          const opts=$$('.menu button',menu)
          opts[(opts.indexOf(e.target)+dir+opts.length)%opts.length].focus()
        }
      }
      if(key==='+'||key==='=') setZoom('in')
      if(key==='-') setZoom('out')
      if(key==='0') setZoom('reset')
      if(key.toLowerCase()==='f') setZoom('fit')
    })
    stage.addEventListener('pointerover',e=>{
      const b=e.target.closest('[data-star]')
      if(b && e.pointerType!=='touch') tooltip(b)
    })
    stage.addEventListener('focusin',e=>{if(e.target.matches('[data-star]:focus-visible')) tooltip(e.target)})
    stage.addEventListener('focusout',hideTip)
    stage.addEventListener('pointerout',hideTip)
    scroll.addEventListener('scroll',hideTip)
    _sr.addEventListener('focusin',e=>{
      if(!e.target.closest('.menu-wrap')) menus()
    })
    scroll.addEventListener('wheel',e=>{
      if(!e.ctrlKey&&!e.metaKey) return
      e.preventDefault()
      setZoom(e.deltaY<0?'in':'out',e.clientX,e.clientY)
    },{passive:false})
    let drag
    scroll.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'||e.target.closest('button')||e.button!==0) return
      drag={x:e.clientX,y:e.clientY,l:scroll.scrollLeft,t:scroll.scrollTop}
      scroll.setPointerCapture(e.pointerId)
      scroll.classList.add('dragging')
    })
    scroll.addEventListener('pointermove',e=>{
      if(!drag) return
      scroll.scrollLeft=drag.l+drag.x-e.clientX
      scroll.scrollTop=drag.t+drag.y-e.clientY
    })
    scroll.addEventListener('lostpointercapture',()=>{drag=null;scroll.classList.remove('dragging')})
    new ResizeObserver(()=>{hideTip();layout()}).observe(scroll)
    small.addEventListener('change',()=>{showPanel(!small.matches&&!focusMode)})
  }

  const external=true
  const ids=['scar','rh','s2','s3','s4']
  const names=['SCAR','NUC 1','NUC 2','NUC 3','NUC 4']
  const place=id=>names[ids.indexOf(id)]||'Unassigned'
  const safe=v=>String(v??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const seed=leads.map(s=>s.states.slice())
  let tick=0, snap, latest, replay=false, last=0, stale=false, history=[]
  function example(t){
    const machines={}
    ids.forEach((id,i)=>{
      const online=i!==4 || t%40>=16
      const ram=[32,46,68,52,38][i]+Math.round(3*Math.sin(t/3+i))
      const chats=i<2||!online?[]:seed[i-2].map((state,k)=>({
        state:state==='active'&&(t%8)>4&&k<6?'done':state,
        job:['F-218','F-221','F-225'][i-2]
      }))
      machines[id]={online,ram,chats}
    })
    const jobs=[
      ['F-218','Gateway session sync','s2',52+t%18,'s2',0],
      ['F-217','Worker Watch alerts','s2-rev',74+t%22,'s2',0],
      ['F-221','Provider routing','s3',30+t%30,'s3',0],
      ['F-220','Archive index','s3-pack',68,'s3',0],['F-223','Log export','s3',41,'s3',380],
      ['F-216','Usage tab fix','dot',98,'scar',0],
      ['F-222','Fleet reader','rh',12,'rh',0]]
    if(machines.s4.online)jobs.push(['F-225','History refresh','s4',20+t%40,'s4',0])
    const hop=t%6
    const packets=[['scar','rh','F-222'],['rh','s2','F-218'],['s3','s3-pack','F-220'],['s2-pack','s2-rev','F-217'],['s2-rev','dot','F-216'],['dot','done','F-215']]
    return {time:Date.now(),machines,jobs:jobs.map(([id,title,node,progress,host,idle])=>({id,title,node,progress,host,idle})),packets:[packets[hop],packets[(hop+2)%6],packets[(hop+4)%6],...(t%4<3?[packets[1],packets[1],packets[4],packets[3]]:[])],history:377}
  }
  const jobsFor=id=>snap.jobs.filter(j=>j.host===id && j.node!=='done')
  const reviewing=id=>snap.jobs.some(j=>j.node===id&&snap.machines[j.host].online)
  function load(id){
    const m=snap.machines[id]
    return m.online?'<span class="tele"><span><i style="--ram:'+(m.ram??0)+'%"></i>'+(m.ram==null?'—':m.ram+'%')+' RAM</span><span>'+m.chats.filter(c=>c.state==='active').length+' agents</span><span>'+jobsFor(id).length+(jobsFor(id).length===1?' card':' cards')+'</span></span>':'<span class="warn">Offline</span>'
  }
  function cards(list){
    return list.map(j=>'<button class="job" data-go="'+j.node+'"><span><strong>'+safe(j.id)+'</strong> '+safe(j.title)+'</span><b>'+j.progress+'%</b><progress value="'+j.progress+'" max="100"></progress><small>'+place(j.host)+' · '+nodes[j.node].name+(j.idle>=300?' · Idle '+Math.floor(j.idle/60)+'m':'')+'</small></button>').join('')||'<p class="empty">No running cards</p>'
  }
  function jobsPanel(id){
    const key=getLead(id)?.id||id
    const m=snap.machines[key]
    const list=chat?snap.jobs.filter(j=>j.id===m.chats[chat-1]?.job):id===key&&m?jobsFor(key):snap.jobs.filter(j=>j.node===id)
    return '<section class="detail-section" id="jobs">'+(m?load(key):'')+'<h3>Job location <span class="total">'+list.length+'</span></h3>'+cards(list)+'</section>'
  }
  function decorate(){
    if(!snap)return
    for(const id of ids){
      const m=snap.machines[id],el=$('[data-group="'+id+'"]',stage)||$('[data-id="'+id+'"]',stage)
      if(!el)continue
      el.classList.toggle('offline',!m.online)
      if(id==='rh')$('.fm-text small',el).textContent='Gateway · '+(snap.history??'—')+' history chats'
      let box=$('.load',el)
      if(!box){box=document.createElement('span');box.className='load';el.append(box)}
      box.innerHTML=load(id)
      if(!m.online&&el.matches('.lead-card'))box.remove()
      el.classList.toggle('issue',!m.online||jobsFor(id).some(j=>j.idle>=300))
      if(!m.online&&el.matches('.lead-card')&&!$('.empty',el)) {
        el.innerHTML='<button data-id="'+id+'" class="lead-header">'+glyph(id)+'<b>'+nodes[id].name+'</b> @'+mName(id)+'<span class="warn">Offline</span></button><button data-id="'+id+'" class="empty">'+icon('computer')+'Machine unreachable<br>Waiting for heartbeat</button>'
      } else if(el.matches('.lead-card')&&!m.chats.length&&$('.star-map',el)) $('.star-map',el).innerHTML='<span class="empty">No chats assigned</span>'
    }
    for(const s of shown()){
      const rev=$('[data-id="'+s.id+'-rev"]',stage)
      if(!rev)continue
      const busy=suffix=>!stale&&!replay&&snap.jobs.some(j=>j.node===s.id+suffix&&j.idle<300&&snap.machines[j.host].online)
      $('[data-id="'+s.id+'-pack"]',stage).classList.toggle('tracing',busy('-pack'))
      const active=reviewing(s.id+'-rev')
      rev.classList.toggle('tracing',busy('-rev'))
      for(const suffix of ['-pack','-rev'])$('[data-id="'+s.id+suffix+'"]',stage).classList.toggle('offline',!snap.machines[s.id].online)
      const job=snap.jobs.find(j=>j.node===s.id+'-rev')
      $('.model',rev).textContent=active?job.id+' · '+place(job.host)+' · '+job.progress+'%':place(s.id)+' · '+(snap.machines[s.id].online?'Waiting':'Offline')
      $('.test-tag',rev).textContent=active?'Reviewing · High':'Test · High'
    }
    packets()
  }
  function mName(id){return leadById(id).alias}
  function packets(){
    Flow.paint(stage,snap,stale,replay)
  }
  function applySnapshot(data){
    const old=snap
    snap=data
    let rebuild=!old
    leads.forEach(s=>{
      const m=data.machines[s.id]
      const states=m.online?m.chats.map(c=>c.state):[]
      if(states.join()!==s.states.join()||old?.machines[s.id].online!==m.online){
        s.states=states
        for(const k of ['active','idle','done','failed'])s[k]=states.filter(v=>v===k).length
        s.map=Sky.constellation(s)
        rebuild=true
      }
    })
    if(chat&&!getLead(selected)?.states[chat-1])chat=0
    if(rebuild)renderStage()
    else decorate()
    if(panelOpen){
      if(rebuild||!$('#jobs'))renderDetails(true)
      else $('#jobs').outerHTML=jobsPanel(selected)
    }
    const offline=ids.filter(k=>!data.machines[k].online)
    $('.fm-title p').textContent='Read only   ·   '+(5-offline.length)+'/5 machines online   ·   '+data.jobs.filter(j=>j.node!=='done').length+' running cards   ·   '+leads.reduce((n,s)=>n+s.active,0)+' active subagents'
    $('.gw-status').textContent=replay?'Replay':stale?'Stale':external?'Live':'Simulation'
    $('.headline .example').textContent=external?(stale?'Stale feed':'Fleet feed'):'Example state'
    const _al=[...offline.map(k=>nodes[k].name+' offline'),...data.jobs.filter(j=>j.idle>=300).map(j=>j.id+' idle '+Math.floor(j.idle/60)+'m')];$('#alarms').textContent=_al.length>2?_al.slice(0,2).join('  ·  ')+'  ·  +'+(_al.length-2)+' more':_al.join('  ·  ')
    $('#clock').textContent=new Date(data.time).toLocaleTimeString('en-GB')
  }
  function receive(d){
    if(!d||!(d.history==null||Number.isSafeInteger(d.history))||!Number.isFinite(d.time)||d.time<=(latest?.time??0)||!ids.every(k=>{
      const m=d.machines?.[k]
      return m&&typeof m.online==='boolean'&&(!m.online||m.ram===null||(Number.isInteger(m.ram)&&m.ram>=0&&m.ram<=100))&&Array.isArray(m.chats)&&m.chats.length<=30&&m.chats.every(c=>['active','idle','failed','done'].includes(c.state))
    })||!Array.isArray(d.jobs)||!d.jobs.every(j=>ids.includes(j.host)&&Object.hasOwn(nodes,j.node)&&Number.isFinite(j.progress)&&j.progress>=0&&j.progress<=100)||!Array.isArray(d.packets)||!d.packets.every(p=>Array.isArray(p)&&p.length===3))return
    const isFirst=!latest;if(isFirst&&external){aside.hidden=!panelOpen;$('#gateway').classList.add('ready')}
    latest=d;last=Date.now();stale=false
    history.push(d)
    if(history.length>120)history.shift()
    if(replay||document.hidden)return
    $('#seek').max=history.length-1;$('#seek').value=history.length-1
    applySnapshot(d)
    if(isFirst)requestAnimationFrame(()=>{try{setZoom('fit')}catch{}})
  }
  function start(){
    const bar=document.createElement('div')
    bar.className='timeline'
    bar.innerHTML=icon('history')+'<b id="clock">—</b><input id="seek" aria-label="Replay recent snapshots" type="range" min="0" max="0" value="0"><button id="now">Now</button><button id="alarms"></button>'
    $('.fm').append(bar)
    let buffer=[]
    $('#seek').oninput=e=>{
      if(!replay)buffer=history.slice()
      if(!buffer.length)return
      replay=true;applySnapshot(buffer[+e.target.value])
    }
    $('#now').onclick=()=>{
      if(!latest)return
      replay=false
      $('#seek').max=history.length-1;$('#seek').value=history.length-1
      applySnapshot(latest)
    }
    $('#alarms').onclick=()=>changeFilter('needs')
    const update=()=>{
      if(document.hidden)return
      if(!external)receive(example(tick++))
      else if(last&&Date.now()-last>10000&&!stale){stale=true;if(!replay)applySnapshot(latest)}
    }
    if(external){
      $('.gw-status').textContent='Connecting'
      $('.headline .example').textContent='Waiting for telemetry'
      $('.fm-title p').textContent='Read only'
      $('#scroll').inert=true
      stage.innerHTML='<div class="empty">Waiting for a fleet snapshot…</div>'
      // Live snapshots pushed directly via api.receive(snap)
    }
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!replay)$('#now').click()})
    update()
    const _iv=setInterval(update,2000);api._cleanup.push(()=>clearInterval(_iv))
  }

  Flow.setup()
  setupShell()
  Sky.init($('#universe'),$('#motion'))
  start()
  bind()
  api.receive=d=>{receive(d);if(latest)$('#scroll').inert=false};api.fit=()=>{try{setZoom('fit')}catch{}};})()

  return {
    receive: d => api.receive(d),
    fit: () => api.fit(),
    unmount: () => {
      for (const fn of api._cleanup) { try { fn() } catch {} }
      api._cleanup.length = 0;
      _sr.innerHTML = '';
    }
  };
}
