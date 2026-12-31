/* Local, stroke-based substitutes for the desktop shell's icon and bot helpers. */
export const Art = (() => {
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
    dot: '<path d="M12 7V4m-9 8H2v4h1m18-4h1v4h-1"/><rect x="4" y="7" width="16" height="13" rx="5"/><circle cx="12" cy="3.5" r="1.3" fill="currentColor"/><path d="M9 12v3m6-3v3" stroke-width="2.3"/>'
  }
  function icon(name) {
    const body = paths[name]
    return '<svg class="i i-' + name + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (body[0] === '<' ? body : '<path d="' + body + '"/>') + '</svg>'
  }
  const model = '<svg class="modelmark" aria-hidden="true" viewBox="0 0 28 22" fill="#6799ff"><path d="M26.6 3c-.5 2.2-2.1 3.3-3.8 3.9.1-2.1-1.6-4.7-3.2-5.2-1.1 2.2-.9 4.5.5 6.6l-3.4 3.5C13.3 8.4 10 5.1 6.5 5.3 2.3 5.5 0 9.1 1 13c1.3 5.1 6.4 7.8 12.3 7.6 5-.1 9.2-4 9.9-9.3 2.5-1.5 4.5-5.6 3.4-8.3ZM3.3 10.6c1.2-6.4 8.8 3.5 11.6 6C11.4 18.5 2.6 15 3.3 10.6Z"/><circle cx="8" cy="12.8" r="1.05"/></svg>'
  return { icon, model }
})()

export default Art
