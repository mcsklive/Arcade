/* Christmas Office Arcade 2026 — inline line-icon set.
   One 24px grid, 1.5 stroke, currentColor. No emoji, no icon font, no CDN:
   the page has to render exactly the same offline and in a sandboxed preview. */
(() => {
  'use strict';
  const P = {
    home: '<path d="M3 10.7 12 3.5l9 7.2V20a1 1 0 0 1-1 1h-5.2v-6.4H9.2V21H4a1 1 0 0 1-1-1z"/>',
    gamepad:
      '<rect x="2.5" y="7.5" width="19" height="9.5" rx="3"/><path d="M7 10.6v3.8M5.1 12.5h3.8"/>' +
      '<circle cx="15.8" cy="11.6" r=".9"/><circle cx="17.9" cy="13.7" r=".9"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r=".9"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.4v9.2M9.6 9.6h4a1.9 1.9 0 0 1 0 3.8h-4"/>',
    gift:
      '<rect x="3.2" y="8.4" width="17.6" height="4" rx="1"/><path d="M4.6 12.4v7.2a1 1 0 0 0 1 1h12.8a1 1 0 0 0 1-1v-7.2"/>' +
      '<path d="M12 8.4V20.6"/><path d="M12 8.4S10.6 4 8.4 4a2 2 0 0 0 0 4.4zM12 8.4S13.4 4 15.6 4a2 2 0 0 1 0 4.4z"/>',
    medal:
      '<circle cx="12" cy="9.6" r="5.1"/><path d="M8.7 14.1 7.2 21l4.8-2.6 4.8 2.6-1.5-6.9"/>',
    trophy:
      '<path d="M8 4h8v5.2a4 4 0 0 1-8 0z"/><path d="M8 5.4H5.2v1.9A3 3 0 0 0 8 10.3M16 5.4h2.8v1.9a3 3 0 0 1-2.8 3"/>' +
      '<path d="M12 13.4v3.9M9 20.6h6"/>',
    user: '<circle cx="12" cy="8.2" r="3.9"/><path d="M4.4 20.6c0-3.7 3.4-5.9 7.6-5.9s7.6 2.2 7.6 5.9"/>',
    shield: '<path d="M12 3.4 20 6v5.7c0 4.6-3.4 7.6-8 8.9-4.6-1.3-8-4.3-8-8.9V6z"/>',
    tree:
      '<path d="M12 3.2 16.2 9.4h-2.6l3.3 4.9h-2.8l3 4.5H6.9l3-4.5H7.1l3.3-4.9H7.8z"/><path d="M12 18.8v2.6"/>',
    lock: '<rect x="4.4" y="10.4" width="15.2" height="10.2" rx="2"/><path d="M8.2 10.4V7.6a3.8 3.8 0 0 1 7.6 0v2.8"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11.2v5.1"/><circle cx="12" cy="8.2" r=".9"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.6"/><path d="M15.6 15.6 20.4 20.4"/>',
    bell:
      '<path d="M18 16.2H6l1.4-2.1V10a4.6 4.6 0 0 1 9.2 0v4.1z"/><path d="M10.4 19a1.7 1.7 0 0 0 3.2 0"/>',
    snowflake:
      '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M19.6 7.6 4.4 16.4"/><path d="M9.4 4.6 12 7.2l2.6-2.6M9.4 19.4 12 16.8l2.6 2.6"/>',
    cards: '<rect x="7.2" y="3.4" width="9.6" height="14" rx="1.6"/><path d="M4.5 7.4v11.2a1.6 1.6 0 0 0 1.6 1.6h7.6"/>',
    wheel:
      '<circle cx="12" cy="12" r="8.4"/><path d="M12 3.6v16.8M3.6 12h16.8M6.1 6.1l11.8 11.8M17.9 6.1 6.1 17.9"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.3c-.8.5-1.2 1-1.2 1.9"/><circle cx="12" cy="16.6" r=".9"/>',
    flag: '<path d="M6 20.6V4M6 4.6h9l-1.4 3.4 1.4 3.4H6"/>',
    star: '<path d="M12 3.6l2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8z"/>',
    sparkle:
      '<path d="M12 3.4l1.9 4.7 4.7 1.9-4.7 1.9L12 16.6l-1.9-4.7L5.4 10l4.7-1.9z"/><path d="M18.2 16.4l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    play: '<path d="M8.6 5.4 18.6 12l-10 6.6z"/>',
    volume: '<path d="M4.6 9.6h3.2L12 6v12L7.8 14.4H4.6z"/><path d="M15.6 9.4a4 4 0 0 1 0 5.2M18 7a7 7 0 0 1 0 10"/>',
    mute: '<path d="M4.6 9.6h3.2L12 6v12L7.8 14.4H4.6z"/><path d="M16.2 9.8l4 4.4M20.2 9.8l-4 4.4"/>',
    camera:
      '<path d="M3.4 9.4A1.8 1.8 0 0 1 5.2 7.6h2.4l1.3-2h6.2l1.3 2h2.4a1.8 1.8 0 0 1 1.8 1.8v8.4a1.8 1.8 0 0 1-1.8 1.8H5.2a1.8 1.8 0 0 1-1.8-1.8z"/>' +
      '<circle cx="12" cy="13" r="3.4"/>',
    receipt:
      '<path d="M6 3.6h12v17l-3-2-3 2-3-2-3 2z"/><path d="M9.2 8.6h5.6M9.2 12.4h5.6"/>',
    package:
      '<path d="M20.6 8.2 12 3.4 3.4 8.2v7.6l8.6 4.8 8.6-4.8z"/><path d="M3.4 8.2 12 13l8.6-4.8M12 13v7.6"/>',
    alert: '<path d="M12 4.2 21 19.6H3z"/><path d="M12 9.8v4.2"/><circle cx="12" cy="16.8" r=".9"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.4 8.6 13.6 13.6 8.6 15.4l1.8-5z"/>',
    chart: '<path d="M4.6 20.4h14.8"/><path d="M7.4 20.4v-5.2M12 20.4V8.6M16.6 20.4v-8"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.6V12l3 2"/>',
    chevron: '<path d="M9.4 5.6 15.8 12l-6.4 6.4"/>',
    // Sidebar collapse: a rail with its own edge marker.
    // Delight layer: snow switch + back-to-top.
    flake: '<path d="M12 3.4v17.2M4.6 7.7l14.8 8.6M19.4 7.7 4.6 16.3"/><path d="M9.6 4.8 12 7.2l2.4-2.4M9.6 19.2 12 16.8l2.4 2.4"/>',
    // Date-range picker.
    calendar: '<rect x="3.6" y="5.2" width="16.8" height="15.2" rx="2.2"/><path d="M3.6 9.6h16.8M8.2 3.4v3.4M15.8 3.4v3.4"/>',
    'chevron-down': '<path d="M5.6 9.4 12 15.8l6.4-6.4"/>',
    arrowUp: '<path d="M12 19.4V5.2M5.8 11.4 12 5.2l6.2 6.2"/>',
    panel: '<rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.4"/><path d="M9.6 4.4v15.2"/><path d="M14.4 10.2 12.4 12l2 1.8"/>',
    check: '<path d="M4.8 12.6l4.6 4.6L19.2 7.4"/>',
    download: '<path d="M12 3.8v11.4M7.6 11l4.4 4.4L16.4 11"/><path d="M4.6 19.8h14.8"/>',
    share: '<path d="M12 16.2V4.4M7.8 8.6 12 4.4l4.2 4.2"/><path d="M5 14v5.2a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V14"/>',
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 3.2v2.4M12 18.4v2.4M3.2 12h2.4M18.4 12h2.4M6 6l1.7 1.7M16.3 16.3 18 18M18 6l-1.7 1.7M7.7 16.3 6 18"/>',
    hat: '<path d="M5.4 17.6c0-4.2 2.6-9 6.6-9s6.6 4.8 6.6 9a1.6 1.6 0 0 1-1.6 1.6H7a1.6 1.6 0 0 1-1.6-1.6z"/><path d="M4.6 19.2h14.8"/><circle cx="12" cy="5" r="1.4"/>',
    antlers: '<path d="M12 20.4v-6.6M12 13.8c-2.5 0-4.2-1.7-4.2-4.2M12 13.8c2.5 0 4.2-1.7 4.2-4.2"/><path d="M7.8 9.6 5.2 7.4M7.8 9.6 6.4 6M16.2 9.6l2.6-2.2M16.2 9.6 17.6 6"/>',
    glasses: '<circle cx="7.4" cy="13.6" r="3.2"/><circle cx="16.6" cy="13.6" r="3.2"/><path d="M10.6 13.6h2.8M4.2 12.4 5.8 9M19.8 12.4 18.2 9"/>',
    frame: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M4 15h16"/>',
    // Café: a takeaway cup with a lid and two steam curls, plus a latte glass.
    cup: '<path d="M6.4 8.6h9.2l-.9 10.1a1.6 1.6 0 0 1-1.6 1.5H8.9a1.6 1.6 0 0 1-1.6-1.5z"/><path d="M5.6 8.6h10.8"/><path d="M8.2 4.4c0 1.1 1 1.3 1 2.4M11.4 4c0 1.2 1 1.4 1 2.6"/>',
    latte: '<path d="M6.2 7.6h9.4v6.6a4.2 4.2 0 0 1-4.2 4.2h-1a4.2 4.2 0 0 1-4.2-4.2z"/><path d="M15.6 9.1h1.6a2.3 2.3 0 0 1 0 4.6h-1.6"/><path d="M4.6 20.8h12.6"/>',
    tea: '<path d="M6.2 8.4h10v5.9a4.6 4.6 0 0 1-4.6 4.6h-.8a4.6 4.6 0 0 1-4.6-4.6z"/><path d="M16.2 10h1.5a2.2 2.2 0 0 1 0 4.4h-1.5"/><path d="M9.4 5.2c0-1 .9-1.2.9-2.2M12.6 5c0-1 .9-1.2.9-2.2"/>',
    cocoa: '<rect x="5.4" y="7.8" width="13.2" height="12.6" rx="3.2"/><path d="M8.6 5.2h6.8"/><path d="M9.4 4.4c0-.9.8-1 .8-1.9M13.8 4.2c0-.9.8-1 .8-1.9"/>',
  };
  function svg(name, size) {
    const body = P[name];
    if (!body) return '';
    const s = size || 18;
    return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  function hydrate(root) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('[data-icon]').forEach(node => {
      if (node.dataset.iconDone === '1') return;
      const markup = svg(node.dataset.icon, Number(node.dataset.iconSize) || undefined);
      if (!markup) return;
      node.innerHTML = markup;
      node.dataset.iconDone = '1';
    });
  }
  window.arcadeIcons = Object.freeze({ svg, hydrate, names: Object.keys(P) });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => hydrate());
  else hydrate();
})();
