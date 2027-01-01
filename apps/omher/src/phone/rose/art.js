/* Local, stroke-based substitutes for the desktop shell's icon and bot helpers. */
const Art = (() => {
  const paths = {
    menu: 'M3 7h18M3 16h12',
    compose: 'M12 5H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-6M18 3l3 3-10 10-4 1 1-4Z',
    send: 'M12 20V4m-7 7 7-7 7 7',
    mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-3 0h6"/>',
    voice:'M3 10v4m4-9v14m5-17v20m5-15v10m4-8v6',
    copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M4 16q-1 0-1-2V6q0-3 3-3h8q2 0 2 1"/>',
    volume:'M3 9v6h4l5 4V5L7 9ZM16 9q3 3 0 6m3-9q5 6 0 12',
    photo:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M4 17l5-5 5 5 3-3 4 4"/><circle cx="15" cy="9" r="1.5"/>',
    file:'M5 2h10l4 4v16H5ZM14 2v5h5M9 12h6m-6 4h4',
    camera:'<path d="M3 6h4l2-3h6l2 3h4v14H3Z"/><circle cx="12" cy="13" r="4"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    text:'M3 19L9 4l6 15M5 14h8m3 5 3-8 3 8m-5-3h4',
    moon:'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z',
    offline:'M3 3l18 18M2 9q1.5-1.5 4-2.4M10 5.3Q17 5 22 9M5 13q2-2 5-2m5 0 4 2m-10 4q3-3 6 0m-3 3h.1',
    eye:'<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.3"/>',
    globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',
    search: '<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>',
    plugins:"M3 3h7v8H3ZM14 3h7v7h-7ZM3 15h7v6H3Zm11 3h7m-3.5-3.5v7",
    inbox:"M3 14l4-10h10l4 10v6H3Zm0 0h5l2 3h4l2-3h5",
    shuffle:"M3 6h3q3 0 6 6t6 6h3m-3-3 3 3-3 3M3 18h3q1 0 3-2m6-8q2-2 3-2h3m-3-3 3 3-3 3",
    tune:"M3 8h10m4 0h4M3 16h4m4 0h10M15 5v6m-6 2v6",
    gauge:"M2 18a10 10 0 1 1 20 0ZM12 15l5-6",
    gear:'<circle cx="12" cy="12" r="3"/><path d="M10 2h4l1 3 3 1 2 1 2 4-2 2v3l-3 3-2 0-1 3h-4l-1-3-3-1-2-1-2-4 2-2V8l3-3h2Z"/>',
    download:"M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6",
    share:"M12 15V2M7 7l5-5 5 5M3 11v10h18V11",
    branch:'<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M6 2v14m0 0q11 0 12-8"/>',
    pin:"M14 3l7 7-3 1-4 4-1 4-8-8 4-1 4-4Z M9 15l-6 6",
    terminal:"M4 6l6 6-6 6m8 0h8",
    alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.2"/>',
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

// Small vector companions, with no external images or fonts.
function avatar(id,online=true) {
  if(id==='dot')return '<span class="avatar dot">'+Art.icon('dot')+'</span>'
  if(id[0]==='r')return '<span class="avatar review r'+id[1]+'">'+Art.icon('review')+'</span>'
  const n=Number(id[1])||1
  return '<span class="avatar jelly j'+n+'"><svg viewBox="0 0 64 64" aria-hidden="true"><use href="#bot'+n+'"/></svg><i class="'+(online?'green':'gray')+'"></i></span>'
}
function companions(){
  const shapes=[
    'M3 38C3 17 17 8 32 8S61 17 61 38C61 52 48 56 32 56S3 52 3 38Z',
    'M7 32C7 16 18 5 32 5S57 16 57 32V55Q56 62 49 57L44 53Q40 50 35 56Q32 60 28 56Q24 50 19 53L14 57Q7 62 7 55Z',
    'M7 22Q6 4 23 13Q32 10 41 13Q58 4 57 22Q64 36 56 48Q48 57 32 56Q16 57 8 48Q0 36 7 22Z',
    'M28 7Q32 0 36 7L43 20 58 23Q65 24 60 31L50 41 51 55Q52 62 45 59L32 52 19 59Q12 62 13 55L14 41 4 31Q-1 24 6 23L21 20Z'
  ]
  const inks=[['#fff8ff','#a9dcff','#8884fd','#4642b5'],['#fffaff','#dbc3ff','#9975ef','#583d9b'],['#fffafb','#a0e2ef','#42869c','#29546d'],['#fff4fb','#ffb8dd','#ed699d','#a92e6c']]
  return '<svg width="0" height="0" style="position:absolute" aria-hidden="true">'+shapes.map((d,i)=>{
    const n=i+1,eyes=i===0?'<path d="M17 32q4 5 9 0m12 0q5 5 9 0" stroke="#211832" stroke-width="3.5" stroke-linecap="round" fill="none"/>':[22,42].map(x=>'<ellipse cx="'+x+'" cy="31" rx="3.4" ry="5" fill="#25172f"/><circle cx="'+(x-1)+'" cy="29.5" r="1.2" fill="white"/>').join('')
    return '<defs><radialGradient id="gl'+n+'" cx=".32" cy=".08" r="1">'+inks[i].map((v,k)=>'<stop offset="'+[0,.3,.82,1][k]+'" stop-color="'+v+'"/>').join('')+'</radialGradient><symbol id="bot'+n+'" viewBox="0 0 64 64"><path d="'+d+'" fill="url(#gl'+n+')" stroke="#ffeafe" stroke-opacity=".48"/><ellipse cx="'+(i===3?31:19)+'" cy="'+(i===3?13:18)+'" rx="5" ry="2.6" transform="rotate(-28 '+(i===3?31:19)+' 18)" fill="white" opacity=".62"/>'+eyes+'<path d="M29 37q3 3 6 0" fill="none" stroke="#291734" stroke-width="1.8" stroke-linecap="round"/><g fill="#ff80ac" opacity=".62"><ellipse cx="15" cy="38" rx="4" ry="2.3"/><ellipse cx="49" cy="38" rx="4" ry="2.3"/></g></symbol></defs>'
  }).join('')+'</svg>'
}
