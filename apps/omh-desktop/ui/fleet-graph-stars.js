import { Art } from "./fleet-graph-icons.js"

/* The data owns the state. Coordinates are in a 320 × 144 artboard and never
   encode a chat ID. Only the active list is eligible to receive a link. */
export const Sky = (() => {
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
      const pt = pos || [160, 72]
      positions.push(pt)
      p.x = pt[0] / 320
      p.y = pt[1] / 144
    }
    active.forEach((p,i) => place(p, spec.stars[i] || scatter(true)))
    if (active.length > 0 && active.length === spec.stars.length) links.push(...spec.lines)
    else if (active.length > 1) {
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
  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false, addEventListener() {}, removeEventListener() {} }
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
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(entries=>{
    for (const entry of entries) {
      const f = fields.get(entry.target)
      if (f) resize(f)
    }
  }) : { observe() {}, unobserve() {} }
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
  const visibility = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries=>{
    entries.forEach(e=>{ const f=fields.get(e.target); if(f) f.visible=e.isIntersecting })
    wake()
  }) : { observe() {}, unobserve() {} }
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

  function init(universe, button, dustEl) {
    const dust = dustEl || universe.querySelector('#dust')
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
    const dustRo = new ResizeObserver(paintDust)
    dustRo.observe(dust)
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
      document.documentElement.classList.toggle('paused',!canRun())
      button.hidden = reduce.matches
      button.innerHTML = Art.icon(manualPause ? 'play' : 'pause')
      button.title = manualPause ? 'Resume motion' : 'Pause motion'
      button.setAttribute('aria-label',button.title)
      wake()
    }
    const onBtn = () => { manualPause = !manualPause; sync() }
    button.addEventListener('click', onBtn)
    reduce.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => {
      dustRo.disconnect()
      button.removeEventListener('click', onBtn)
      reduce.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
      if (frame) { cancelAnimationFrame(frame); frame = 0 }
    }
  }
  return { init, attach, detach, constellation, setScale, highlight }
})()

export default Sky
