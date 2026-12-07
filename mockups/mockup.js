// Builds a static mockup window from window.MOCK, then places numbered callouts and the legend.
// Each page sets window.MOCK = { title, eyebrow, sub, areas?, workspaces?, status?, topMenuOpen?, after?(api), callouts[] }.
(function () {
  const LW = 1280, LH = 704, G = 2; // layout size (window minus top bar and status bar), half gutter

  // ---------- Icons (16x16, stroke) ----------
  const P = {
    chev: '<path d="M4 6l4 4 4-4"/>',
    chevr: '<path d="M6 4l4 4-4 4"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    search: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>',
    max: '<path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/>',
    restore: '<path d="M6 3v3H3M10 3v3h3M10 13v-3h3M6 13v-3H3"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    min: '<path d="M3.5 8h9"/>',
    square: '<rect x="3.5" y="3.5" width="9" height="9" rx="1"/>',
    canvas: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M5 11l2.5-3 2 2 1.5-2 1.5 3"/>',
    text: '<path d="M3 4h10M3 7h10M3 10h7M3 13h5"/>',
    outliner: '<path d="M3 3.5h5M5 3.5v8.5M5 8h3.5M5 12h3.5"/><circle cx="11" cy="8" r="1.2"/><circle cx="11" cy="12" r="1.2"/>',
    props: '<path d="M3 4h10M3 8h10M3 12h10"/><circle cx="6" cy="4" r="1.5" fill="currentColor"/><circle cx="10" cy="8" r="1.5" fill="currentColor"/><circle cx="7" cy="12" r="1.5" fill="currentColor"/>',
    console: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.5 6.5l2 1.5-2 1.5M8 10h3"/>',
    gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4"/>',
    node: '<rect x="1.5" y="3" width="5" height="4" rx="1"/><rect x="9.5" y="9" width="5" height="4" rx="1"/><path d="M6.5 5c3 0 0 6 3 6"/>',
    plug: '<path d="M6 2v3M10 2v3M4.5 5h7v3a3.5 3.5 0 01-7 0zM8 11.5V14"/>',
    warn: '<path d="M8 2l6.5 11.5h-13z"/><path d="M8 6.5v3M8 11.5v.3"/>',
    check: '<path d="M3.5 8.5l3 3 6-7"/>',
    select: '<path d="M4 2.5l8 5.5-3.5.8 2 3.7-1.6.9-2-3.7L4 12z"/>',
    move: '<path d="M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6l-2 2 2 2M12 6l2 2-2 2"/>',
    rect: '<rect x="3" y="4" width="10" height="8" rx="1"/>',
    pen: '<path d="M3 13l1-3.5L11 2.5l2.5 2.5L6.5 12z"/>',
    textT: '<path d="M3.5 3.5h9M8 3.5V13"/>',
    zoom: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5M5.5 7h3M7 5.5v3"/>',
    eye: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
    grid: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
    folder: '<path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/>',
    file: '<path d="M4 2h5l3 3v9H4z"/>',
    layers: '<path d="M8 2l6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3"/>',
    reload: '<path d="M13 8a5 5 0 11-1.5-3.5M13 2.5v3h-3"/>',
    filter: '<path d="M2.5 3.5h11l-4.2 5v4l-2.6 1.2V8.5z"/>',
    split: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M8 2.5v11"/>',
    splith: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 8h11"/>',
    join: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M5 8h6M9 6l2 2-2 2"/>',
    swap: '<path d="M3 5.5h10M10.5 3l2.5 2.5L10.5 8M13 10.5H3M5.5 8L3 10.5 5.5 13"/>',
    import: '<path d="M8 2.5v8M5 7.5l3 3 3-3M3 12.5h10"/>',
    export: '<path d="M8 10.5v-8M5 5.5l3-3 3 3M3 12.5h10"/>',
    dup: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.2"/><path d="M3 10.5V3.5a1 1 0 011-1h7"/>',
    blank: '<rect x="3" y="2.5" width="10" height="11" rx="1.2"/>',
    tmpl: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5v7"/>',
    trash: '<path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9"/>',
    save: '<path d="M3 3h8l2 2v8H3z"/><path d="M5.5 3v3h5V3M5 13V9.5h6V13"/>',
    open: '<path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/>',
    newf: '<path d="M4 2h5l3 3v9H4z"/><path d="M8 7.5v4M6 9.5h4"/>',
    quit: '<path d="M9.5 3H3.5v10h6M7 8h7M11.5 5.5L14 8l-2.5 2.5"/>',
    home: '<path d="M2.5 7.5L8 3l5.5 4.5M4 6.5V13h8V6.5"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>',
    globe: '<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c-2 2.5-2 8.5 0 11M8 2.5c2 2.5 2 8.5 0 11"/>',
    key: '<circle cx="5.5" cy="8" r="2.5"/><path d="M8 8h6M12 8v2M10 8v1.5"/>',
    palette: '<path d="M8 2.5a5.5 5.5 0 100 11c1 0 1.3-.8.8-1.6-.5-.9 0-1.9 1-1.9h1.2a2.5 2.5 0 002.5-2.5c0-2.8-2.5-5-5.5-5z"/><circle cx="5.5" cy="7" r=".8" fill="currentColor"/><circle cx="8" cy="5" r=".8" fill="currentColor"/><circle cx="10.5" cy="7" r=".8" fill="currentColor"/>',
    monitor: '<rect x="2" y="3" width="12" height="8" rx="1"/><path d="M6 13.5h4M8 11v2.5"/>',
    bug: '<rect x="5" y="5" width="6" height="8" rx="3"/><path d="M8 5V3M3 7h2M11 7h2M3 11h2M11 11h2M5.5 3.5L7 5M10.5 3.5L9 5"/>',
    resize: '<path d="M8 1.5v13M5.5 4L8 1.5 10.5 4M5.5 12L8 14.5 10.5 12"/>',
    dataviz: '<rect x="2" y="3" width="4" height="4" rx="1"/><rect x="10" y="3" width="4" height="4" rx="1"/><rect x="6" y="10" width="4" height="4" rx="1"/><path d="M6 5h4M4.5 7.5l2.5 2.5M11.5 7.5L9 10"/>',
  };
  const icon = (n, s = 14, extra = '') => `<svg class="ic ${extra}" viewBox="0 0 16 16" width="${s}" height="${s}">${P[n] || ''}</svg>`;
  window.mockIcon = icon; // lets page-level editor overrides use the same icons

  // ---------- Editor types ----------
  const NODES = [
    { id: 'src', x: 30, y: 46, w: 160, t: 'Image Source', c: '#e0a050', rows: [['File', 'photo.png'], ['Image', '', 'out']] },
    { id: 'lev', x: 250, y: 20, w: 150, t: 'Levels', c: '#5bc0be', rows: [['Image', '', 'in'], ['Gamma', '1.10'], ['Result', '', 'out']] },
    { id: 'blur', x: 250, y: 160, w: 150, t: 'Blur', c: '#6aa5ff', sel: true, rows: [['Image', '', 'in'], ['Radius', '8 px'], ['Result', '', 'out']] },
    { id: 'mix', x: 460, y: 80, w: 140, t: 'Mix', c: '#9b7bff', rows: [['A', '', 'in'], ['B', '', 'in'], ['Factor', '0.35'], ['Result', '', 'out']] },
    { id: 'out', x: 640, y: 250, w: 130, t: 'Output', c: '#5ccf8a', rows: [['Image', '', 'in'], ['Format', 'PNG']] },
  ];
  const WIRES = [['src', 1, 'lev', 0], ['src', 1, 'blur', 0], ['lev', 2, 'mix', 0], ['blur', 2, 'mix', 1], ['mix', 3, 'out', 0]];
  function canvasMain() {
    const byId = Object.fromEntries(NODES.map(n => [n.id, n]));
    const py = (n, r) => n.y + 24 + 22 * r + 11;
    const wires = WIRES.map(([a, ar, b, br]) => {
      const A = byId[a], B = byId[b];
      const x1 = A.x + A.w, y1 = py(A, ar), x2 = B.x, y2 = py(B, br);
      return `<path d="M${x1} ${y1} C${x1 + 60} ${y1} ${x2 - 60} ${y2} ${x2} ${y2}" stroke="#8d939d" stroke-width="2" fill="none"/>`;
    }).join('');
    const nodes = NODES.map(n => `<div class="node${n.sel ? ' sel' : ''}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;--c:${n.c}">
      <div class="nh">${n.t}</div>${n.rows.map(([l, v, p]) => `<div class="nr"><span>${l}</span><span class="nv">${v}</span>${p ? `<i class="port ${p}"></i>` : ''}</div>`).join('')}</div>`).join('');
    return `<div class="canvas-grid"></div><svg class="wires">${wires}</svg>${nodes}
      <div class="canvas-nav"><div>${icon('plus', 12)}</div><div>${icon('min', 12)}</div><div>${icon('max', 12)}</div></div>
      <div class="canvas-foot">100% · board.canvas · 5 nodes</div>`;
  }
  const canvasToolbar = () => ['select', 'move', 'sep', 'rect', 'pen', 'textT', 'sep', 'zoom']
    .map((t, i) => t === 'sep' ? '<div class="tool-sep"></div>' : `<div class="tool${i === 0 ? ' active' : ''}">${icon(t, 16)}</div>`).join('');
  const canvasSidebar = () => `<div class="sb-content">
      <div class="panel"><div class="panel-h">${icon('chev', 11)}Node</div>
        <div class="row"><label>Name</label><div class="field">Blur</div></div>
        <div class="row"><label>Type</label><div class="field">Filter › Blur</div></div></div>
      <div class="panel"><div class="panel-h">${icon('chev', 11)}Transform</div>
        <div class="row"><label>X</label><div class="field num">290 px</div></div>
        <div class="row"><label>Y</label><div class="field num">160 px</div></div>
        <div class="row"><label>Width</label><div class="field num">150 px</div></div></div>
      <div class="panel"><div class="panel-h">${icon('chev', 11)}Blur</div>
        <div class="row"><label>Radius</label><div class="field slider"><i style="width:32%"></i><span>8 px</span></div></div>
        <div class="row"><label>Quality</label><div class="field">High ${icon('chev', 10)}</div></div></div>
    </div><div class="sb-tabs"><div class="sbt active">Item</div><div class="sbt">Style</div><div class="sbt">View</div></div>`;

  const CODE = [
    '<span class="c">// plugins/canvas-demo/src/index.ts</span>',
    '<span class="k">import</span> { defineEditor } <span class="k">from</span> <span class="s">\'@app/plugin-api\'</span>;',
    '',
    '<span class="k">export default</span> <span class="f">defineEditor</span>({',
    '  id: <span class="s">\'canvas-demo\'</span>,',
    '  regions: [<span class="s">\'header\'</span>, <span class="s">\'toolbar\'</span>, <span class="s">\'sidebar\'</span>],',
    '  minSize: { w: <span class="n">240</span>, h: <span class="n">160</span> },',
    '  <span class="f">create</span>(ctx, state) {',
    '    <span class="k">return</span> {',
    '      <span class="f">mount</span>({ main }) { <span class="f">draw</span>(main, ctx.data); },',
    '      <span class="f">getState</span>: () => ({ zoom: <span class="n">1</span> }),',
    '      <span class="f">dispose</span>() {},',
    '    };',
    '  },',
    '});',
  ];
  const textMain = () => `<div class="code"><div class="gutter">${CODE.map((_, i) => i + 1).join('<br>')}</div>
    <div class="lines">${CODE.map((l, i) => `<div${i === 9 ? ' class="cur"' : ''}>${l || ' '}</div>`).join('')}</div></div>`;

  const TREE = [
    [0, 'chev', 'layers', 'Documents'],
    [1, 'chev', 'canvas', 'board.canvas'],
    [2, '', 'node', 'Image Source'],
    [2, '', 'node', 'Levels'],
    [2, '', 'node', 'Blur', true],
    [2, '', 'node', 'Mix'],
    [2, '', 'node', 'Output'],
    [1, 'chevr', 'file', 'notes.md'],
    [1, 'chevr', 'file', 'plugin.json'],
    [0, 'chevr', 'folder', 'Assets'],
  ];
  const outlinerMain = () => `<div class="tree-filter">${icon('search', 12)}Filter…</div><div class="tree">${TREE.map(([d, tw, ic, name, sel]) =>
    `<div class="trow${sel ? ' sel' : ''}" style="padding-left:${6 + d * 14}px"><span class="tw">${tw ? icon(tw, 10) : ''}</span><span class="ti">${icon(ic, 13)}</span>${name}<span class="eye">${icon('eye', 13)}</span></div>`).join('')}</div>`;

  const propsMain = () => `
    <div class="panel"><div class="panel-h">${icon('chev', 11)}Document</div>
      <div class="row"><label>Name</label><div class="field">board.canvas</div></div>
      <div class="row"><label>Size</label><div class="field">1920 × 1080</div></div></div>
    <div class="panel"><div class="panel-h">${icon('chev', 11)}Selection</div>
      <div class="row"><label>Node</label><div class="field">Blur</div></div>
      <div class="row"><label>Inputs</label><div class="field">1 connected</div></div></div>
    <div class="panel"><div class="panel-h">${icon('chev', 11)}Appearance</div>
      <div class="row"><label>Fill</label><div class="field"><span class="swatch" style="background:#6aa5ff"></span>#6AA5FF</div></div>
      <div class="row"><label>Opacity</label><div class="field slider"><i style="width:100%;border-radius:3px"></i><span>100%</span></div></div></div>`;

  const consoleMain = () => `<div class="console"><span class="t">12:04:01</span> host      ready in 412 ms
<span class="t">12:04:01</span> plugins   5 found, <span class="g">5 valid</span>
<span class="t">12:04:02</span> activate  core.canvas-demo
<span class="t">12:04:02</span> activate  core.text-editor
<span class="t">12:04:05</span> layout    split a3 → a3, a6 (0.50)
<span class="p">›</span> workspaces.list()
  ['Layout', 'Editing', 'Debug']
<span class="p">›</span> <span style="background:#d5d8de">&nbsp;</span></div>`;

  const EDITORS = {
    canvas: { title: 'Canvas', icon: 'canvas', menus: ['View', 'Select', 'Add', 'Node'], toolbar: canvasToolbar, sidebar: canvasSidebar, main: canvasMain },
    text: { title: 'Text Editor', icon: 'text', menus: ['View', 'Text', 'Edit', 'Format'], right: '<span class="hchip">index.ts</span>', main: textMain },
    outliner: { title: 'Outliner', icon: 'outliner', menus: ['View'], main: outlinerMain },
    properties: { title: 'Properties', icon: 'props', menus: [], main: propsMain },
    console: { title: 'Console', icon: 'console', menus: ['View', 'Console'], main: consoleMain },
    // Regions are filled at runtime by prototypes/data-visualizer/dataviz.js
    dataviz: { title: 'Data Visualizer', icon: 'dataviz', menus: ['View', 'Data', 'Operation'], toolbar: () => '', sidebar: () => '', footer: () => '', main: () => '' },
  };

  const BASE = [
    { id: 'outliner', editor: 'outliner', rect: [0, 0, .18, .45] },
    { id: 'props', editor: 'properties', rect: [0, .45, .18, .55] },
    { id: 'canvas', editor: 'canvas', rect: [.18, 0, .82, .66] },
    { id: 'text', editor: 'text', rect: [.18, .66, .5, .34] },
    { id: 'console', editor: 'console', rect: [.68, .66, .32, .34] },
  ];

  function pxRect([x, y, w, h]) {
    const L = Math.round(x * LW), T = Math.round(y * LH), R = Math.round((x + w) * LW), B = Math.round((y + h) * LH);
    return { left: L + G, top: T + G, width: R - L - 2 * G, height: B - T - 2 * G };
  }

  function areaHTML(a) {
    const E = Object.assign({}, EDITORS[a.editor] || {}, a.override || {});
    const r = pxRect(a.rect);
    const btn = `<div class="editor-type-btn ${a.btnClass || ''}">${icon(E.icon, 14)}${E.title}${icon('chev', 10, 'chev')}</div>`;
    const menus = (E.menus || []).map(m => `<span class="hmenu">${m}</span>`).join('');
    const right = (E.right || '') + (a.headerRight !== undefined ? a.headerRight : `<span class="hbtn max">${icon('max', 13)}</span>`);
    const body = `${E.toolbar && a.toolbar !== false ? `<div class="region-toolbar">${E.toolbar()}</div>` : ''}
      <div class="region-main">${E.main ? E.main() : ''}</div>
      ${E.sidebar && a.sidebar !== false ? `<div class="region-sidebar">${E.sidebar()}</div>` : ''}`;
    const hot = a.hotCorner || '';
    const corners = ['tl', 'tr', 'bl', 'br'].map(c => `<i class="corner ${c}${hot === c ? ' hot' : ''}"></i>`).join('');
    return `<div class="area" id="area-${a.id}" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px">
      <div class="area-header">${btn}${menus}<span class="hspacer"></span>${right}</div>
      <div class="area-body">${body}</div>${E.footer ? `<div class="region-footer">${E.footer()}</div>` : ''}${corners}</div>`;
  }

  const M = window.MOCK || {};
  const WS = M.workspaces || [{ name: 'Layout', active: true }, { name: 'Editing' }, { name: 'Debug' }];
  const topbar = `<div class="topbar">
      <div class="logo">${icon('grid', 16)}</div>
      <div class="menus">${['File', 'Edit', 'View', 'Window', 'Help'].map(m => `<span class="menu-item${M.topMenuOpen === m ? ' open' : ''}" data-menu="${m}">${m}</span>`).join('')}</div>
      <div class="tabs">${WS.map(w => `<span class="tab${w.active ? ' active' : ''}${w.dragging ? ' dragging' : ''}">${w.name}</span>`).join('')}
        <span class="tab-add${M.addOpen ? ' open' : ''}">${icon('plus', 13)}</span></div>
      <div class="search">${icon('search', 12)}Search commands…<span class="kbd">F3</span></div>
      <div class="winctl"><div>${icon('min', 12)}</div><div>${icon('square', 11)}</div><div>${icon('close', 12)}</div></div>
    </div>`;
  const status = M.status || `<span class="hk"><span class="kbd">LMB</span>Select</span><span class="hk"><span class="kbd">MMB</span>Pan</span>
      <span class="hk"><span class="kbd">Ctrl Space</span>Maximize area</span><span class="hk"><span class="kbd">F3</span>Search commands</span>
      <span class="status-right"><span>board.canvas — saved</span><span>5 plugins</span><span>v0.1.0</span></span>`;

  const areas = M.areas || BASE;
  const page = document.createElement('div');
  page.className = 'page';
  page.innerHTML = `<div class="frame" id="frame">${topbar}<div class="layout" id="layout">${areas.map(areaHTML).join('')}</div>
      <div class="statusbar${M.statusOp ? ' op' : ''}">${status}</div></div>
    <aside class="legend"><div class="eyebrow">${M.eyebrow || ''}</div><h1>${M.title || ''}</h1><p class="sub">${M.sub || ''}</p>
      <ol>${(M.callouts || []).map((c, i) => `<li><span class="n">${i + 1}</span><div><b>${c.label}</b><span class="d">${c.desc}</span></div></li>`).join('')}</ol>
      <div class="foot">Bold terms: see GLOSSARY.md · Not the final visual design</div></aside>`;
  document.body.appendChild(page);

  const layout = document.getElementById('layout');
  const rel = (el, base) => { const a = el.getBoundingClientRect(), b = base.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height }; };
  const api = {
    icon, layout, LW, LH,
    area: id => document.getElementById('area-' + id),
    rect: id => rel(document.getElementById('area-' + id), layout),        // area rect in layout coords
    lx: f => f * LW, ly: f => f * LH,                                         // layout fraction → px
    add(html, parent = layout) { const t = document.createElement('div'); t.innerHTML = html.trim(); const el = t.firstElementChild; parent.appendChild(el); return el; },
    cursor(x, y, kind = 'arrow', parent = layout) {
      const shapes = {
        arrow: '<path d="M3 2l13 7.5-5.6 1.3 3.2 5.8-2.4 1.3-3.2-5.8L3 16z" fill="#fff" stroke="#000" stroke-width="1.2"/>',
        cross: '<path d="M10 1v18M1 10h18" stroke="#000" stroke-width="4"/><path d="M10 1v18M1 10h18" stroke="#fff" stroke-width="2"/>',
        ns: '<path d="M10 1l4 5h-3v8h3l-4 5-4-5h3V6H6z" fill="#fff" stroke="#000" stroke-width="1.2"/>',
      };
      return api.add(`<svg class="cursor" viewBox="0 0 20 20" style="left:${x}px;top:${y}px">${shapes[kind]}</svg>`, parent);
    },
  };
  if (M.after) M.after(api);

  // ---------- Callouts ----------
  const AT = { tl: [0, 0], t: [.5, 0], tr: [1, 0], l: [0, .5], c: [.5, .5], r: [1, .5], bl: [0, 1], b: [.5, 1], br: [1, 1] };
  (M.callouts || []).forEach((c, i) => {
    let x, y;
    if (c.lx !== undefined) { const L = rel(layout, page); x = L.x + c.lx * LW; y = L.y + c.ly * LH; }
    else {
      const el = document.querySelector(c.sel);
      if (!el) { console.warn('callout target missing', c.sel); return; }
      const r = rel(el, page), [fx, fy] = AT[c.at || 'c'];
      x = r.x + r.w * fx; y = r.y + r.h * fy;
      if (c.box) {
        const b = document.createElement('div'); b.className = 'callout-box';
        const pad = c.boxPad ?? 3;
        Object.assign(b.style, { left: r.x - pad + 'px', top: r.y - pad + 'px', width: r.w + 2 * pad + 'px', height: r.h + 2 * pad + 'px' });
        page.appendChild(b);
      }
    }
    const d = document.createElement('div'); d.className = 'callout'; d.textContent = i + 1;
    d.style.left = x + (c.dx || 0) + 'px'; d.style.top = y + (c.dy || 0) + 'px';
    page.appendChild(d);
  });
})();
