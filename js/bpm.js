'use strict';
/* =====================================================================
   Lectura e interpretación de flujogramas · Fundación Visión
   - Bizagi Modeler: .bpm = ZIP → .diag = ZIP → Diagram.xml (XPDL 2.2)
   - XPDL 2.x suelto (.xpdl)
   - BPMN 2.0 con diagrama (.bpmn: Bizagi, Camunda, bpmn.io, Signavio…)
   Todo se procesa en el navegador.
   ===================================================================== */
/* Errores de tipeo frecuentes que se informan como observación.
   Es una lista (no un corrector ortográfico): se puede ampliar. */
const ERRATAS = [
  [/\bpaciemnte(s?)\b/i, 'paciente$1'], [/\bdocumnetos?\b/i, 'documentos'], [/\bporgrama(s?)\b/i, 'programa$1'],
  [/\bcorre electr[oó]nico\b/i, 'correo electrónico'], [/\bpresentaun\b/i, 'presenta un'], [/\bprocedimeinto(s?)\b/i, 'procedimiento$1'],
  [/\bprovedor(es)?\b/i, 'proveedor$1'], [/\bpresupusto(s?)\b/i, 'presupuesto$1'], [/\bfactrua(s?)\b/i, 'factura$1'],
  [/\bmantenimeinto\b/i, 'mantenimiento'], [/\breparacion\b/, 'reparación'], [/\bclinica\b/, 'clínica'], [/\bdiagnostico\b/, 'diagnóstico'],
];
/* Sistemas, equipos y canales que se detectan en los textos. */
const HERRAMIENTAS = [
  {re:/\bPOS\b/, label:'POS', tipo:'Equipo de cobro'},
  {re:/\bQR\b/, label:'QR', tipo:'Medio de pago'},
  {re:/whats\s?app/i, label:'WhatsApp', tipo:'Canal'},
  {re:/\bcorreo\b|\be-?mail\b/i, label:'Correo electrónico', tipo:'Canal'},
];

/* ------------------------------ utilidades ------------------------------ */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* Normaliza texto de Bizagi: espacios duros, saltos y rachas de espacios usadas como salto. */
function clean(s) {
  if (!s) return '';
  return String(s).replace(/\r/g, '').replace(/[  \t]{4,}/g, '\n').replace(/ /g, ' ')
    .split('\n').map(l => l.replace(/\s+/g, ' ').replace(/([¿¡])\s+/g, '$1').replace(/\s+([?!])/g, '$1').trim()).filter(Boolean).join('\n');
}
const one = s => clean(s).replace(/\n/g, ' ');
const short = (s, n = 70) => { s = one(s); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const firstLine = (s, n = 60) => short(clean(s).split('\n')[0], n);
const plural = (n, a, b) => n === 1 ? a : b;
const listEs = arr => arr.length <= 1 ? (arr[0] || '') : arr.slice(0, -1).join(', ') + ' y ' + arr[arr.length - 1];
const ctr = b => ({x: b.x + b.w / 2, y: b.y + b.h / 2});
const distRect = (p, r) => Math.hypot(Math.max(r.x - p.x, 0, p.x - (r.x + r.w)), Math.max(r.y - p.y, 0, p.y - (r.y + r.h)));
function union(boxes) {
  boxes = boxes.filter(Boolean);
  if (!boxes.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b of boxes) { x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + (b.w || 0)); y2 = Math.max(y2, b.y + (b.h || 0)); }
  return {x: x1, y: y1, w: x2 - x1, h: y2 - y1};
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleDateString('es-PY', {day: 'numeric', month: 'long', year: 'numeric'});
}

/* ------------------------------ lectura ZIP ------------------------------ */
function readZip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('no es un archivo comprimido válido');
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const files = {};
  for (let k = 0; k < count && p + 46 <= u8.length; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen)).replace(/\\/g, '/');
    if (!name.endsWith('/')) {
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      files[name] = {method, flags, data: u8.subarray(start, start + csize)};
    }
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
async function inflate(f) {
  if (f.flags & 1) throw new Error('el archivo está protegido con contraseña');
  if (f.method === 0) return f.data;
  if (f.method !== 8) throw new Error('usa un método de compresión no soportado (' + f.method + ')');
  if (typeof DecompressionStream === 'undefined') throw new Error('este navegador no puede descomprimir archivos; usá Chrome, Edge o Firefox actualizados');
  const s = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
const decode = u8 => new TextDecoder('utf-8').decode(u8).replace(/^﻿/, '');

/* Devuelve uno o más modelos (un .bpm puede traer varios diagramas). */
async function parseBuffer(u8, fileName) {
  const base = fileName.replace(/\.(bpm|xpdl|xml|bpmn)$/i, '');
  if (u8[0] === 0x50 && u8[1] === 0x4b) {
    const outer = readZip(u8);
    const diags = Object.keys(outer).filter(n => /\.diag$/i.test(n));
    const models = [];
    if (diags.length) {
      for (const d of diags) {
        const inner = readZip(await inflate(outer[d]));
        const key = Object.keys(inner).find(n => /(^|\/)Diagram\.xml$/i.test(n));
        if (key) models.push(parseXML(decode(await inflate(inner[key])), fileName, base));
      }
    } else {
      const key = Object.keys(outer).find(n => /\.(bpmn|xpdl)$/i.test(n)) ||
        Object.keys(outer).find(n => /\.xml$/i.test(n) && !/^Users\//i.test(n) && /diagram|xpdl|bpmn/i.test(n));
      if (key) models.push(parseXML(decode(await inflate(outer[key])), fileName, base));
    }
    if (!models.length) throw new Error('no contiene diagramas de Bizagi');
    if (models.length > 1) models.forEach((m, i) => m.title = `${base} · ${m.diagramName || 'Diagrama ' + (i + 1)}`);
    return models;
  }
  const text = decode(u8);
  if (text.trimStart().startsWith('<')) return [parseXML(text, fileName, base)];
  throw new Error('formato no reconocido (se esperaba un .bpm de Bizagi o un archivo BPMN/XPDL)');
}
function parseXML(xml, fileName, base) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('el XML del diagrama está dañado');
  const root = doc.documentElement.localName;
  if (root === 'definitions') return parseBPMN(doc, fileName, base);
  if (root === 'Package') return parseXPDL(doc, fileName, base);
  throw new Error('el archivo no es un diagrama BPMN ni XPDL');
}

/* ------------------------------ XPDL → modelo ------------------------------ */
const kid = (e, n) => e ? Array.from(e.children).find(c => c.localName === n) : null;
const kids = (e, n) => e ? Array.from(e.children).filter(c => c.localName === n) : [];
const all = (e, n) => Array.from(e.getElementsByTagNameNS('*', n));
function gfx(e) {
  const g = kid(kid(e, 'NodeGraphicsInfos'), 'NodeGraphicsInfo');
  if (!g) return null;
  const c = kid(g, 'Coordinates');
  const f = (el, a) => { const v = el && el.getAttribute(a); return v == null || v === '' ? null : parseFloat(v); };
  return {x: f(c, 'XCoordinate') || 0, y: f(c, 'YCoordinate') || 0, w: f(g, 'Width') || 0, h: f(g, 'Height') || 0,
    tx: f(g, 'TextX'), ty: f(g, 'TextY'), tw: f(g, 'TextWidth'), th: f(g, 'TextHeight'), lane: g.getAttribute('LaneId') || null};
}
function cpts(e) {
  const g = kid(kid(e, 'ConnectorGraphicsInfos'), 'ConnectorGraphicsInfo');
  return g ? kids(g, 'Coordinates').map(c => ({x: +c.getAttribute('XCoordinate'), y: +c.getAttribute('YCoordinate')})) : [];
}
function kindOf(a) {
  const ev = kid(a, 'Event');
  if (ev) {
    const c = ev.firstElementChild, ln = c ? c.localName : '';
    return {kind: ln === 'StartEvent' ? 'start' : ln === 'EndEvent' ? 'end' : 'inter', trigger: (c && (c.getAttribute('Trigger') || c.getAttribute('Result'))) || 'None'};
  }
  const r = kid(a, 'Route');
  if (r) {
    const gt = (r.getAttribute('GatewayType') || '') + ' ' + (r.getAttribute('ExclusiveType') || '');
    let g = 'exclusive';
    if (/parallel|\bAND\b/i.test(gt)) g = 'parallel';
    else if (/inclusive|\bOR\b/i.test(gt)) g = 'inclusive';
    else if (/complex/i.test(gt)) g = 'complex';
    else if (/event/i.test(gt)) g = 'event';
    return {kind: 'gateway', gtype: g};
  }
  const im = kid(a, 'Implementation');
  if (kid(a, 'BlockActivity') || kid(im, 'SubFlow')) return {kind: 'subprocess'};
  const tk = kid(im, 'Task');
  return {kind: 'task', ttype: tk && tk.firstElementChild ? tk.firstElementChild.localName.replace(/^Task/, '') : ''};
}
let modelSeq = 0;
function parseXPDL(doc, fileName, base) {
  const pkg = doc.documentElement;
  const hdr = kid(pkg, 'PackageHeader'), rh = kid(pkg, 'RedefinableHeader');
  const txt = (e, n) => (kid(e, n) && kid(e, n).textContent || '').trim();
  const mods = hdr ? all(hdr, 'Modification') : [];
  const m = {
    id: 'm' + (++modelSeq), fileName, title: base, diagramName: clean(pkg.getAttribute('Name')),
    meta: {created: txt(hdr, 'Created'), modified: txt(hdr, 'ModificationDate'), author: txt(rh, 'Author'), version: txt(rh, 'Version'),
      tool: txt(hdr, 'Vendor').replace(/\.$/, ''), toolVersion: txt(hdr, 'Version'), edits: mods.length},
    pools: [], nodes: new Map(), flows: [], notes: [], data: [], groups: [], assocs: [],
  };
  const poolByProc = {};
  for (const p of all(doc, 'Pool')) {
    const g = gfx(p); if (!g) continue;
    const pool = {id: p.getAttribute('Id'), name: one(p.getAttribute('Name')), proc: p.getAttribute('Process'), visible: p.getAttribute('BoundaryVisible') !== 'false', ...g, lanes: []};
    for (const l of kids(kid(p, 'Lanes'), 'Lane')) { const lg = gfx(l); if (lg) pool.lanes.push({id: l.getAttribute('Id'), name: one(l.getAttribute('Name')), ...lg}); }
    m.pools.push(pool); poolByProc[pool.proc] = pool;
  }
  for (const wp of all(doc, 'WorkflowProcess')) {
    const pool = poolByProc[wp.getAttribute('Id')];
    for (const a of all(wp, 'Activity')) {
      const g = gfx(a); if (!g) continue;
      const docu = clean(txt(a, 'Documentation')) || clean(txt(a, 'Description'));
      m.nodes.set(a.getAttribute('Id'), {id: a.getAttribute('Id'), label: clean(a.getAttribute('Name')), doc: docu, pool: pool ? pool.id : null, ...g, ...kindOf(a)});
    }
    for (const tag of ['DataObject', 'DataStore']) for (const d of all(wp, tag)) {
      const g = gfx(d); if (!g) continue;
      m.data.push({id: d.getAttribute('Id'), name: clean(d.getAttribute('Name')), store: tag === 'DataStore', ...g});
    }
  }
  for (const a of all(doc, 'Artifact')) {
    const g = gfx(a); if (!g) continue;
    const type = a.getAttribute('ArtifactType'), id = a.getAttribute('Id');
    if (type === 'Annotation') m.notes.push({id, text: clean(a.getAttribute('TextAnnotation')), ...g});
    else if (type === 'DataObject') m.data.push({id, name: clean(a.getAttribute('Name') || (kid(a, 'DataObject') && kid(a, 'DataObject').getAttribute('Name'))), ...g});
    else if (type === 'Group') m.groups.push({id, name: clean(a.getAttribute('Name')), ...g});
  }
  for (const s of all(doc, 'Association')) m.assocs.push({id: s.getAttribute('Id'), src: s.getAttribute('Source'), tgt: s.getAttribute('Target'), name: clean(s.getAttribute('Name')), pts: cpts(s)});
  for (const t of all(doc, 'Transition')) {
    const c = kid(t, 'Condition');
    m.flows.push({id: t.getAttribute('Id'), from: t.getAttribute('From') || null, to: t.getAttribute('To') || null, name: one(t.getAttribute('Name')), cond: c ? (c.getAttribute('Type') || '') : '', pts: cpts(t), type: 'seq'});
  }
  for (const f of all(doc, 'MessageFlow')) m.flows.push({id: f.getAttribute('Id'), from: f.getAttribute('Source'), to: f.getAttribute('Target'), name: one(f.getAttribute('Name')), pts: cpts(f), type: 'msg'});
  return finishModel(m);
}

/* ------------------------------ BPMN 2.0 → modelo ------------------------------ */
function parseBPMN(doc, fileName, base) {
  const defs = doc.documentElement;
  const m = {
    id: 'm' + (++modelSeq), fileName, title: base, diagramName: '',
    meta: {created: '', modified: '', author: '', version: '', tool: clean(defs.getAttribute('exporter') || ''), toolVersion: defs.getAttribute('exporterVersion') || '', edits: 0},
    pools: [], nodes: new Map(), flows: [], notes: [], data: [], groups: [], assocs: [],
  };
  /* Geometría: se usa el primer diagrama (el principal). */
  const diagram = all(doc, 'BPMNDiagram')[0];
  if (!diagram) throw new Error('el archivo BPMN no incluye el dibujo del diagrama');
  m.diagramName = clean(diagram.getAttribute('name') || '');
  const shapes = new Map(), edges = new Map();
  for (const s of all(diagram, 'BPMNShape')) {
    const b = kid(s, 'Bounds'), lb = kid(kid(s, 'BPMNLabel'), 'Bounds');
    if (!b) continue;
    const g = {x: +b.getAttribute('x') || 0, y: +b.getAttribute('y') || 0, w: +b.getAttribute('width') || 0, h: +b.getAttribute('height') || 0};
    if (lb) Object.assign(g, {tx: +lb.getAttribute('x'), ty: +lb.getAttribute('y'), tw: +lb.getAttribute('width'), th: +lb.getAttribute('height')});
    shapes.set(s.getAttribute('bpmnElement'), g);
  }
  for (const e of all(diagram, 'BPMNEdge')) edges.set(e.getAttribute('bpmnElement'), kids(e, 'waypoint').map(w => ({x: +w.getAttribute('x'), y: +w.getAttribute('y')})));
  const name = e => clean(e.getAttribute('name') || '');
  const docOf = e => clean(kids(e, 'documentation').map(d => d.textContent).join('\n'));
  const procOf = e => { let p = e.parentElement; while (p && p.localName !== 'process') p = p.parentElement; return p ? p.getAttribute('id') : null; };

  /* Participantes = roles (pools). Los carriles (lanes) se agregan dentro de su pool. */
  const poolByProc = {};
  for (const p of all(doc, 'participant')) {
    const g = shapes.get(p.getAttribute('id')); if (!g) continue;
    const pool = {id: p.getAttribute('id'), name: one(p.getAttribute('name')), proc: p.getAttribute('processRef'), visible: true, ...g, lanes: []};
    m.pools.push(pool); if (pool.proc) poolByProc[pool.proc] = pool;
  }
  const laneOfNode = new Map();
  for (const l of all(doc, 'lane')) {
    const g = shapes.get(l.getAttribute('id')); if (!g) continue;
    if (all(l, 'lane').some(x => shapes.has(x.getAttribute('id')))) continue; /* solo carriles hoja */
    const lane = {id: l.getAttribute('id'), name: one(l.getAttribute('name')), ...g};
    for (const r of kids(l, 'flowNodeRef')) laneOfNode.set(r.textContent.trim(), lane.id);
    const pool = poolByProc[procOf(l)] || m.pools.find(p => distRect(ctr(g), p) === 0);
    if (pool) pool.lanes.push(lane);
    else m.pools.push({...lane, proc: procOf(l), visible: true, lanes: []}); /* proceso sin pool: cada carril es un rol */
  }
  for (const p of m.pools) p.lanes.sort((a, b) => a.y - b.y);

  const TASKS = ['task', 'userTask', 'serviceTask', 'scriptTask', 'sendTask', 'receiveTask', 'manualTask', 'businessRuleTask'];
  const SUBS = ['subProcess', 'callActivity', 'transaction', 'adHocSubProcess'];
  const EVENTS = {startEvent: 'start', endEvent: 'end', intermediateCatchEvent: 'inter', intermediateThrowEvent: 'inter', boundaryEvent: 'inter'};
  const GWS = {exclusiveGateway: 'exclusive', parallelGateway: 'parallel', inclusiveGateway: 'inclusive', complexGateway: 'complex', eventBasedGateway: 'event'};
  const addNode = (e, k) => {
    const id = e.getAttribute('id'), g = shapes.get(id); if (!g) return;
    const pool = poolByProc[procOf(e)];
    m.nodes.set(id, {id, label: name(e), doc: docOf(e), pool: pool ? pool.id : null, lane: laneOfNode.get(id) || null, ...g, ...k});
  };
  for (const t of TASKS) for (const e of all(doc, t)) addNode(e, {kind: 'task', ttype: t === 'task' ? '' : t.replace(/Task$/, '')});
  for (const t of SUBS) for (const e of all(doc, t)) addNode(e, {kind: 'subprocess'});
  for (const t in EVENTS) for (const e of all(doc, t)) {
    const def = Array.from(e.children).find(c => /EventDefinition$/.test(c.localName));
    addNode(e, {kind: EVENTS[t], trigger: def ? def.localName.replace(/EventDefinition$/, '') : 'None'});
  }
  for (const t in GWS) for (const e of all(doc, t)) addNode(e, {kind: 'gateway', gtype: GWS[t]});

  for (const f of all(doc, 'sequenceFlow')) {
    const c = kid(f, 'conditionExpression');
    m.flows.push({id: f.getAttribute('id'), from: f.getAttribute('sourceRef'), to: f.getAttribute('targetRef'), name: one(f.getAttribute('name')), cond: c ? 'CONDITION' : '', pts: edges.get(f.getAttribute('id')) || [], type: 'seq'});
  }
  for (const f of all(doc, 'messageFlow')) m.flows.push({id: f.getAttribute('id'), from: f.getAttribute('sourceRef'), to: f.getAttribute('targetRef'), name: one(f.getAttribute('name')), pts: edges.get(f.getAttribute('id')) || [], type: 'msg'});
  for (const a of all(doc, 'textAnnotation')) {
    const g = shapes.get(a.getAttribute('id')); if (!g) continue;
    m.notes.push({id: a.getAttribute('id'), text: clean(kids(a, 'text').map(t => t.textContent).join('\n')), ...g});
  }
  const dataName = e => name(e) || (() => { const ref = e.getAttribute('dataObjectRef'); const o = ref && doc.querySelector(`[id="${CSS.escape(ref)}"]`); return o ? name(o) : ''; })();
  for (const t of ['dataObjectReference', 'dataStoreReference', 'dataObject', 'dataStore']) for (const e of all(doc, t)) {
    const g = shapes.get(e.getAttribute('id')); if (!g) continue;
    m.data.push({id: e.getAttribute('id'), name: dataName(e), store: /Store/.test(t), ...g});
  }
  for (const e of all(doc, 'group')) { const g = shapes.get(e.getAttribute('id')); if (g) m.groups.push({id: e.getAttribute('id'), name: name(e), ...g}); }
  for (const a of all(doc, 'association')) m.assocs.push({id: a.getAttribute('id'), src: a.getAttribute('sourceRef'), tgt: a.getAttribute('targetRef'), name: name(a), pts: edges.get(a.getAttribute('id')) || []});
  for (const t of ['dataInputAssociation', 'dataOutputAssociation']) for (const a of all(doc, t)) {
    const owner = a.parentElement && a.parentElement.getAttribute('id');
    const src = (kid(a, 'sourceRef') || {}).textContent, tgt = (kid(a, 'targetRef') || {}).textContent;
    m.assocs.push({id: a.getAttribute('id'), src: (src || owner || '').trim(), tgt: (tgt || owner || '').trim(), name: '', pts: edges.get(a.getAttribute('id')) || []});
  }
  return finishModel(m);
}

/* ------------------------------ ajustes comunes ------------------------------ */
function finishModel(m) {
  /* Nodos sin carril: se asignan por posición. */
  const nodes = [...m.nodes.values()];
  for (const n of nodes) if (!n.pool) { const c = ctr(n); const p = m.pools.find(p => distRect(c, p) === 0 && p.visible); if (p) n.pool = p.id; }
  /* Bizagi guarda sin origen/destino las flechas que cruzan de un carril a otro: se deducen por la posición de sus extremos. */
  const nearest = pt => { let best = null, bd = 40; for (const n of nodes) { const d = distRect(pt, n); if (d < bd) { bd = d; best = n; } } return best; };
  for (const f of m.flows) {
    if (!m.nodes.has(f.from)) { const n = f.pts.length ? nearest(f.pts[0]) : null; f.from = n ? n.id : null; if (n) f.inferredFrom = true; }
    if (!m.nodes.has(f.to)) { const n = f.pts.length ? nearest(f.pts[f.pts.length - 1]) : null; f.to = n ? n.id : null; if (n) f.inferredTo = true; }
    if (f.pts.length < 2 && f.from && f.to) f.pts = [ctr(m.nodes.get(f.from)), ctr(m.nodes.get(f.to))];
  }
  /* Documentos sin nombre: usan el nombre de su asociación. */
  for (const d of m.data) if (!d.name) { const a = m.assocs.find(a => (a.tgt === d.id || a.src === d.id) && a.name); if (a) d.name = a.name; }
  m.A = analyze(m);
  return m;
}

/* ------------------------------ interpretación ------------------------------ */
function analyze(m) {
  const nodes = [...m.nodes.values()];
  const out = new Map(nodes.map(n => [n.id, []])), inn = new Map(nodes.map(n => [n.id, []]));
  for (const f of m.flows) { if (f.from && out.has(f.from) && f.to) out.get(f.from).push(f); if (f.to && inn.has(f.to) && f.from) inn.get(f.to).push(f); }
  const poolById = new Map(m.pools.map(p => [p.id, p]));
  const roleOf = id => {
    const n = m.nodes.get(id); if (!n) return '';
    const p = poolById.get(n.pool);
    if (p && p.lanes.length) { const c = ctr(n); const l = (n.lane && p.lanes.find(l => l.id === n.lane)) || p.lanes.find(l => distRect(c, l) === 0); if (l && l.name) return l.name; }
    return p ? p.name : 'Sin rol asignado';
  };
  /* Conectores: eventos intermedios con el mismo nombre (p. ej. «A») que enlazan partes del diagrama. */
  const links = new Map(), linkRole = new Map(), byName = new Map();
  for (const n of nodes) if (n.kind === 'inter' && n.label) { const k = n.label.toLowerCase(); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(n); }
  for (const arr of byName.values()) {
    if (arr.length < 2) continue;
    const catches = arr.filter(n => !inn.get(n.id).length);
    for (const t of arr.filter(n => inn.get(n.id).length && !out.get(n.id).length)) { links.set(t.id, catches.map(c => c.id)); linkRole.set(t.id, 'throw'); }
    catches.forEach(c => linkRole.set(c.id, 'catch'));
  }
  const next = id => {
    const o = out.get(id).map(f => ({to: f.to, flow: f, label: f.name}));
    if (!o.length && links.has(id)) return links.get(id).map(c => ({to: c, flow: null, link: true, label: 'Conector «' + m.nodes.get(c).label + '»'}));
    return o;
  };
  const starts = nodes.filter(n => n.kind === 'start'), ends = nodes.filter(n => n.kind === 'end');
  const tasks = nodes.filter(n => n.kind === 'task' || n.kind === 'subprocess');
  const gateways = nodes.filter(n => n.kind === 'gateway');
  const entry = starts.length ? starts : nodes.filter(n => !inn.get(n.id).length && linkRole.get(n.id) !== 'catch');

  /* roles (carriles) en orden vertical */
  const pools = m.pools.filter(p => p.visible || nodes.some(n => n.pool === p.id)).sort((a, b) => a.y - b.y);
  const roleNames = [];
  for (const p of pools) { if (p.lanes.length) p.lanes.forEach(l => roleNames.push(l.name)); else roleNames.push(p.name); }
  const order = (a, b) => (a.x - b.x) || (a.y - b.y);
  const roles = [...new Set(roleNames)].map(name => {
    const ts = tasks.filter(t => roleOf(t.id) === name).sort(order);
    return {name, tasks: ts, count: ts.length};
  }).filter(r => r.count || nodes.some(n => roleOf(n.id) === r.name));

  /* alcanzables desde el inicio */
  const reach = new Set(), q = entry.map(n => n.id);
  q.forEach(id => reach.add(id));
  while (q.length) { const id = q.shift(); for (const o of next(id)) if (!reach.has(o.to)) { reach.add(o.to); q.push(o.to); } }

  /* recorridos de inicio a fin */
  let complete = 0, broken = 0, minT = Infinity, maxT = 0, guard = 0;
  const dfs = (id, seen, t) => {
    if (++guard > 50000) return;
    const n = m.nodes.get(id), tt = t + (n.kind === 'task' || n.kind === 'subprocess' ? 1 : 0);
    if (n.kind === 'end') { complete++; minT = Math.min(minT, tt); maxT = Math.max(maxT, tt); return; }
    const nx = next(id);
    if (!nx.length) { broken++; return; }
    for (const o of nx) if (!seen.has(o.to)) { seen.add(o.to); dfs(o.to, seen, tt); seen.delete(o.to); }
  };
  for (const s of entry) dfs(s.id, new Set([s.id]), 0);

  /* decisiones */
  const optLabel = o => o.label || firstLine(m.nodes.get(o.to) ? m.nodes.get(o.to).label : '', 40);
  const decisions = gateways.map(g => ({node: g, options: next(g.id).map(o => ({...o, short: optLabel(o), named: !!o.label}))}));

  /* traspasos entre roles */
  const handoffs = [];
  for (const f of m.flows) if (f.from && f.to && roleOf(f.from) !== roleOf(f.to)) handoffs.push({flow: f, from: roleOf(f.from), to: roleOf(f.to)});
  for (const [t, cs] of links) for (const c of cs) if (roleOf(t) !== roleOf(c)) handoffs.push({flow: null, link: [t, c], from: roleOf(t), to: roleOf(c)});
  const pairMap = new Map();
  for (const h of handoffs) { const k = h.from + '→' + h.to; pairMap.set(k, {from: h.from, to: h.to, n: (pairMap.get(k) || {n: 0}).n + 1}); }

  /* herramientas, formularios y correos mencionados */
  const texts = [...nodes.map(n => ({id: n.id, t: n.label + ' ' + n.doc})), ...m.notes.map(n => ({id: n.id, t: n.text})), ...m.data.map(d => ({id: d.id, t: d.name})), ...m.assocs.map(a => ({id: a.src, t: a.name}))];
  const tools = new Map();
  const addTool = (label, tipo, id) => { if (!tools.has(label)) tools.set(label, {label, tipo, ids: new Set()}); tools.get(label).ids.add(id); };
  for (const {id, t} of texts) {
    for (const h of HERRAMIENTAS) if (h.re.test(t)) addTool(h.label, h.tipo, id);
    /* «sistema X», «software X», «plataforma X»…: X con mayúscula es el nombre del sistema. */
    for (const c of t.matchAll(/\b(?:sistemas?|software|plataforma|aplicaci[oó]n|programa)\s+([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ-]{2,})/g)) addTool(c[1], 'Sistema', id);
    for (const c of t.match(/\b[A-Z]{2,4}-[A-Z]{2,4}-\d{1,3}\b/g) || []) addTool(c, 'Formulario / registro', id);
    for (const c of t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []) addTool(c, 'Dirección de correo', id);
  }

  /* notas y documentos vinculados a cada paso */
  const rel = new Map();
  const noteById = new Map(m.notes.map(n => [n.id, n])), dataById = new Map(m.data.map(d => [d.id, d]));
  for (const a of m.assocs) {
    for (const [x, y] of [[a.src, a.tgt], [a.tgt, a.src]]) {
      if (!m.nodes.has(x)) continue;
      if (!rel.has(x)) rel.set(x, {notes: [], data: [], assocs: []});
      const r = rel.get(x);
      if (noteById.has(y)) { r.notes.push(noteById.get(y)); r.assocs.push(a.id); }
      if (dataById.has(y)) { r.data.push(dataById.get(y)); r.assocs.push(a.id); }
    }
  }

  /* observaciones del modelo */
  const obs = [], nodeIssue = new Map();
  const flag = (id, lvl) => { const rank = {info: 0, aviso: 1, error: 2}; if (!nodeIssue.has(id) || rank[lvl] > rank[nodeIssue.get(id)]) nodeIssue.set(id, lvl); };
  const nm = n => `«${short(n.label || '(sin nombre)', 80)}»`;
  for (const n of nodes) {
    const o = out.get(n.id), i = inn.get(n.id), lr = linkRole.get(n.id);
    if (n.kind !== 'end' && !o.length && !(lr === 'throw' && links.get(n.id).length)) {
      obs.push({lvl: 'error', id: n.id, title: lr === 'catch' ? `El conector ${nm(n)} no continúa hacia ningún paso` : `${nm(n)} no tiene flecha de salida`,
        text: `${roleOf(n.id)}. ${lr === 'catch' ? 'El flujo llega a este conector pero no se indica con qué paso sigue.' : 'El proceso se corta en este paso: no se sabe qué ocurre después.'}`});
      flag(n.id, 'error');
    }
    if (n.kind !== 'start' && lr !== 'catch' && !i.length) {
      obs.push({lvl: 'aviso', id: n.id, title: `A ${nm(n)} no llega ninguna flecha`, text: `${roleOf(n.id)}. No queda claro en qué momento se realiza.`});
      flag(n.id, 'aviso');
    } else if (!reach.has(n.id) && entry.length) {
      obs.push({lvl: 'aviso', id: n.id, title: `${nm(n)} no se alcanza desde el inicio`, text: `${roleOf(n.id)}. Ningún camino desde el inicio llega a este paso.`});
      flag(n.id, 'aviso');
    }
    if (n.kind === 'gateway') {
      if (o.length === 1) { obs.push({lvl: 'aviso', id: n.id, title: `La decisión ${nm(n)} tiene una sola salida`, text: 'Una decisión debería ofrecer al menos dos caminos.'}); flag(n.id, 'aviso'); }
      const unl = o.filter(f => !f.name).length;
      if (o.length > 1 && unl) obs.push({lvl: 'info', id: n.id, title: `La decisión ${nm(n)} tiene ${unl} ${plural(unl, 'salida', 'salidas')} sin etiqueta`, text: 'En el modo paso a paso se usa el nombre del paso al que lleva cada salida.'});
    }
    if ((n.kind === 'task' || n.kind === 'subprocess') && !n.label) { obs.push({lvl: 'aviso', id: n.id, title: 'Hay una tarea sin nombre', text: roleOf(n.id)}); flag(n.id, 'aviso'); }
  }
  if (!starts.length) obs.push({lvl: 'aviso', title: 'El diagrama no tiene evento de inicio', text: 'Se toman como inicio los pasos a los que no llega ninguna flecha.'});
  if (!ends.length) obs.push({lvl: 'aviso', title: 'El diagrama no tiene evento de fin', text: 'Ningún camino termina formalmente.'});
  const loose = m.flows.filter(f => !f.from || !f.to);
  for (const f of loose) obs.push({lvl: 'error', title: 'Hay una flecha suelta', text: 'Una flecha no está conectada en uno de sus extremos y no se pudo deducir a qué paso pertenece.', box: union(f.pts.map(p => ({x: p.x, y: p.y, w: 0, h: 0})))});
  const inferred = m.flows.filter(f => f.inferredFrom || f.inferredTo);
  if (inferred.length) obs.push({lvl: 'info', title: `${inferred.length} ${plural(inferred.length, 'flecha entre roles no tenía', 'flechas entre roles no tenían')} origen o destino registrado`,
    text: 'Bizagi guarda así las flechas que cruzan de un carril a otro. Se conectaron según la posición de cada flecha en el dibujo.', flows: inferred.map(f => f.id)});
  for (const {id, t} of texts) for (const [re, fix] of ERRATAS) {
    const mm = t.match(re);
    if (!mm) continue;
    let ok = mm[0].replace(re, fix);
    if (mm[0][0] !== mm[0][0].toLowerCase()) ok = ok[0].toUpperCase() + ok.slice(1);
    obs.push({lvl: 'info', id: m.nodes.has(id) ? id : null, noteId: noteById.has(id) ? id : null, dataId: dataById.has(id) ? id : null, title: `Posible error de tipeo: «${mm[0]}» → «${ok}»`, text: short(t, 110)});
  }
  const rank = {error: 0, aviso: 1, info: 2};
  obs.sort((a, b) => rank[a.lvl] - rank[b.lvl]);

  return {out: id => out.get(id) || [], inn: id => inn.get(id) || [], next, links, linkRole, roleOf, starts, ends, entry, tasks, gateways, pools, roles,
    reach, paths: {complete, broken, min: complete ? minT : 0, max: maxT}, decisions, handoffs, pairs: [...pairMap.values()],
    tools: [...tools.values()], rel: id => rel.get(id) || {notes: [], data: [], assocs: []}, obs, nodeIssue, inferred};
}
