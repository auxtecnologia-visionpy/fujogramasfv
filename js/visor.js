'use strict';
/* =====================================================================
   Visor de flujogramas: dibujo SVG, cámara, modos y panel lateral.
   Depende de bpm.js. La aplicación (app.js) lo usa a través de Visor.
   ===================================================================== */
const SVGNS = 'http://www.w3.org/2000/svg';
const FONT = "'Atkinson Hyperlegible','Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif";
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

function S(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

/* ------------------------------ texto en SVG ------------------------------ */
const mctx = document.createElement('canvas').getContext('2d');
function tw(t, size, bold) { mctx.font = `${bold ? '700 ' : ''}${size}px ${FONT}`; return mctx.measureText(t).width; }
function wrap(text, maxW, size, bold) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const test = line ? line + ' ' + w : w;
      if (!line || tw(test, size, bold) <= maxW) line = test;
      else { out.push(line); line = w; }
    }
    if (line) out.push(line);
  }
  return out;
}
/* Busca el mayor tamaño de letra que entra en la caja; si no entra, recorta con "…". */
function fit(text, w, h, {max = 16, min = 10, lh = 1.22, bold = false} = {}) {
  for (let s = max; s >= min; s -= 0.5) {
    const lines = wrap(text, w, s, bold);
    if (lines.length * s * lh <= h && lines.every(l => tw(l, s, bold) <= w + 1)) return {lines, size: s, lh, bold};
  }
  let lines = wrap(text, w, min, bold);
  const maxL = Math.max(1, Math.floor(h / (min * lh)));
  if (lines.length > maxL) { lines = lines.slice(0, maxL); lines[maxL - 1] = lines[maxL - 1].replace(/\s*\S*$/, '') + '…'; }
  return {lines, size: min, lh, bold, cut: true};
}
function textBlock(parent, f, x, cy, {anchor = 'middle', cls = ''} = {}) {
  const t = S('text', {'text-anchor': anchor, 'font-size': f.size, class: cls}, parent);
  const step = f.size * f.lh, y0 = cy - (f.lines.length * step) / 2 + step / 2;
  f.lines.forEach((ln, i) => { const s = S('tspan', {x, y: (y0 + i * step).toFixed(1), 'dominant-baseline': 'central'}, t); s.textContent = ln; });
  return t;
}

function kindName(n) {
  if (n.kind === 'task') return 'Tarea';
  if (n.kind === 'subprocess') return 'Subproceso';
  if (n.kind === 'start') return 'Inicio';
  if (n.kind === 'end') return 'Fin';
  if (n.kind === 'inter') return state.cur && state.cur.A.linkRole.has(n.id) ? 'Conector' : 'Evento intermedio';
  return {parallel: 'División en paralelo', inclusive: 'Decisión múltiple', complex: 'Decisión compleja', event: 'Decisión por evento'}[n.gtype] || 'Decisión';
}

/* ------------------------------ dibujo SVG ------------------------------ */
function render(m) {
  const svg = $('#dg');
  const old = $('#dg-root'); if (old) old.remove();
  const root = S('g', {id: 'dg-root'}, svg);
  const L = {};
  for (const k of ['pools', 'groups', 'assocs', 'flows', 'notes', 'data', 'nodes', 'labels', 'badges']) L[k] = S('g', {class: 'L-' + k}, root);
  const V = m.V = {node: new Map(), flow: new Map(), note: new Map(), data: new Map(), assoc: new Map(), flowLbl: new Map()};
  const A = m.A;

  A.pools.forEach((p, i) => {
    const g = S('g', {class: 'pool'}, L.pools);
    S('rect', {x: p.x, y: p.y, width: p.w, height: p.h, rx: 6, class: 'pool-bg' + (i % 2 ? ' alt' : '')}, g);
    /* Banda del rol: tan ancha como permita el espacio libre antes del primer elemento del carril. */
    const firstX = Math.min(...[...m.nodes.values()].filter(n => n.pool === p.id).map(n => n.x), p.x + 200);
    const HB = Math.max(40, Math.min(62, firstX - p.x - 14));
    S('rect', {x: p.x, y: p.y, width: HB, height: p.h, rx: 6, class: 'pool-head'}, g);
    S('rect', {x: p.x + HB - 8, y: p.y, width: 8, height: p.h, class: 'pool-head'}, g);
    const cx = p.x + HB / 2, cy = p.y + p.h / 2;
    const tg = S('g', {transform: `rotate(-90 ${cx} ${cy})`}, g);
    textBlock(tg, fit(p.name, Math.max(60, p.h - 28), HB - 10, {max: 24, min: 11, bold: true, lh: 1.1}), cx, cy, {cls: 'pool-title'});
    p.lanes.forEach((l, j) => {
      if (j) S('line', {x1: p.x + HB, x2: p.x + p.w, y1: l.y, y2: l.y, class: 'lane-line'}, g);
      S('rect', {x: p.x + HB, y: l.y, width: 32, height: l.h, class: 'lane-head'}, g);
      const lx = p.x + HB + 16, ly = l.y + l.h / 2;
      const lg = S('g', {transform: `rotate(-90 ${lx} ${ly})`}, g);
      textBlock(lg, fit(l.name, Math.max(40, l.h - 20), 28, {max: 14, min: 10, bold: true, lh: 1.05}), lx, ly, {cls: 'lane-title'});
    });
  });
  for (const gr of m.groups) S('rect', {x: gr.x, y: gr.y, width: gr.w, height: gr.h, rx: 12, class: 'group-r'}, L.groups);

  for (const a of m.assocs) {
    if (a.pts.length < 2) continue;
    V.assoc.set(a.id, S('path', {d: 'M' + a.pts.map(p => p.x + ' ' + p.y).join(' L'), class: 'assoc'}, L.assocs));
  }

  for (const f of m.flows) {
    if (f.pts.length < 2) continue;
    const handoff = f.from && f.to && A.roleOf(f.from) !== A.roleOf(f.to);
    const d = 'M' + f.pts.map(p => p.x + ' ' + p.y).join(' L');
    const cls = 'flow' + (!f.from || !f.to ? ' loose' : handoff ? ' handoff' : '') + (f.type === 'msg' ? ' msg' : '');
    const p = S('path', {d, class: cls, 'data-flow': f.id}, L.flows);
    V.flow.set(f.id, p);
    if (f.name) {
      const pt = pointAt(f.pts, 34);
      const g = S('g', {class: 'flow-lbl-g'}, L.labels);
      const fs = 15, w = tw(f.name, fs, true) + 16;
      S('rect', {x: pt.x - w / 2, y: pt.y - 13, width: w, height: 26, rx: 13, class: 'flow-lbl-bg'}, g);
      const t = S('text', {x: pt.x, y: pt.y, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': fs, class: 'flow-lbl'}, g);
      t.textContent = f.name;
      V.flowLbl.set(f.id, g);
    }
  }

  for (const n of m.notes) {
    const g = S('g', {class: 'note'}, L.notes);
    S('rect', {x: n.x, y: n.y, width: n.w, height: n.h, class: 'note-bg'}, g);
    S('path', {d: `M${n.x + 14} ${n.y} H${n.x} V${n.y + n.h} H${n.x + 14}`, class: 'note-br'}, g);
    const f = fit(n.text, n.w - 16, n.h - 8, {max: 14, min: 10});
    textBlock(g, f, n.x + 10, n.y + n.h / 2, {anchor: 'start', cls: 'note-t'});
    S('title', {}, g).textContent = n.text;
    V.note.set(n.id, g);
  }

  for (const d of m.data) {
    const g = S('g', {class: 'data'}, L.data);
    const {x, y, w, h} = d, fold = Math.min(12, w / 3);
    if (d.store) {
      S('path', {d: `M${x} ${y + 8} a${w / 2} 8 0 0 1 ${w} 0 V${y + h - 8} a${w / 2} 8 0 0 1 ${-w} 0 Z M${x} ${y + 8} a${w / 2} 8 0 0 0 ${w} 0`, class: 'data-shape'}, g);
    } else {
      S('path', {d: `M${x} ${y} H${x + w - fold} L${x + w} ${y + fold} V${y + h} H${x} Z`, class: 'data-shape'}, g);
      S('path', {d: `M${x + w - fold} ${y} V${y + fold} H${x + w}`, class: 'data-shape'}, g);
    }
    if (d.name) {
      let box = d.tw ? {x: d.tx, y: d.ty, w: d.tw, h: d.th} : null;
      if (!box || (box.w <= w + 2 && Math.abs(box.x - x) < 4)) box = {x: x + w / 2 - 75, y: y + h + 2, w: 150, h: 60};
      textBlock(g, fit(d.name, box.w, box.h, {max: 13, min: 10}), box.x + box.w / 2, box.y + box.h / 2, {cls: 'data-t'});
    }
    S('title', {}, g).textContent = d.name || 'Documento';
    V.data.set(d.id, g);
  }

  for (const n of m.nodes.values()) drawNode(m, n, L);
  for (const [id, lvl] of A.nodeIssue) {
    const n = m.nodes.get(id), g = S('g', {class: 'badge ' + lvl}, L.badges);
    const bx = n.x + n.w - 2, by = n.y + 2;
    S('circle', {cx: bx, cy: by, r: 12}, g);
    const t = S('text', {x: bx, y: by + 1, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 16}, g); t.textContent = '!';
    S('title', {}, g).textContent = lvl === 'error' ? 'Observación: el modelo tiene un problema en este paso' : 'Observación sobre este paso';
  }
  m.bounds = union([...A.pools, ...m.nodes.values(), ...m.notes, ...m.data, ...m.flows.flatMap(f => f.pts.map(p => ({x: p.x, y: p.y, w: 0, h: 0})))]) || {x: 0, y: 0, w: 1000, h: 600};
  applyClasses();
}
function pointAt(pts, dist) {
  let total = 0; const segs = [];
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); segs.push(l); total += l; }
  let d = Math.min(dist, total / 2);
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i] || i === segs.length - 1) { const k = segs[i] ? Math.min(1, d / segs[i]) : 0; return {x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k}; }
    d -= segs[i];
  }
  return pts[0];
}
function drawNode(m, n, L) {
  const A = m.A;
  const g = S('g', {class: `n n-${n.kind}`, 'data-id': n.id, tabindex: 0, role: 'button', 'aria-label': `${kindName(n)}: ${one(n.label) || 'sin nombre'}. ${A.roleOf(n.id)}`}, L.nodes);
  m.V.node.set(n.id, g);
  S('title', {}, g).textContent = `${kindName(n)} · ${A.roleOf(n.id)}\n${n.label}`;
  const {x, y, w, h} = n, c = ctr(n);
  if (n.kind === 'task' || n.kind === 'subprocess') {
    S('rect', {x: x - 7, y: y - 7, width: w + 14, height: h + 14, rx: 18, class: 'halo'}, g);
    S('rect', {x, y, width: w, height: h, rx: 14, class: 'shape'}, g);
    const pad = n.kind === 'subprocess' ? 22 : 12;
    textBlock(g, fit(n.label, w - 22, h - 10 - (pad - 12), {max: 17, min: 10}), c.x, c.y - (pad - 12) / 2, {cls: 'n-text'});
    if (n.kind === 'subprocess') {
      S('rect', {x: c.x - 9, y: y + h - 22, width: 18, height: 18, rx: 3, class: 'sub-mark'}, g);
      S('path', {d: `M${c.x - 5} ${y + h - 13} H${c.x + 5} M${c.x} ${y + h - 18} V${y + h - 8}`, class: 'gw-mark', style: 'stroke-width:2'}, g);
    }
    return;
  }
  const r = Math.min(w, h) / 2;
  if (n.kind === 'gateway') {
    S('path', {d: `M${c.x} ${c.y - r - 9} L${c.x + r + 9} ${c.y} L${c.x} ${c.y + r + 9} L${c.x - r - 9} ${c.y} Z`, class: 'halo'}, g);
    S('path', {d: `M${c.x} ${c.y - r} L${c.x + r} ${c.y} L${c.x} ${c.y + r} L${c.x - r} ${c.y} Z`, class: 'shape'}, g);
    const k = r * 0.36;
    if (n.gtype === 'parallel') S('path', {d: `M${c.x - k * 1.2} ${c.y} H${c.x + k * 1.2} M${c.x} ${c.y - k * 1.2} V${c.y + k * 1.2}`, class: 'gw-mark'}, g);
    else if (n.gtype === 'inclusive') S('circle', {cx: c.x, cy: c.y, r: k * 1.1, class: 'gw-mark'}, g);
    else if (n.gtype === 'event') { S('circle', {cx: c.x, cy: c.y, r: k * 1.25, class: 'gw-mark', style: 'stroke-width:2'}, g); S('circle', {cx: c.x, cy: c.y, r: k, class: 'gw-mark', style: 'stroke-width:2'}, g); }
    else if (n.gtype === 'complex') S('path', {d: `M${c.x - k} ${c.y - k} L${c.x + k} ${c.y + k} M${c.x + k} ${c.y - k} L${c.x - k} ${c.y + k} M${c.x - k * 1.3} ${c.y} H${c.x + k * 1.3} M${c.x} ${c.y - k * 1.3} V${c.y + k * 1.3}`, class: 'gw-mark'}, g);
    else S('path', {d: `M${c.x - k} ${c.y - k} L${c.x + k} ${c.y + k} M${c.x + k} ${c.y - k} L${c.x - k} ${c.y + k}`, class: 'gw-mark'}, g);
  } else {
    S('circle', {cx: c.x, cy: c.y, r: r + 8, class: 'halo'}, g);
    S('circle', {cx: c.x, cy: c.y, r, class: 'shape'}, g);
    if (n.kind === 'inter') S('circle', {cx: c.x, cy: c.y, r: r - 4, class: 'ring'}, g);
    if (n.kind === 'inter' && n.label && n.label.length <= 3) {
      const t = S('text', {x: c.x, y: c.y + 1, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': Math.max(12, r * 0.9), class: 'n-conn'}, g);
      t.textContent = n.label;
      return;
    }
  }
  if (!n.label) return;
  let box = n.tw ? {x: n.tx, y: n.ty, w: n.tw, h: n.th} : null;
  if (!box || box.w < 30) box = n.kind === 'gateway' ? {x: c.x - 100, y: n.y - 82, w: 200, h: 76} : {x: c.x - 70, y: n.y + n.h + 4, w: 140, h: 40};
  textBlock(g, fit(n.label, box.w, box.h, {max: 15, min: 10}), box.x + box.w / 2, box.y + box.h / 2, {cls: 'n-label'});
}


/* ------------------------------ estado y vistas ------------------------------ */
const state = {cur: null, view: 'resumen', cam: null, sel: null, step: null, lens: {on: true, mag: 3.5, size: 280}, follow: true, issues: false, admin: false, find: {q: '', hits: [], i: -1}};
const svg = () => $('#dg');
const stage = () => $('#stage');
const VISTAS = ['resumen', 'completo', 'lupa', 'pasos'];

function setCam(c) {
  state.cam = c;
  svg().setAttribute('viewBox', `${c.x.toFixed(1)} ${c.y.toFixed(1)} ${c.w.toFixed(1)} ${c.h.toFixed(1)}`);
  updateMini();
}
let animId = 0;
function animCam(to, ms = 480) {
  cancelAnimationFrame(animId);
  if (REDUCED || !state.cam) return setCam(to);
  const from = {...state.cam}, t0 = performance.now();
  const tick = now => {
    let k = Math.min(1, (now - t0) / ms); k = 1 - Math.pow(1 - k, 3);
    setCam({x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, w: from.w + (to.w - from.w) * k, h: from.h + (to.h - from.h) * k});
    if (k < 1) animId = requestAnimationFrame(tick);
  };
  animId = requestAnimationFrame(tick);
}
function stageAR() { const r = stage().getBoundingClientRect(); return r.width && r.height ? r.width / r.height : 1.6; }
function fitBox(b, pad = 40, minW = 0) {
  const ar = stageAR();
  let w = Math.max(b.w + 2 * pad, minW), h = b.h + 2 * pad;
  if (w / h > ar) h = w / ar; else w = h * ar;
  return {x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h};
}
const fitAll = () => fitBox(state.cur.bounds, 30);
function toDiag(cx, cy) { const p = svg().createSVGPoint(); p.x = cx; p.y = cy; return p.matrixTransform(svg().getScreenCTM().inverse()); }
function scalePx() { const m = svg().getScreenCTM(); return m ? m.a : 1; }
function clampW(w) { const b = state.cur.bounds; return Math.max(240, Math.min(w, Math.max(b.w, b.h * stageAR()) * 2.2)); }
function zoomAt(cx, cy, f) {
  const p = toDiag(cx, cy), c = state.cam, nw = clampW(c.w / f), k = nw / c.w;
  setCam({x: p.x - (p.x - c.x) * k, y: p.y - (p.y - c.y) * k, w: nw, h: c.h * k});
}
function zoomCenter(f) { const r = stage().getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); }
function panBy(dxPx, dyPx) { const s = scalePx(), c = state.cam; setCam({...c, x: c.x - dxPx / s, y: c.y - dyPx / s}); }
const pannable = () => state.view !== 'resumen';

function setView(v, opts = {}) {
  if (!VISTAS.includes(v)) v = 'resumen';
  const prev = state.view;
  state.view = v;
  document.body.dataset.vista = v;
  document.querySelectorAll('#vTabs .tab').forEach(t => { const on = t.dataset.view === v; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
  const has = !!state.cur;
  $('#summary').hidden = !has || v !== 'resumen';
  $('#workspace').hidden = !has || v === 'resumen';
  $('#workspace').setAttribute('aria-labelledby', 'tab-' + v);
  if (!has) return;
  if (Visor.onVista) Visor.onVista(v);
  if (v === 'resumen') { $('#summary').scrollTop = 0; return; }
  stage().classList.add('pannable');
  $('#lens').hidden = true;
  if (v !== 'pasos') state.step = null;
  if (v === 'pasos') clearFind();
  /* Primero la cámara general; en paso a paso, después se anima hacia el paso actual. */
  if (v === 'completo' || !state.cam || (v === 'lupa' && (prev === 'resumen' || prev === 'pasos') && !opts.keepCam)) setCam(fitAll());
  buildToolbar();
  if (v === 'pasos' && !state.step) stepStart(opts.from);
  else if (v === 'pasos') stepRender();
  else { applyClasses(); buildAside(); }
  sizeMini();
}

function applyClasses() {
  const m = state.cur; if (!m || !m.V) return;
  const root = $('#dg-root');
  root.classList.toggle('stepping', state.view === 'pasos' && !!state.step);
  root.classList.toggle('finding', state.view !== 'pasos' && state.find.hits.length > 0);
  $('#dg').classList.toggle('hide-issues', !(state.admin && state.issues));
  root.querySelectorAll('.is-sel,.is-current,.is-visited,.is-next,.is-taken,.is-option,.is-rel,.is-hit').forEach(e => e.classList.remove('is-sel', 'is-current', 'is-visited', 'is-next', 'is-taken', 'is-option', 'is-rel', 'is-hit'));
  if (state.view !== 'pasos') state.find.hits.forEach(id => m.V.node.get(id) && m.V.node.get(id).classList.add('is-hit'));
  if (state.sel && m.V.node.has(state.sel) && state.view !== 'pasos') m.V.node.get(state.sel).classList.add('is-sel');
  const st = state.step;
  if (state.view === 'pasos' && st) {
    const cur = st.hist[st.hist.length - 1];
    st.hist.forEach(id => m.V.node.get(id) && m.V.node.get(id).classList.add('is-visited'));
    st.via.forEach(fid => { if (fid && m.V.flow.has(fid)) { m.V.flow.get(fid).classList.add('is-taken'); if (m.V.flowLbl.has(fid)) m.V.flowLbl.get(fid).classList.add('is-taken'); } });
    const cn = m.V.node.get(cur); if (cn) cn.classList.add('is-current');
    for (const o of m.A.next(cur)) {
      if (m.V.node.has(o.to)) m.V.node.get(o.to).classList.add('is-next');
      if (o.flow && m.V.flow.has(o.flow.id)) { m.V.flow.get(o.flow.id).classList.add('is-option'); if (m.V.flowLbl.has(o.flow.id)) m.V.flowLbl.get(o.flow.id).classList.add('is-option'); }
    }
    const r = m.A.rel(cur);
    r.notes.forEach(n => m.V.note.get(n.id) && m.V.note.get(n.id).classList.add('is-rel'));
    r.data.forEach(d => m.V.data.get(d.id) && m.V.data.get(d.id).classList.add('is-rel'));
    r.assocs.forEach(a => m.V.assoc.get(a) && m.V.assoc.get(a).classList.add('is-rel'));
  }
}

/* ------------------------------ búsqueda dentro del diagrama ------------------------------ */
const normTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function runFind(q) {
  const m = state.cur, f = state.find;
  f.q = q; f.i = -1;
  const t = normTxt(q).trim();
  f.hits = !t ? [] : [...m.nodes.values()].filter(n => normTxt(n.label + ' ' + n.doc + ' ' + m.A.roleOf(n.id)).includes(t))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x)).map(n => n.id);
  applyClasses(); findCount();
}
function findStep(d) {
  const f = state.find; if (!f.hits.length) return;
  f.i = (f.i + d + f.hits.length) % f.hits.length;
  const id = f.hits[f.i];
  select(id);
  animCam(fitBox(state.cur.nodes.get(id), 240, 1100));
  findCount();
}
function findCount() {
  const o = $('#findOut'); if (!o) return;
  const f = state.find;
  o.textContent = !f.q.trim() ? '' : f.hits.length ? `${f.i >= 0 ? f.i + 1 : '–'} de ${f.hits.length}` : 'Sin resultados';
  o.classList.toggle('none', !!f.q.trim() && !f.hits.length);
  document.querySelectorAll('[data-act="find-prev"],[data-act="find-next"]').forEach(b => b.disabled = !f.hits.length);
}
function clearFind() { state.find = {q: '', hits: [], i: -1}; const i = $('#findIn'); if (i) i.value = ''; findCount(); applyClasses(); }

/* ------------------------------ barra de herramientas ------------------------------ */
const ICO = {
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  full: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  lens: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  warn: '<path d="M12 3l10 18H2zM12 10v5M12 18v.5"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  follow: '<path d="M4 12h3M17 12h3M12 4v3M12 17v3"/><circle cx="12" cy="12" r="5"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>', arrowL: '<path d="M19 12H5M11 6l-6 6 6 6"/>', restart: '<path d="M4 4v6h6M4.5 15a8 8 0 1 0 1.9-8.3L4 10"/>',
  up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>', swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>', check: '<path d="M5 12l5 5 9-10"/>',
  play: '<path d="M7 4l12 8-12 8z"/>', doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  split: '<path d="M12 3l9 9-9 9-9-9z"/>', tools: '<path d="M14.5 6.5l3-3 3 3-3 3M4 20l9.5-9.5M3 7l4-4 4 4-4 4z"/>',
};
const ico = (k, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;
function buildToolbar() {
  const tb = $('#toolbar'), v = state.view;
  const zoom = `<div class="tgroup">
      <button class="tbtn" data-act="zoomout" aria-label="Alejar" title="Alejar (−)">${ico('minus')}</button>
      <button class="tbtn" data-act="zoomin" aria-label="Acercar" title="Acercar (+)">${ico('plus')}</button>
      <button class="tbtn" data-act="fit" title="Ver todo el diagrama (0)">${ico('fit')}<span class="lbl">Ver todo</span></button></div>`;
  const find = `<div class="tgroup tfind" role="search">
      ${ico('search', 'ico muted-ico')}<label for="findIn" class="sr-only">Buscar un paso en el diagrama</label>
      <input id="findIn" type="search" placeholder="Buscar un paso…" autocomplete="off" value="${esc(state.find.q)}">
      <output id="findOut" aria-live="polite"></output>
      <button class="tbtn" data-act="find-prev" aria-label="Resultado anterior" disabled>${ico('up')}</button>
      <button class="tbtn" data-act="find-next" aria-label="Resultado siguiente" disabled>${ico('down')}</button></div>`;
  const issuesBtn = state.admin ? `<button class="tbtn" data-act="issues" aria-pressed="${state.issues}" title="Mostrar u ocultar las marcas de observación (solo administradores)">${ico('warn')}<span class="lbl">Observaciones</span></button>` : '';
  if (v === 'completo') {
    tb.innerHTML = `${find}${zoom}<div class="tgroup">
      <button class="tbtn" data-act="fullscreen" title="Pantalla completa">${ico('full')}<span class="lbl">Pantalla completa</span></button>
      <button class="tbtn" data-act="print" title="Imprimir o guardar como PDF">${ico('print')}<span class="lbl">Imprimir</span></button>
      ${issuesBtn}</div>`;
    setHint(matchMedia('(hover: hover)').matches
      ? 'Hacé clic en un paso para ver su detalle · <kbd>Rueda</kbd> acercar · <kbd>Arrastrar</kbd> mover'
      : 'Tocá un paso para ver su detalle · pellizcá para acercar');
  } else if (v === 'lupa') {
    tb.innerHTML = `${find}<div class="tgroup">
      <button class="tbtn" data-act="lens" aria-pressed="${state.lens.on}" title="Activar o desactivar la lente">${ico('lens')}<span class="lbl">Lente</span></button>
      <label class="trange">Aumento <input type="range" id="rMag" min="1.5" max="6" step="0.5" value="${state.lens.mag}"><output id="oMag">×${state.lens.mag}</output></label>
      <label class="trange">Tamaño <input type="range" id="rSize" min="160" max="420" step="20" value="${state.lens.size}"></label>
    </div>${zoom}${issuesBtn ? `<div class="tgroup">${issuesBtn}</div>` : ''}`;
    setHint(matchMedia('(hover: hover)').matches
      ? 'Pasá el cursor para usar la lente · <kbd>Rueda</kbd> acercar · <kbd>Arrastrar</kbd> mover'
      : 'Deslizá un dedo para usar la lente · pellizcá para acercar · desactivá la lente para mover');
    $('#rMag').oninput = e => { state.lens.mag = +e.target.value; $('#oMag').textContent = '×' + state.lens.mag; };
    $('#rSize').oninput = e => { state.lens.size = +e.target.value; };
  } else if (v === 'pasos') {
    tb.innerHTML = `<div class="tgroup">
      <button class="tbtn" data-act="follow" aria-pressed="${state.follow}" title="La vista sigue automáticamente al paso actual">${ico('follow')}<span class="lbl">Seguir el paso</span></button>
      <button class="tbtn" data-act="center" title="Centrar en el paso actual">${ico('target')}<span class="lbl">Centrar</span></button>
    </div>${zoom}`;
    setHint('<kbd>→</kbd> siguiente · <kbd>←</kbd> anterior · <kbd>1</kbd>–<kbd>9</kbd> elegir opción');
  }
  const fi = $('#findIn');
  if (fi) {
    let t;
    fi.oninput = () => { clearTimeout(t); t = setTimeout(() => runFind(fi.value), 120); };
    fi.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); if (state.find.q !== fi.value) runFind(fi.value); findStep(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape' && fi.value) { e.preventDefault(); e.stopPropagation(); clearFind(); }
    };
    findCount();
  }
}
function setHint(html) { const h = $('#hint'); h.innerHTML = html; h.hidden = !html; }

/* ------------------------------ minimapa ------------------------------ */
function sizeMini() {
  if (!state.cur) return;
  const b = state.cur.bounds, W = 220, H = Math.max(60, Math.min(150, W * b.h / b.w));
  const ms = $('#miniSvg');
  ms.setAttribute('width', W); ms.setAttribute('height', H);
  ms.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
  updateMini();
}
function updateMini() {
  const c = state.cam; if (!c || !state.cur) return;
  const r = $('#miniCam');
  r.setAttribute('x', c.x); r.setAttribute('y', c.y); r.setAttribute('width', c.w); r.setAttribute('height', c.h);
  /* El minimapa solo aparece cuando hay zoom: si se ve todo el diagrama, no aporta. */
  const b = state.cur.bounds;
  $('#mini').hidden = !pannable() || (c.w >= b.w * 0.98 && c.h >= b.h * 0.98);
}

/* ------------------------------ panel lateral ------------------------------ */
function legendHTML() {
  const sw = (inner) => `<svg viewBox="0 0 44 26" aria-hidden="true">${inner}</svg>`;
  return `<details class="legend-box"><summary>Cómo leer el diagrama</summary><ul class="legend">
    <li>${sw('<rect x="3" y="4" width="38" height="18" rx="5" fill="#fff" stroke="#05498c" stroke-width="2"/>')}Tarea</li>
    <li>${sw('<path d="M22 2l11 11-11 11-11-11z" fill="#eaf5fb" stroke="#05498c" stroke-width="2"/><path d="M18 9l8 8M26 9l-8 8" stroke="#05498c" stroke-width="2.5"/>')}Decisión</li>
    <li>${sw('<circle cx="22" cy="13" r="10" fill="#eaf5fb" stroke="#2c7fa8" stroke-width="2.5"/>')}Inicio</li>
    <li>${sw('<circle cx="22" cy="13" r="9" fill="#fff" stroke="#05498c" stroke-width="4.5"/>')}Fin</li>
    <li>${sw('<circle cx="22" cy="13" r="10" fill="#fff" stroke="#2c7fa8" stroke-width="2"/><circle cx="22" cy="13" r="7" fill="none" stroke="#2c7fa8" stroke-width="1.4"/>')}Conector (une partes del diagrama)</li>
    <li>${sw('<path d="M3 13h34" stroke="#5a6b7e" stroke-width="2"/><path d="M33 8l8 5-8 5z" fill="#5a6b7e"/>')}Secuencia dentro del mismo rol</li>
    <li>${sw('<path d="M3 13h32" stroke="#2c7fa8" stroke-width="2.6" stroke-dasharray="7 4"/><path d="M33 7l9 6-9 6z" fill="#2c7fa8"/>')}Traspaso a otro rol</li>
    <li>${sw('<path d="M14 3H6v20h8" fill="none" stroke="#8d96a0" stroke-width="2"/><path d="M18 9h20M18 13h16M18 17h18" stroke="#4a5664" stroke-width="1.5"/>')}Nota aclaratoria</li>
    <li>${sw('<path d="M15 3h11l5 5v15H15z" fill="#fff" stroke="#6b7682" stroke-width="1.6"/>')}Documento o registro</li>
    ${state.admin ? `<li>${sw('<circle cx="22" cy="13" r="10" fill="#b3261e"/><text x="22" y="14" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="700" fill="#fff">!</text>')}Observación sobre el modelo</li>` : ''}
  </ul></details>`;
}
function relHTML(m, id) {
  const n = m.nodes.get(id), r = m.A.rel(id);
  const items = [];
  if (n.doc) items.push(`<li class="doc"><b>Documentación:</b> ${esc(n.doc)}</li>`);
  r.notes.forEach(x => items.push(`<li>${esc(x.text)}</li>`));
  r.data.forEach(x => items.push(`<li class="doc"><b>Documento:</b> ${esc(x.name || 'sin nombre')}</li>`));
  return items.length ? `<h3>Notas y documentos</h3><ul class="notes">${items.join('')}</ul>` : '';
}
function issuesHTML(m, id) {
  if (!state.admin) return '';
  return m.A.obs.filter(o => o.id === id && o.lvl !== 'info').map(o => `<div class="callout ${o.lvl}">${ico('warn')}<div><b>${esc(o.title)}</b><br>${esc(o.text)}</div></div>`).join('');
}
function buildAside() {
  const m = state.cur, a = $('#aside');
  if (!state.sel || !m.nodes.has(state.sel)) {
    a.innerHTML = `<h2>Detalle</h2><p class="placeholder">Tocá o hacé clic en un paso del diagrama para ver qué se hace, quién lo hace y a dónde lleva.</p>
      <button class="btn btn-primary btn-block" data-view-go="pasos">${ico('play')}Recorrer el proceso paso a paso</button>${legendHTML()}`;
    return;
  }
  const n = m.nodes.get(state.sel), A = m.A;
  const outs = A.next(n.id), ins = A.inn(n.id);
  const lnk = (id, extra = '') => { const t = m.nodes.get(id); return `<li><button data-go="${esc(id)}">${extra}${esc(short(t.label || kindName(t), 90))}</button></li>`; };
  a.innerHTML = `<div class="aside-head"><h2>Detalle del paso</h2><button class="iconbtn" data-act="deselect" aria-label="Cerrar el detalle">${ico('x')}</button></div>
    <div class="meta-row"><span class="chip">${ico('users', 'ico ico-sm')}${esc(A.roleOf(n.id))}</span><span class="chip kind">${kindName(n)}</span></div>
    <p class="big-text">${esc(n.label || '(sin nombre)')}</p>
    ${issuesHTML(m, n.id)}${relHTML(m, n.id)}
    ${ins.length ? `<h3>Viene de</h3><ul class="linklist">${ins.map(f => lnk(f.from, f.name ? `[${esc(f.name)}] ` : '')).join('')}</ul>` : ''}
    ${outs.length ? `<h3>Continúa en</h3><ul class="linklist">${outs.map(o => lnk(o.to, o.label ? `[${esc(o.label)}] ` : '')).join('')}</ul>` : ''}
    <div class="navrow"><button class="btn btn-primary" data-act="walk-from" data-id="${esc(n.id)}">${ico('play')}Recorrer desde aquí</button></div>
    ${legendHTML()}`;
}
function select(id, {center = false} = {}) {
  state.sel = id;
  applyClasses(); buildAside();
  if (center && id && state.view !== 'pasos') { const n = state.cur.nodes.get(id); animCam(fitBox(n, 260, 1100)); }
  if (id && matchMedia('(max-width: 899px)').matches && state.view !== 'pasos') $('#aside').scrollIntoView({block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth'});
}

/* ------------------------------ paso a paso ------------------------------ */
function stepStart(from) {
  const A = state.cur.A;
  if (from) state.step = {hist: [from], via: [null]};
  else if (A.entry.length === 1) state.step = {hist: [A.entry[0].id], via: [null]};
  else state.step = {hist: [], via: [], choose: true};
  stepRender();
}
function stepGo(to, via) { const st = state.step; st.hist.push(to); st.via.push(via); stepRender(); }
function stepBack() { const st = state.step; if (st.hist.length > 1) { st.hist.pop(); st.via.pop(); stepRender(); } }
function stepJump(i) { const st = state.step; st.hist.length = i + 1; st.via.length = i + 1; stepRender(); }
function stepCamera(force) {
  const m = state.cur, st = state.step; if (!st || !st.hist.length) return;
  if (!state.follow && !force) return;
  const cur = m.nodes.get(st.hist[st.hist.length - 1]), cc = ctr(cur);
  const near = b => b && Math.hypot(ctr(b).x - cc.x, ctr(b).y - cc.y) < 1300;
  const boxes = [cur, ...m.A.next(cur.id).map(o => m.nodes.get(o.to)).filter(near)];
  const prev = st.hist.length > 1 ? m.nodes.get(st.hist[st.hist.length - 2]) : null;
  if (near(prev)) boxes.push(prev);
  for (const x of m.A.rel(cur.id).notes) if (near(x)) boxes.push(x);
  let b = union(boxes);
  if (b.w > 2400) b = {x: cc.x - 500, y: cc.y - 250, w: 1000, h: 500};
  animCam(fitBox(b, 90, 1000));
}
function stepRender() {
  const m = state.cur, A = m.A, st = state.step, a = $('#aside');
  applyClasses();
  if (st.choose && !st.hist.length) {
    a.innerHTML = `<h2>Paso a paso</h2><p class="big-text">¿Desde dónde querés empezar?</p>
      <p class="muted">${A.starts.length ? 'Este proceso tiene varios puntos de inicio.' : 'El diagrama no marca un inicio; estos son los pasos a los que no llega ninguna flecha.'}</p>
      <div class="opts">${A.entry.map((n, i) => `<button class="opt" data-start="${esc(n.id)}"><span class="k">${i + 1}</span><span><b>${esc(short(n.label || kindName(n), 80))}</b><small>${esc(A.roleOf(n.id))}</small></span></button>`).join('')}</div>`;
    if (!state.cam) setCam(fitAll());
    return;
  }
  const id = st.hist[st.hist.length - 1], n = m.nodes.get(id), opts = A.next(id);
  const prevId = st.hist.length > 1 ? st.hist[st.hist.length - 2] : null;
  const roleNow = A.roleOf(id), rolePrev = prevId ? A.roleOf(prevId) : null;
  let body = '';
  if (rolePrev && rolePrev !== roleNow) body += `<div class="callout handoff">${ico('swap')}<div><b>Cambia el responsable</b><br>${esc(rolePrev)} → ${esc(roleNow)}</div></div>`;
  body += `<p class="big-text">${esc(n.label || (n.kind === 'start' ? 'Inicio del proceso' : kindName(n)))}</p>`;
  body += issuesHTML(m, id) + relHTML(m, id);

  let actions = '';
  const optBtn = (o, i) => {
    const t = m.nodes.get(o.to);
    const head = o.label || (n.kind === 'gateway' || opts.length > 1 ? firstLine(t.label || kindName(t), 40) : 'Siguiente');
    const sub = o.link ? `${A.roleOf(o.to)}` : `${t.kind === 'end' ? 'Fin del proceso' : short(t.label || kindName(t), 90)}${A.roleOf(o.to) !== roleNow ? ' · ' + A.roleOf(o.to) : ''}`;
    return `<button class="opt" data-opt="${i}"><span class="k">${i + 1}</span><span><b>${esc(head)}</b><small>${esc(sub)}</small></span></button>`;
  };
  if (n.kind === 'end') {
    actions = `<div class="callout done">${ico('check')}<div><b>Fin del proceso</b><br>Recorriste ${st.hist.filter(h => ['task', 'subprocess'].includes(m.nodes.get(h).kind)).length} tareas en ${st.hist.length} pasos.</div></div>`;
  } else if (!opts.length) {
    actions = `<div class="callout aviso">${ico('warn')}<div><b>Este camino no continúa en el diagrama</b><br>No se indica qué pasa después. Volvé atrás para elegir otro camino.</div></div>`;
  } else if (n.kind === 'gateway') {
    const lead = n.gtype === 'parallel' ? 'Todas estas ramas ocurren al mismo tiempo. Elegí cuál querés ver:' : n.gtype === 'inclusive' ? 'Puede seguir una o varias de estas opciones. Elegí cuál ver:' : 'Elegí la respuesta para continuar:';
    actions = `<h3>${lead}</h3><div class="opts">${opts.map(optBtn).join('')}</div>`;
  } else if (opts.length > 1) {
    actions = `<h3>Desde aquí el flujo se divide en ${opts.length} caminos que ocurren en paralelo. Elegí cuál ver:</h3><div class="opts">${opts.map(optBtn).join('')}</div>`;
  } else {
    actions = `<div class="opts">${optBtn(opts[0], 0).replace('<span class="k">1</span>', `<span class="k">${ico('arrowR', 'ico')}</span>`)}</div>`;
  }
  const trail = st.hist.map((h, i) => { const t = m.nodes.get(h); return `<li class="${i === st.hist.length - 1 ? 'cur' : ''}"><button data-jump="${i}">${esc(short(t.label || kindName(t), 70))}</button></li>`; }).join('');
  const tareas = A.tasks.length, hechas = new Set(st.hist.filter(h => ['task', 'subprocess'].includes(m.nodes.get(h).kind))).size;
  a.innerHTML = `<div class="meta-row" style="justify-content:space-between"><span class="step-n">Paso ${st.hist.length}</span><span class="chip kind">${kindName(n)}</span></div>
    <div class="progress" role="progressbar" aria-label="Tareas recorridas" aria-valuemin="0" aria-valuemax="${tareas}" aria-valuenow="${hechas}"><span style="width:${tareas ? Math.round(hechas / tareas * 100) : 0}%"></span></div>
    <div class="meta-row" style="margin-top:10px"><span class="chip">${ico('users', 'ico ico-sm')}${esc(roleNow)}</span></div>
    ${body}${actions}
    <div class="navrow"><button class="btn" data-act="back" ${st.hist.length > 1 ? '' : 'disabled'}>${ico('arrowL')}Anterior</button>
    <button class="btn" data-act="restart">${ico('restart')}Empezar de nuevo</button></div>
    <details ${st.hist.length > 1 ? 'open' : ''}><summary>Recorrido hasta aquí (${st.hist.length})</summary><ol class="trail">${trail}</ol></details>`;
  stepCamera();
}
function stepChoose(i) {
  const st = state.step, m = state.cur; if (!st || !st.hist.length) return;
  const id = st.hist[st.hist.length - 1], o = m.A.next(id)[i];
  if (o) stepGo(o.to, o.flow ? o.flow.id : null);
}

/* ------------------------------ resumen ------------------------------ */
function buildSummary(info = {}) {
  const m = state.cur, A = m.A, admin = state.admin;
  const lk = (id, text) => `<button class="lnk" data-focus="${esc(id)}">${esc(text)}</button>`;
  const nObs = {error: A.obs.filter(o => o.lvl === 'error').length, aviso: A.obs.filter(o => o.lvl === 'aviso').length, info: A.obs.filter(o => o.lvl === 'info').length};
  const roles = A.roles.filter(r => r.count);
  const narr = [];
  const st = A.entry[0];
  if (st) {
    const nx = A.next(st.id)[0], f = nx && m.nodes.get(nx.to), fn = st.kind === 'start' ? f : st;
    if (fn) narr.push(`El proceso comienza en <b>${esc(A.roleOf(fn.id))}</b>: «${esc(short(fn.label, 120))}».`);
  }
  if (roles.length) {
    const main = roles.slice().sort((a, b) => b.count - a.count)[0];
    narr.push(`Intervienen <b>${roles.length} ${plural(roles.length, 'rol', 'roles')}</b>: ${esc(listEs(roles.map(r => r.name)))}.` + (roles.length > 1 ? ` <b>${esc(main.name)}</b> realiza la mayor parte del trabajo: ${main.count} de ${A.tasks.length} tareas.` : ''));
  }
  if (A.decisions.length) narr.push(`Hay <b>${A.decisions.length} ${plural(A.decisions.length, 'punto de decisión', 'puntos de decisión')}</b>: ${A.decisions.map(d => `«${esc(short(d.node.label, 70))}» (${d.options.map(o => esc(o.short)).join(' / ')})`).join('; ')}.`);
  if (A.pairs.length) narr.push(`La responsabilidad cambia de rol <b>${A.handoffs.length} ${plural(A.handoffs.length, 'vez', 'veces')}</b>: ${A.pairs.map(p => `${esc(p.from)} → ${esc(p.to)}`).join('; ')}.`);
  const finals = [...new Set(A.ends.flatMap(e => A.inn(e.id).map(f => f.from)))].map(id => m.nodes.get(id)).filter(n => n && n.kind !== 'gateway');
  if (finals.length) narr.push(`Termina con ${listEs(finals.map(n => `«${esc(short(n.label, 90))}» (${esc(A.roleOf(n.id))})`))}.`);
  if (A.tools.length) narr.push(`Se mencionan: ${esc(listEs(A.tools.map(t => t.label)))}.`);
  narr.push(`Hay <b>${A.paths.complete} ${plural(A.paths.complete, 'recorrido completo', 'recorridos completos')}</b> de inicio a fin` +
    (A.paths.complete ? (A.paths.min === A.paths.max ? ` (de ${A.paths.min} tareas)` : ` (entre ${A.paths.min} y ${A.paths.max} tareas)`) : '') +
    (A.paths.broken && admin ? ` y <b>${A.paths.broken} ${plural(A.paths.broken, 'camino que se corta', 'caminos que se cortan')}</b> antes de llegar al fin (ver observaciones)` : '') + '.');

  const meta = [m.meta.author && `Autor: ${esc(m.meta.author)}`, (m.meta.modified || info.mod) && `Última modificación: ${fmtDate(m.meta.modified || new Date(info.mod).toISOString())}`,
    m.meta.version && `Versión ${esc(m.meta.version)}`, admin && m.meta.tool && `${esc(m.meta.tool)} ${esc(m.meta.toolVersion)}`].filter(Boolean).join(' · ');
  const obsLabel = {error: 'Error', aviso: 'Aviso', info: 'Detalle'};
  const obsItem = o => {
    const target = o.id ? `data-focus="${esc(o.id)}"` : o.noteId ? `data-focus-note="${esc(o.noteId)}"` : o.dataId ? `data-focus-data="${esc(o.dataId)}"` : o.flows ? `data-focus-flows="${esc(o.flows.join(','))}"` : o.box ? `data-focus-box="${esc([o.box.x, o.box.y, o.box.w, o.box.h].join(','))}"` : '';
    return `<li class="${o.lvl}"><span class="lvl">${obsLabel[o.lvl]}</span><div class="t"><b>${esc(o.title)}</b><span>${esc(o.text)}</span></div>${target ? `<button class="btn btn-sm" ${target}>Ver</button>` : ''}</li>`;
  };
  const obsTile = admin
    ? `<a class="tile ${nObs.error ? 'bad' : nObs.aviso ? 'warn' : ''}" href="#obs" data-scroll="obs"><div class="v">${nObs.error + nObs.aviso}</div><div class="l">Observaciones a revisar${nObs.info ? ` (+${nObs.info} ${plural(nObs.info, 'detalle', 'detalles')})` : ''}</div></a>`
    : `<div class="tile"><div class="v">${A.handoffs.length}</div><div class="l">${plural(A.handoffs.length, 'Cambio', 'Cambios')} de responsable</div></div>`;
  $('#summary').innerHTML = `<div class="sum-wrap">
    <section class="hero">
      <span class="eyebrow">Resumen del proceso</span>
      <h2>${esc(m.title)}</h2>
      ${meta ? `<p>${meta}</p>` : ''}
      <div class="cta">
        <button class="btn btn-primary" data-view-go="pasos">${ico('play')}Recorrer paso a paso</button>
        <button class="btn" data-view-go="completo">${ico('fit')}Ver el diagrama</button>
        <button class="btn" data-view-go="lupa">${ico('lens')}Explorar con lupa</button>
      </div>
    </section>
    <div class="tiles">
      <div class="tile"><div class="v">${roles.length}</div><div class="l">${plural(roles.length, 'Rol', 'Roles')} que intervienen</div></div>
      <div class="tile"><div class="v">${A.tasks.length}</div><div class="l">Tareas</div></div>
      <div class="tile"><div class="v">${A.gateways.length}</div><div class="l">${plural(A.gateways.length, 'Decisión', 'Decisiones')}</div></div>
      <div class="tile"><div class="v">${A.paths.complete}</div><div class="l">Recorridos de inicio a fin</div></div>
      ${obsTile}
    </div>
    <section class="card"><h3>${ico('info')}En pocas palabras</h3><ul class="narr">${narr.map(p => `<li>${p}</li>`).join('')}</ul></section>
    <section class="card"><h3>${ico('users')}Quién hace qué</h3><p class="sub">Tareas de cada rol, en el orden en que aparecen en el diagrama. Tocá una tarea para verla en el dibujo.</p>
      <div class="roles">${A.roles.map(r => `<article class="role"><header><b>${esc(r.name)}</b><span>${r.count} ${plural(r.count, 'tarea', 'tareas')}</span></header>
        ${r.count ? `<ol>${r.tasks.map(t => `<li>${lk(t.id, short(t.label, 110))}</li>`).join('')}</ol>` : '<p class="muted" style="padding:10px 14px;margin:0">Sin tareas propias (solo eventos).</p>'}</article>`).join('')}</div></section>
    <div class="grid2">
      <section class="card"><h3>${ico('split')}Decisiones</h3>
        ${A.decisions.length ? `<div class="decs">${A.decisions.map(d => `<div class="dec"><div class="q"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l10 10-10 10L2 12z" fill="#eaf5fb" stroke="#05498c" stroke-width="2"/></svg>${lk(d.node.id, one(d.node.label) || 'Decisión sin texto')}</div>
          <div class="os">${d.options.map(o => `<span class="o"><b>${esc(o.short)}</b> → ${esc(short(m.nodes.get(o.to).label || kindName(m.nodes.get(o.to)), 46))}</span>`).join('') || '<span class="muted">Sin salidas</span>'}</div></div>`).join('')}</div>` : '<p class="muted">Este proceso no tiene decisiones: es un flujo lineal.</p>'}
      </section>
      <section class="card"><h3>${ico('swap')}Cambios de responsable</h3>
        ${A.handoffs.length ? `<ul class="handoffs">${A.handoffs.map(h => { const [f, t] = h.flow ? [h.flow.from, h.flow.to] : h.link; return `<li><b>${esc(h.from)}</b><span class="arrow">→</span><b>${esc(h.to)}</b><span class="muted">${lk(f, short(m.nodes.get(f).label, 40))} → ${lk(t, short(m.nodes.get(t).label, 40))}</span></li>`; }).join('')}</ul>` : '<p class="muted">Todo el proceso lo realiza un único rol.</p>'}
      </section>
    </div>
    <section class="card"><h3>${ico('tools')}Sistemas, formularios y canales mencionados</h3>
      ${A.tools.length ? `<div class="tools">${A.tools.map(t => `<span class="tool"><b>${esc(t.label)}</b> <span>· ${esc(t.tipo)} · en ${t.ids.size} ${plural(t.ids.size, 'elemento', 'elementos')}</span></span>`).join('')}</div>` : '<p class="muted">No se detectaron menciones a sistemas o formularios.</p>'}
      ${m.data.filter(d => d.name).length ? `<h3 class="h-sub">Documentos y registros del diagrama</h3><ul class="handoffs">${m.data.filter(d => d.name).map(d => `<li>${ico('doc')}${esc(d.name)}</li>`).join('')}</ul>` : ''}
    </section>
    ${admin ? `<section class="card" id="obs"><h3>${ico('warn')}Observaciones del modelo <span class="chip admin-chip">Solo administradores</span></h3>
      <p class="sub">Revisión automática del archivo: pasos que no continúan, conexiones deducidas y posibles errores de tipeo. Sirven para corregir el diagrama en Bizagi; el visor muestra el modelo tal como está.</p>
      ${A.obs.length ? `<ul class="obs">${A.obs.map(obsItem).join('')}</ul>` : `<div class="callout done">${ico('check')}<div>No se encontraron problemas en el modelo.</div></div>`}
    </section>` : ''}
    <p class="foot">Resumen generado automáticamente a partir del archivo «${esc(m.fileName)}» · Fundación Visión</p>
  </div>`;
}

/* ------------------------------ abrir un proceso ------------------------------ */
function openProc(m, opts = {}) {
  state.cur = m; state.sel = null; state.step = null; state.cam = null; state.find = {q: '', hits: [], i: -1};
  render(m);
  buildSummary(opts);
  $('#printTitle').textContent = m.title;
  setView(opts.vista || state.view);
}

/* ------------------------------ eventos ------------------------------ */
function focusTargetBox(b, id) {
  if (!state.cur || !b) return;
  setView(state.view === 'completo' ? 'completo' : 'lupa', {keepCam: true});
  if (id) select(id); else { state.sel = null; applyClasses(); buildAside(); }
  animCam(fitBox(b, 220, 1100));
}
$('#vVisor').addEventListener('click', e => {
  const t = e.target.closest('button,[data-id],a[data-scroll]');
  if (!t || !state.cur) return;
  const m = state.cur;
  if (t.dataset.scroll) { e.preventDefault(); const el = document.getElementById(t.dataset.scroll); if (el) el.scrollIntoView({behavior: REDUCED ? 'auto' : 'smooth'}); return; }
  if (t.dataset.viewGo) return setView(t.dataset.viewGo);
  if (t.dataset.focus) return focusTargetBox(m.nodes.get(t.dataset.focus), t.dataset.focus);
  if (t.dataset.focusNote) return focusTargetBox(m.notes.find(n => n.id === t.dataset.focusNote));
  if (t.dataset.focusData) return focusTargetBox(m.data.find(n => n.id === t.dataset.focusData));
  if (t.dataset.focusFlows) { const ids = t.dataset.focusFlows.split(','); return focusTargetBox(union(m.flows.filter(f => ids.includes(f.id)).flatMap(f => f.pts.map(p => ({x: p.x, y: p.y, w: 0, h: 0}))))); }
  if (t.dataset.focusBox) { const [x, y, w, h] = t.dataset.focusBox.split(',').map(Number); return focusTargetBox({x, y, w, h}); }
  if (t.dataset.go) return select(t.dataset.go, {center: true});
  if (t.dataset.start) { state.step = {hist: [t.dataset.start], via: [null]}; return stepRender(); }
  if (t.dataset.opt != null) return stepChoose(+t.dataset.opt);
  if (t.dataset.jump != null) return stepJump(+t.dataset.jump);
  const act = t.dataset.act;
  if (!act) return;
  if (act === 'fit') animCam(fitAll(), 320);
  else if (act === 'zoomin') zoomCenter(1.35);
  else if (act === 'zoomout') zoomCenter(1 / 1.35);
  else if (act === 'fullscreen') { const s = stage(); (document.fullscreenElement ? document.exitFullscreen() : s.requestFullscreen && s.requestFullscreen()); }
  else if (act === 'print') window.print();
  else if (act === 'issues') { state.issues = !state.issues; t.setAttribute('aria-pressed', state.issues); applyClasses(); }
  else if (act === 'lens') { state.lens.on = !state.lens.on; t.setAttribute('aria-pressed', state.lens.on); $('#lens').hidden = true; }
  else if (act === 'follow') { state.follow = !state.follow; t.setAttribute('aria-pressed', state.follow); if (state.follow) stepCamera(true); }
  else if (act === 'center') stepCamera(true);
  else if (act === 'back') stepBack();
  else if (act === 'restart') { state.step = null; stepStart(); }
  else if (act === 'deselect') select(null);
  else if (act === 'find-next') findStep(1);
  else if (act === 'find-prev') findStep(-1);
  else if (act === 'walk-from') { const id = t.dataset.id; state.step = {hist: [id], via: [null]}; setView('pasos'); }
});
document.querySelectorAll('#vTabs .tab').forEach((t, i, tabs) => {
  t.onclick = () => setView(t.dataset.view);
  t.onkeydown = e => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    const nt = tabs[(i + d + tabs.length) % tabs.length]; nt.focus(); setView(nt.dataset.view); e.preventDefault();
  };
});

/* clic / teclado sobre los nodos del diagrama */
let suppressClick = false;
$('#dg').addEventListener('click', e => {
  if (suppressClick) return;
  const g = e.target.closest('.n'); if (!g) return;
  nodeActivate(g.dataset.id);
});
$('#dg').addEventListener('keydown', e => {
  const g = e.target.closest && e.target.closest('.n');
  if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); nodeActivate(g.dataset.id); }
});
function nodeActivate(id) {
  if (state.view === 'pasos') {
    const st = state.step; if (!st) return;
    const cur = st.hist[st.hist.length - 1];
    if (id === cur) return;
    const o = state.cur.A.next(cur).find(o => o.to === id);
    const i = st.hist.indexOf(id);
    if (o) stepGo(id, o.flow ? o.flow.id : null);
    else if (i >= 0) stepJump(i);
    else { st.hist.push(id); st.via.push(null); st.choose = false; stepRender(); }
  } else select(id);
}

/* zoom, desplazamiento, lente y pellizco */
(function pointer() {
  const st = stage(), pts = new Map();
  let drag = null, pinch = null;
  const lensActive = () => state.view === 'lupa' && state.lens.on;
  function showLens(cx, cy) {
    const lens = $('#lens'), r = st.getBoundingClientRect(), size = state.lens.size, R = size / 2;
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) { lens.hidden = true; return; }
    const p = toDiag(cx, cy), rd = R / scalePx() / state.lens.mag;
    lens.hidden = false;
    lens.style.width = lens.style.height = size + 'px';
    lens.style.transform = `translate(${cx - r.left - R}px,${cy - r.top - R}px)`;
    $('#lensSvg').setAttribute('viewBox', `${p.x - rd} ${p.y - rd} ${2 * rd} ${2 * rd}`);
  }
  st.addEventListener('pointerdown', e => {
    if (!pannable() || e.target.closest('.toolbar,.mini,.hint') || e.button > 0) return;
    pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = {d: Math.hypot(a.x - b.x, a.y - b.y), cam: {...state.cam}, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2};
      drag = null; $('#lens').hidden = true;
    } else drag = {x: e.clientX, y: e.clientY, moved: false, touchLens: e.pointerType === 'touch' && lensActive()};
    if (drag && drag.touchLens) showLens(e.clientX, e.clientY);
  });
  window.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      setCam(pinch.cam); zoomAt(pinch.mx, pinch.my, d / pinch.d);
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; if (!drag.touchLens) { st.classList.add('dragging'); $('#lens').hidden = true; } }
      if (drag.touchLens) { showLens(e.clientX, e.clientY); return; }
      if (drag.moved) { panBy(dx, dy); drag.x = e.clientX; drag.y = e.clientY; }
      return;
    }
    if (lensActive() && e.pointerType === 'mouse') showLens(e.clientX, e.clientY);
  });
  const end = e => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (drag) { if (drag.moved) { suppressClick = true; setTimeout(() => suppressClick = false, 0); } if (drag.touchLens) $('#lens').hidden = true; drag = null; st.classList.remove('dragging'); }
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  st.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') $('#lens').hidden = true; });
  st.addEventListener('wheel', e => {
    if (!pannable() || e.target.closest('.toolbar')) return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)));
    if (lensActive()) showLens(e.clientX, e.clientY);
  }, {passive: false});
  st.addEventListener('keydown', e => {
    if (!pannable() || e.target !== st) return;
    const k = e.key, step = 80;
    if (k === '+' || k === '=') zoomCenter(1.25);
    else if (k === '-') zoomCenter(0.8);
    else if (k === '0') setCam(fitAll());
    else if (state.view !== 'pasos' && k.startsWith('Arrow')) panBy(k === 'ArrowLeft' ? step : k === 'ArrowRight' ? -step : 0, k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0);
    else return;
    e.preventDefault();
  });
  $('#mini').addEventListener('click', e => {
    const ms = $('#miniSvg'), p = ms.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(ms.getScreenCTM().inverse()), c = state.cam;
    animCam({...c, x: q.x - c.w / 2, y: q.y - c.h / 2}, 300);
  });
})();

/* teclado global en paso a paso */
document.addEventListener('keydown', e => {
  if (!Visor.activo() || state.view !== 'pasos' || !state.step || e.altKey || e.ctrlKey || e.metaKey) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.closest('.tabs,dialog,.menu')) return;
  const st = state.step, cur = st.hist[st.hist.length - 1], opts = cur ? state.cur.A.next(cur) : [];
  if (e.key === 'ArrowRight' && opts.length === 1) { stepChoose(0); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { stepBack(); e.preventDefault(); }
  else if (/^[1-9]$/.test(e.key)) {
    const i = +e.key - 1;
    if (st.choose && !st.hist.length && state.cur.A.entry[i]) { state.step = {hist: [state.cur.A.entry[i].id], via: [null]}; stepRender(); }
    else if (opts[i]) stepChoose(i);
  }
});

/* tamaño de ventana e impresión */
let rzT;
window.addEventListener('resize', () => {
  clearTimeout(rzT);
  rzT = setTimeout(() => {
    if (!Visor.activo() || !state.cur || state.view === 'resumen' || !state.cam) return;
    const c = state.cam, cc = ctr(c), ar = stageAR();
    setCam({x: cc.x - c.w / 2, y: cc.y - c.w / ar / 2, w: c.w, h: c.w / ar});
    sizeMini();
  }, 120);
});
let camBeforePrint = null;
window.addEventListener('beforeprint', () => {
  if (!Visor.activo() || !state.cur || state.view === 'resumen') return;
  camBeforePrint = state.cam;
  const b = state.cur.bounds, pad = 20;
  setCam({x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad});
  document.documentElement.style.setProperty('--print-ar', ((b.w + 2 * pad) / (b.h + 2 * pad)).toFixed(4));
});
window.addEventListener('afterprint', () => { if (camBeforePrint) setCam(camBeforePrint); camBeforePrint = null; });

/* ------------------------------ interfaz pública ------------------------------ */
const Visor = {
  onVista: null,
  activo: () => !$('#vVisor').hidden,
  abrir(modelo, {vista, admin, mod} = {}) {
    state.admin = !!admin;
    state.issues = !!admin;
    openProc(modelo, {vista, mod});
  },
  vista: v => setView(v),
  vistaActual: () => state.view,
  cerrar() { state.cur = null; const r = $('#dg-root'); if (r) r.remove(); $('#summary').innerHTML = ''; $('#aside').innerHTML = ''; $('#lens').hidden = true; $('#mini').hidden = true; },
  redibujar() {
    if (!state.cur) return;
    render(state.cur);
    if (state.view === 'pasos' && state.step) stepRender(); else applyClasses();
  },
};
