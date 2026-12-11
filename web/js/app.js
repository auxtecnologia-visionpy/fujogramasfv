'use strict';
/* =====================================================================
   Aplicación: ingreso, explorador de carpetas, búsqueda y administración.
   Todos los datos vienen del servicio de Apps Script (config.js → apiUrl);
   este sitio no guarda ningún dato propio.
   ===================================================================== */
const CFG = window.FLUJO_CONFIG || {};
const EXT_OK = ['bpm', 'bpmn', 'xpdl'];
const MAX_MB = 20;
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ------------------------------ íconos ------------------------------ */
const IC = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v5M9.5 13.5h5"/>',
  flow: '<rect x="3" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="16" width="8" height="5" rx="1.5"/><path d="M17 5.5l3 3-3 3-3-3z"/><path d="M11 5.5h3M7 8v10.5h6M17 11.5V16"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
  dots: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  home: '<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/>',
  refresh: '<path d="M20 4v6h-6M4 20v-6h6M5.6 9a7 7 0 0 1 12.3-2.3L20 10M4 14l2.1 3.3A7 7 0 0 0 18.4 15"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  wave: '<path d="M7 12.5V6.5a1.5 1.5 0 0 1 3 0V11M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V5.5a1.5 1.5 0 0 1 3 0V12M16 12V8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 6 18l-2.6-4.5a1.5 1.5 0 0 1 2.6-1.5L7 13.5"/>',
};
const ic = (k, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;

/* ------------------------------ utilidades ------------------------------ */
const sinExt = n => String(n).replace(/\.(bpm|bpmn|xpdl)$/i, '');
const extDe = n => (/\.([a-z0-9]+)$/i.exec(n) || [])[1]?.toLowerCase() || '';
const colator = new Intl.Collator('es', {numeric: true, sensitivity: 'base'});
const porNombre = (a, b) => colator.compare(a.nombre.replace(/^_/, ''), b.nombre.replace(/^_/, ''));
const rtf = new Intl.RelativeTimeFormat('es', {numeric: 'auto'});
function fmtFecha(ms) {
  if (!ms) return '';
  const d = new Date(ms), dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  if (dias >= 0 && dias < 7) return dias === 0 ? 'hoy' : rtf.format(-dias, 'day');
  return d.toLocaleDateString('es-PY', {day: 'numeric', month: 'short', year: 'numeric'});
}
const fmtFechaLarga = ms => new Date(ms).toLocaleString('es-PY', {day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'});
const cuenta = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
function aBase64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function deBase64(b64) { const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
const iniciales = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();

let toastT;
function toast(msg, tipo = '') {
  const t = $('#toast');
  $('#toastTxt').textContent = msg;
  t.className = 'toast show' + (tipo ? ' ' + tipo : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.className = 'toast', tipo === 'err' ? 8000 : 4000);
}
$('#toastX').onclick = () => { clearTimeout(toastT); $('#toast').className = 'toast'; };

/* ------------------------------ sesión ------------------------------ */
const CLAVE_SESION = 'fv-sesion';
const Sesion = {
  datos: null,
  cargar() {
    for (const st of [sessionStorage, localStorage]) {
      try { const s = JSON.parse(st.getItem(CLAVE_SESION)); if (s && s.token && s.exp * 1000 > Date.now()) return (this.datos = s); } catch (e) { /* ignorar */ }
    }
    this.borrar();
    return null;
  },
  guardar(d, recordar) { this.borrar(); this.datos = d; (recordar ? localStorage : sessionStorage).setItem(CLAVE_SESION, JSON.stringify(d)); },
  borrar() { this.datos = null; sessionStorage.removeItem(CLAVE_SESION); localStorage.removeItem(CLAVE_SESION); },
  get usuario() { return this.datos && this.datos.usuario; },
  get admin() { return !!(this.datos && this.datos.usuario.rol === 'admin'); },
};

/* ------------------------------ servicio de datos ------------------------------ */
class ApiError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
async function api(accion, datos = {}) {
  if (!CFG.apiUrl) throw new ApiError('CONFIG', 'El sitio no tiene configurado el servicio de datos.');
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 90000);
  let res;
  try {
    res = await fetch(CFG.apiUrl, {method: 'POST', body: JSON.stringify({accion, token: Sesion.datos && Sesion.datos.token, ...datos}),
      headers: {'Content-Type': 'text/plain;charset=utf-8'}, signal: ctrl.signal, credentials: 'omit', redirect: 'follow', cache: 'no-store', referrerPolicy: 'no-referrer'});
  } catch (e) {
    throw new ApiError('RED', e.name === 'AbortError' ? 'El servicio tardó demasiado en responder. Intentá de nuevo.'
      : navigator.onLine === false ? 'No hay conexión a internet. Revisá tu red e intentá de nuevo.' : 'No se pudo conectar con el servicio de datos. Intentá de nuevo en unos segundos.');
  } finally { clearTimeout(timer); }
  let d;
  try { d = await res.json(); } catch (e) { throw new ApiError('SERVER', 'El servicio respondió algo inesperado. Intentá de nuevo en unos minutos.'); }
  if (!d.ok) {
    const err = new ApiError(d.code || 'SERVER', d.error || 'Ocurrió un error inesperado.');
    if (err.code === 'AUTH' && accion !== 'login') sesionVencida(err.message);
    throw err;
  }
  return d;
}

/* ------------------------------ árbol de carpetas ------------------------------ */
const D = {crudo: null, raiz: null, carpetas: new Map(), archivos: new Map(), recibido: 0};
function indexar(arbol) {
  D.crudo = arbol;
  D.raiz = {...arbol.raiz, padre: null, hijos: [], files: [], esRaiz: true};
  D.carpetas = new Map([[D.raiz.id, D.raiz]]);
  D.archivos = new Map();
  for (const c of arbol.carpetas) D.carpetas.set(c.id, {...c, hijos: [], files: []});
  for (const c of arbol.carpetas) { const p = D.carpetas.get(c.padre); if (p) p.hijos.push(D.carpetas.get(c.id)); }
  for (const a of arbol.archivos) { const f = {...a}; D.archivos.set(a.id, f); const p = D.carpetas.get(a.padre); if (p) p.files.push(f); }
  const contar = (c, prof = 0) => (c.total = c.files.length + (prof > 40 ? 0 : c.hijos.reduce((s, h) => s + contar(h, prof + 1), 0)));
  contar(D.raiz);
  D.recibido = Date.now();
}
function rutaDe(id) {
  const r = [];
  let c = D.carpetas.get(id), guard = 0;
  while (c && guard++ < 50) { r.unshift(c); c = c.padre ? D.carpetas.get(c.padre) : null; }
  return r;
}
const nombreCarpeta = c => c.esRaiz ? 'Inicio' : c.nombre;
function crumbsHTML(ruta, actual) {
  const items = ruta.map((c, i) => {
    const etiqueta = c.esRaiz ? `${ic('home', 'ico ico-sm')}<span>Inicio</span>` : `<span>${esc(c.nombre)}</span>`;
    return i === ruta.length - 1 && actual === undefined
      ? `<li><span aria-current="page">${c.esRaiz ? 'Inicio' : esc(c.nombre)}</span></li>`
      : `<li><a href="#/c/${c.id}" title="${esc(nombreCarpeta(c))}">${etiqueta}</a></li>`;
  });
  return `<ol>${items.join('')}</ol>`;
}
async function refrescarArbol({forzar = false, silencioso = false} = {}) {
  try {
    const r = await api('arbol', {forzar});
    indexar(r.arbol);
    /* En el visor no se redibuja (se perdería, por ejemplo, el recorrido paso a paso). */
    if ($('#vVisor').hidden) mostrarRuta({conservarFoco: true});
    if (!silencioso) toast('La lista de archivos está actualizada.', 'ok');
  } catch (e) { if (!silencioso && e.code !== 'AUTH') toast(e.message, 'err'); }
}

/* ------------------------------ recientes ------------------------------ */
const claveRecientes = () => 'fv-recientes:' + (Sesion.usuario ? Sesion.usuario.usuario : '');
function recientes() { try { return JSON.parse(localStorage.getItem(claveRecientes())) || []; } catch (e) { return []; } }
function marcarReciente(id) { localStorage.setItem(claveRecientes(), JSON.stringify([id, ...recientes().filter(x => x !== id)].slice(0, 12))); }

/* ------------------------------ pantallas ------------------------------ */
function pantalla(p) {
  document.body.dataset.pantalla = p;
  $('#vLogin').hidden = p !== 'login';
  $('#vSinConfig').hidden = p !== 'sinconfig';
  $('#vApp').hidden = !['explorar', 'visor'].includes(p);
  $('#vExplorar').hidden = p !== 'explorar';
  $('#vVisor').hidden = p !== 'visor';
  if (p !== 'visor') { Visor.cerrar(); document.body.removeAttribute('data-vista'); }
}
function enfocarTitulo(sel) {
  const h = $(sel);
  if (!h) return;
  h.setAttribute('tabindex', '-1');
  h.focus({preventScroll: true});
}

/* ------------------------------ rutas ------------------------------ */
function rutaActual() {
  const [tipo, id, extra] = location.hash.replace(/^#\/?/, '').split('/');
  if (tipo === 'f' && id) return {tipo: 'archivo', id, vista: extra};
  if (tipo === 'c' && id) return {tipo: 'carpeta', id};
  return {tipo: 'carpeta', id: D.raiz ? D.raiz.id : null};
}
window.addEventListener('hashchange', () => { if (Sesion.datos && D.raiz) mostrarRuta(); });
function mostrarRuta({conservarFoco = false} = {}) {
  cerrarBusqueda();
  const r = rutaActual();
  if (r.tipo === 'archivo') abrirArchivo(r.id, r.vista);
  else {
    const scroll = conservarFoco ? window.scrollY : 0;
    pantalla('explorar');
    explorar(r.id || D.raiz.id);
    if (conservarFoco) window.scrollTo(0, scroll);
    else { window.scrollTo(0, 0); enfocarTitulo('#vExplorar h1'); }
  }
}

/* ------------------------------ explorador ------------------------------ */
let orden = localStorage.getItem('fv-orden') || 'nombre';
let subida = null; /* {hechos, total, nombre} mientras se suben archivos */

function explorar(id) {
  const c = D.carpetas.get(id), v = $('#vExplorar'), admin = Sesion.admin;
  if (!c) {
    document.title = 'Carpeta no encontrada · Flujogramas';
    v.innerHTML = `<div class="empty-state" style="margin-top:24px">${ic('alert', 'ico big')}<h1 style="font-size:22px;margin:0 0 6px;color:var(--tinta)">No encontramos esta carpeta</h1>
      <p>Puede que la hayan movido, renombrado o eliminado, o que no tengas acceso.</p><a class="btn btn-primary" href="#/">${ic('home')}Ir al inicio</a></div>`;
    return;
  }
  document.title = (c.esRaiz ? 'Inicio' : c.nombre) + ' · Flujogramas · Fundación Visión';
  const hijos = [...c.hijos].sort(porNombre);
  const files = [...c.files].sort(orden === 'fecha' ? (a, b) => b.mod - a.mod : porNombre);
  const priv = x => x.priv ? `<span class="priv" title="Solo lo ven los administradores">${ic('lock')}Solo admin</span>` : '';
  const menuBtn = (x, tipo) => admin ? `<button class="iconbtn item-menu-btn" data-menu="${tipo}" data-id="${x.id}" aria-label="Acciones para «${esc(sinExt(x.nombre))}»" aria-haspopup="menu">${ic('dots')}</button>` : '';
  const fileCard = f => `<div class="iw"><a class="card-item${admin ? ' has-menu' : ''}" href="#/f/${f.id}"><span class="ci-ico file">${ic('flow')}</span><span class="ci-text"><span class="ci-name">${esc(sinExt(f.nombre))}</span><span class="ci-meta">${esc(rutaDe(f.padre).filter(x => !x.esRaiz).map(x => x.nombre).join(' › ') || 'Inicio')}</span></span></a>${menuBtn(f, 'archivo')}</div>`;

  let html = `${c.esRaiz ? '' : `<nav class="crumbs" aria-label="Ubicación">${crumbsHTML(rutaDe(id))}</nav>`}
    <div class="page-head">
      <div><h1>${c.esRaiz ? 'Flujogramas' : esc(c.nombre)}${priv(c)}</h1>
        <p>${[hijos.length && cuenta(hijos.length, 'carpeta', 'carpetas'), cuenta(c.total, 'flujograma', 'flujogramas') + (hijos.length && c.total !== files.length ? ' en total' : '')].filter(Boolean).join(' · ')}</p></div>
      ${admin ? `<div class="actions"><button class="btn" data-act="nueva-carpeta">${ic('folderPlus')}Nueva carpeta</button><button class="btn btn-primary" data-act="subir">${ic('upload')}Subir flujogramas</button></div>` : ''}
    </div>`;
  if (subida) html += `<div class="uploading" role="status"><span class="spin"></span><span>Subiendo ${subida.hechos + 1} de ${subida.total}: «${esc(subida.nombre)}»…</span><progress max="${subida.total}" value="${subida.hechos}"></progress></div>`;
  if (c.esRaiz) {
    const u = Sesion.usuario;
    html += `<div class="welcome">${ic('wave', 'ico go-ico')}<p>Hola, <b>${esc(u.nombre.split(' ')[0])}</b>. Entrá a una carpeta o usá el buscador de arriba para encontrar un flujograma.</p></div>`;
    const rec = recientes().map(x => D.archivos.get(x)).filter(Boolean).slice(0, 6);
    if (rec.length) html += `<div class="sec-title"><h2>Abiertos recientemente</h2></div><div class="grid">${rec.map(fileCard).join('')}</div>`;
  }
  if (hijos.length) {
    html += `<div class="sec-title"><h2>Carpetas</h2></div><div class="grid">${hijos.map(h => `<div class="iw"><a class="card-item${admin ? ' has-menu' : ''}" href="#/c/${h.id}">
      <span class="ci-ico folder">${ic('folder')}</span><span class="ci-text"><span class="ci-name">${esc(h.nombre)}</span>
      <span class="ci-meta">${h.total ? cuenta(h.total, 'flujograma', 'flujogramas') : 'Vacía'}${h.hijos.length ? ' · ' + cuenta(h.hijos.length, 'subcarpeta', 'subcarpetas') : ''} ${priv(h)}</span></span></a>${menuBtn(h, 'carpeta')}</div>`).join('')}</div>`;
  }
  if (files.length) {
    html += `<div class="sec-title"><h2>Flujogramas${c.esRaiz ? ' sueltos' : ''}</h2>
      <label class="sort"><span class="sort-lbl">Ordenar por</span> <select id="orden" aria-label="Ordenar los flujogramas"><option value="nombre"${orden === 'nombre' ? ' selected' : ''}>Nombre</option><option value="fecha"${orden === 'fecha' ? ' selected' : ''}>Más recientes</option></select></label></div>
      <div class="rows">${files.map(f => `<div class="iw"><a class="row${admin ? ' has-menu' : ''}" href="#/f/${f.id}">
        <span class="ci-ico">${ic('flow')}</span>
        <span><span class="r-name">${esc(sinExt(f.nombre))}</span><span class="r-meta"><span class="ext">${esc(f.ext)}</span>${priv(f)}<span class="only-mobile">${fmtFecha(f.mod)}</span></span></span>
        <span class="r-side" title="Última modificación: ${esc(fmtFechaLarga(f.mod))}">Actualizado ${fmtFecha(f.mod)} ${ic('chev', 'ico go-ico')}</span></a>${menuBtn(f, 'archivo')}</div>`).join('')}</div>`;
  }
  if (!hijos.length && !files.length) {
    html += `<div class="empty-state">${ic(c.esRaiz ? 'flow' : 'folder', 'ico big')}<h2>${c.esRaiz ? 'Todavía no hay flujogramas' : 'Esta carpeta está vacía'}</h2>
      <p>${admin ? 'Subí archivos de Bizagi (.bpm) o BPMN, o arrastralos a esta ventana. También podés crear subcarpetas para ordenarlos.' : 'Cuando un administrador agregue flujogramas aquí, los vas a ver en esta pantalla.'}</p>
      ${admin ? `<button class="btn btn-primary" data-act="subir">${ic('upload')}Subir flujogramas</button>` : c.esRaiz ? '' : `<a class="btn" href="#/c/${c.padre}">Volver</a>`}</div>`;
  }
  v.innerHTML = html;
  v.dataset.carpeta = id;
  const sel = $('#orden');
  if (sel) sel.onchange = () => { orden = sel.value; localStorage.setItem('fv-orden', orden); explorar(id); $('#orden').focus(); };
}

/* ------------------------------ búsqueda global ------------------------------ */
const q = $('#q'), qList = $('#qList');
let qSel = -1, qItems = [];
function resaltar(texto, palabras) {
  let n = '', map = [];
  for (let i = 0; i < texto.length; i++) for (const ch of normTxt(texto[i])) { n += ch; map.push(i); }
  const marcas = new Array(texto.length).fill(false);
  for (const p of palabras) { let k = n.indexOf(p); while (p && k >= 0) { for (let j = k; j < k + p.length; j++) marcas[map[j]] = true; k = n.indexOf(p, k + p.length); } }
  let out = '', abierto = false;
  for (let i = 0; i < texto.length; i++) {
    if (marcas[i] && !abierto) { out += '<mark>'; abierto = true; }
    if (!marcas[i] && abierto) { out += '</mark>'; abierto = false; }
    out += esc(texto[i]);
  }
  return out + (abierto ? '</mark>' : '');
}
function buscar() {
  const t = normTxt(q.value).trim();
  if (!t || !D.raiz) return cerrarBusqueda(false);
  const palabras = t.split(/\s+/).filter(Boolean);
  const puntaje = nombre => { const n = normTxt(nombre); if (!palabras.every(p => n.includes(p))) return -1; return n.startsWith(palabras[0]) ? 2 : 1; };
  const camino = padreId => rutaDe(padreId).map(nombreCarpeta).join(' › ');
  const files = [...D.archivos.values()].map(f => ({f, s: puntaje(sinExt(f.nombre))})).filter(x => x.s >= 0).sort((a, b) => b.s - a.s || porNombre(a.f, b.f)).slice(0, 8);
  const dirs = [...D.carpetas.values()].filter(c => !c.esRaiz).map(f => ({f, s: puntaje(f.nombre)})).filter(x => x.s >= 0).sort((a, b) => b.s - a.s || porNombre(a.f, b.f)).slice(0, 5);
  qItems = [...files.map(x => ({href: '#/f/' + x.f.id, html: `<span class="ci-ico file" style="width:36px;height:36px">${ic('flow')}</span><span><span class="gr-name">${resaltar(sinExt(x.f.nombre), palabras)}</span><span class="gr-path">${esc(camino(x.f.padre))}</span></span>`})),
    ...dirs.map(x => ({href: '#/c/' + x.f.id, html: `<span class="ci-ico folder" style="width:36px;height:36px">${ic('folder')}</span><span><span class="gr-name">${resaltar(x.f.nombre, palabras)}</span><span class="gr-path">${esc(camino(x.f.padre))}</span></span>`}))];
  qSel = qItems.length ? 0 : -1;
  let i = 0;
  const li = it => `<li role="option" id="qo${i}" data-i="${i}" aria-selected="${i++ === qSel}">${it.html}</li>`;
  qList.innerHTML = !qItems.length ? `<li class="gr-empty" role="presentation">No hay flujogramas ni carpetas que coincidan con «${esc(q.value.trim())}».</li>`
    : (files.length ? `<li class="gr-head" role="presentation">Flujogramas</li>${qItems.slice(0, files.length).map(li).join('')}` : '') +
      (dirs.length ? `<li class="gr-head" role="presentation">Carpetas</li>${qItems.slice(files.length).map(li).join('')}` : '');
  qList.hidden = false;
  q.setAttribute('aria-expanded', 'true');
  marcarSel();
}
function marcarSel() {
  $$('[role="option"]', qList).forEach(o => o.setAttribute('aria-selected', +o.dataset.i === qSel));
  if (qSel >= 0) { q.setAttribute('aria-activedescendant', 'qo' + qSel); const o = $('#qo' + qSel); if (o) o.scrollIntoView({block: 'nearest'}); }
  else q.removeAttribute('aria-activedescendant');
}
function cerrarBusqueda(limpiar = true) {
  qList.hidden = true; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant');
  if (limpiar) q.value = '';
}
function elegir(i) { const it = qItems[i]; if (!it) return; cerrarBusqueda(); location.hash = it.href; }
let qT;
q.addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(buscar, 80); });
q.addEventListener('focus', () => { if (q.value.trim()) buscar(); });
q.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' && qItems.length) { qSel = (qSel + 1) % qItems.length; marcarSel(); e.preventDefault(); }
  else if (e.key === 'ArrowUp' && qItems.length) { qSel = (qSel - 1 + qItems.length) % qItems.length; marcarSel(); e.preventDefault(); }
  else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(qT); buscar(); elegir(qSel); }
  else if (e.key === 'Escape') { cerrarBusqueda(); }
});
qList.addEventListener('mousedown', e => e.preventDefault());
qList.addEventListener('click', e => { const o = e.target.closest('[role="option"]'); if (o) elegir(+o.dataset.i); });
q.addEventListener('blur', () => setTimeout(() => cerrarBusqueda(false), 120));
document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !$('#vApp').hidden && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && !$('#dlg').open) { e.preventDefault(); q.focus(); }
});

/* ------------------------------ menús ------------------------------ */
let menuAbierto = null;
function abrirMenu(boton, menu) {
  cerrarMenu();
  menu.hidden = false;
  boton.setAttribute('aria-expanded', 'true');
  menuAbierto = {boton, menu};
  const items = $$('[role="menuitem"]', menu);
  if (items[0]) items[0].focus();
}
function cerrarMenu(devolverFoco = false) {
  if (!menuAbierto) return;
  const {boton, menu} = menuAbierto;
  menu.hidden = true;
  boton.setAttribute('aria-expanded', 'false');
  if (menu.dataset.temporal) menu.remove();
  menuAbierto = null;
  if (devolverFoco && document.body.contains(boton)) boton.focus();
}
document.addEventListener('keydown', e => {
  if (!menuAbierto) return;
  const items = $$('[role="menuitem"]', menuAbierto.menu), i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); cerrarMenu(true); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  else if (e.key === 'Tab') cerrarMenu();
});
document.addEventListener('click', e => {
  if (menuAbierto && !menuAbierto.menu.contains(e.target) && !menuAbierto.boton.contains(e.target)) cerrarMenu();
});
window.addEventListener('scroll', () => { if (menuAbierto && menuAbierto.menu.dataset.temporal) cerrarMenu(); }, {passive: true});
$('#userBtn').onclick = e => { e.stopPropagation(); menuAbierto && menuAbierto.menu.id === 'userMenu' ? cerrarMenu() : abrirMenu($('#userBtn'), $('#userMenu')); };
function menuItem(tipo, id, boton) {
  const x = tipo === 'archivo' ? D.archivos.get(id) : D.carpetas.get(id);
  if (!x) return;
  const m = document.createElement('div');
  m.className = 'menu'; m.setAttribute('role', 'menu'); m.dataset.temporal = '1';
  m.innerHTML = `<button role="menuitem" data-act="renombrar" data-tipo="${tipo}" data-id="${id}">${ic('edit')}Renombrar</button>
    ${tipo === 'archivo' ? `<button role="menuitem" data-act="descargar" data-id="${id}">${ic('download')}Descargar el archivo</button>` : ''}
    <hr><button role="menuitem" class="danger" data-act="eliminar" data-tipo="${tipo}" data-id="${id}">${ic('trash')}Mover a la papelera</button>`;
  m.style.position = 'fixed';
  document.body.appendChild(m);
  const r = boton.getBoundingClientRect(), h = m.offsetHeight, w = m.offsetWidth;
  m.style.top = (r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  m.style.right = 'auto';
  abrirMenu(boton, m);
}

/* ------------------------------ diálogos ------------------------------ */
function dialogo({titulo, texto = '', label = '', valor, boton = 'Aceptar', peligro = false, validar}) {
  const dlg = $('#dlg'), input = $('#dlgInput'), err = $('#dlgErr'), ok = $('#dlgOk');
  $('#dlgTitulo').textContent = titulo;
  $('#dlgTexto').textContent = texto;
  $('#dlgTexto').hidden = !texto;
  $('#dlgCampo').hidden = valor === undefined;
  $('#dlgLabel').textContent = label;
  input.value = valor || '';
  input.removeAttribute('aria-invalid');
  err.textContent = '';
  ok.textContent = boton;
  ok.className = 'btn ' + (peligro ? 'btn-danger' : 'btn-primary');
  return new Promise(resolve => {
    let ocupado = false;
    const fin = v => { dlg.close(); $('#dlgForm').onsubmit = null; $('#dlgCancelar').onclick = null; dlg.oncancel = null; resolve(v); };
    $('#dlgCancelar').onclick = () => !ocupado && fin(null);
    dlg.oncancel = e => { if (ocupado) e.preventDefault(); else { e.preventDefault(); fin(null); } };
    $('#dlgForm').onsubmit = async e => {
      e.preventDefault();
      if (ocupado) return;
      const v = valor === undefined ? true : input.value.trim();
      if (valor !== undefined && !v) { err.textContent = 'Escribí un nombre.'; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      if (validar) {
        ocupado = true; ok.setAttribute('aria-busy', 'true'); ok.innerHTML = `<span class="spin"></span>${esc(boton)}`;
        try { const r = await validar(v); ocupado = false; ok.removeAttribute('aria-busy'); fin(r === undefined ? v : r); }
        catch (ex) { ocupado = false; ok.removeAttribute('aria-busy'); ok.textContent = boton; err.textContent = ex.message; input.setAttribute('aria-invalid', 'true'); (valor !== undefined ? input : ok).focus(); }
        return;
      }
      fin(v);
    };
    dlg.showModal();
    if (valor !== undefined) { input.focus(); const p = input.value.lastIndexOf('.'); input.setSelectionRange(0, p > 0 && /\.(bpm|bpmn|xpdl)$/i.test(input.value) ? p : input.value.length); }
    else $('#dlgCancelar').focus();
  });
}
const validarNombreLocal = n => { if (/[\\/]/.test(n)) throw new Error('El nombre no puede tener barras ( / o \\ ).'); if (n.length > 150) throw new Error('El nombre es demasiado largo.'); };

/* ------------------------------ acciones de administración ------------------------------ */
const carpetaActual = () => $('#vExplorar').dataset.carpeta || (D.raiz && D.raiz.id);
async function nuevaCarpeta() {
  const padre = carpetaActual();
  const r = await dialogo({titulo: 'Nueva carpeta', texto: `Se creará dentro de «${nombreCarpeta(D.carpetas.get(padre))}».`, label: 'Nombre de la carpeta', valor: '', boton: 'Crear carpeta',
    validar: async nombre => { validarNombreLocal(nombre); return (await api('crearCarpeta', {padre, nombre})).carpeta; }});
  if (!r) return;
  D.crudo.carpetas.push(r);
  indexar(D.crudo);
  mostrarRuta({conservarFoco: true});
  toast(`Se creó la carpeta «${r.nombre}».`, 'ok');
}
async function renombrar(tipo, id) {
  const x = tipo === 'archivo' ? D.archivos.get(id) : D.carpetas.get(id);
  if (!x) return;
  const r = await dialogo({titulo: tipo === 'archivo' ? 'Renombrar flujograma' : 'Renombrar carpeta', label: 'Nuevo nombre', valor: tipo === 'archivo' ? sinExt(x.nombre) : x.nombre, boton: 'Guardar',
    texto: tipo === 'carpeta' ? 'Un nombre que empieza con «_» oculta la carpeta a los lectores.' : '',
    validar: async nombre => { validarNombreLocal(nombre); return (await api('renombrar', {id, nombre})).item; }});
  if (!r) return;
  const lista = tipo === 'archivo' ? D.crudo.archivos : D.crudo.carpetas;
  const i = lista.findIndex(y => y.id === id);
  if (i >= 0) lista[i] = r;
  indexar(D.crudo);
  mostrarRuta({conservarFoco: true});
  toast('Se cambió el nombre.', 'ok');
}
async function eliminar(tipo, id) {
  const x = tipo === 'archivo' ? D.archivos.get(id) : D.carpetas.get(id);
  if (!x) return;
  const extra = tipo === 'carpeta' && (x.total || x.hijos.length) ? ` También se moverá todo su contenido (${[x.hijos.length && cuenta(x.hijos.length, 'subcarpeta', 'subcarpetas'), x.total && cuenta(x.total, 'flujograma', 'flujogramas')].filter(Boolean).join(' y ')}).` : '';
  const ok = await dialogo({titulo: `¿Mover «${tipo === 'archivo' ? sinExt(x.nombre) : x.nombre}» a la papelera?`, boton: 'Mover a la papelera', peligro: true,
    texto: `Dejará de verse en el visor.${extra} Se puede recuperar desde la papelera de Google Drive durante 30 días.`,
    validar: async () => { await api('eliminar', {id}); return true; }});
  if (!ok) return;
  if (tipo === 'archivo') D.crudo.archivos = D.crudo.archivos.filter(a => a.id !== id);
  else {
    const fuera = new Set([id]);
    let cambio = true;
    while (cambio) { cambio = false; for (const c of D.crudo.carpetas) if (!fuera.has(c.id) && fuera.has(c.padre)) { fuera.add(c.id); cambio = true; } }
    D.crudo.carpetas = D.crudo.carpetas.filter(c => !fuera.has(c.id));
    D.crudo.archivos = D.crudo.archivos.filter(a => !fuera.has(a.padre));
  }
  const padre = x.padre;
  indexar(D.crudo);
  if (!D.carpetas.has(carpetaActual())) location.hash = '#/c/' + padre; else mostrarRuta({conservarFoco: true});
  toast('Se movió a la papelera de Google Drive.', 'ok');
}
async function descargar(id) {
  const f = D.archivos.get(id);
  if (!f) return;
  try {
    const u8 = await bytesDe(f);
    const url = URL.createObjectURL(new Blob([u8], {type: 'application/octet-stream'}));
    const a = document.createElement('a');
    a.href = url; a.download = f.nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { if (e.code !== 'AUTH') toast(e.message, 'err'); }
}
async function subirArchivos(lista, padre) {
  if (!Sesion.admin || !lista.length) return;
  padre = padre || carpetaActual();
  const ok = [], errores = [];
  const archivos = [...lista];
  for (let i = 0; i < archivos.length; i++) {
    const f = archivos[i];
    subida = {hechos: i, total: archivos.length, nombre: f.name};
    if ($('#vExplorar').dataset.carpeta === padre && !$('#vExplorar').hidden) explorar(padre);
    try {
      if (!EXT_OK.includes(extDe(f.name))) throw new Error('solo se aceptan archivos .bpm, .bpmn o .xpdl');
      if (f.size > MAX_MB * 1048576) throw new Error(`supera los ${MAX_MB} MB`);
      const u8 = new Uint8Array(await f.arrayBuffer());
      try { await parseBuffer(u8, f.name); } catch (e) { throw new Error('no se pudo leer como flujograma (' + e.message + ')'); }
      const datos = aBase64(u8);
      let r;
      try { r = await api('subir', {padre, nombre: f.name, datos}); }
      catch (e) {
        if (e.code !== 'EXISTS' || !D.carpetas.get(padre).files.some(x => x.nombre.toLowerCase() === f.name.toLowerCase())) throw e;
        const si = await dialogo({titulo: `«${sinExt(f.name)}» ya existe`, texto: 'Ya hay un flujograma con ese nombre en esta carpeta. Si lo reemplazás, la versión anterior queda en la papelera de Google Drive.', boton: 'Reemplazar'});
        if (!si) continue;
        r = await api('subir', {padre, nombre: f.name, datos, reemplazar: true});
      }
      if (r.reemplazado) D.crudo.archivos = D.crudo.archivos.filter(a => a.id !== r.reemplazado);
      D.crudo.archivos.push(r.archivo);
      ok.push(r.archivo);
    } catch (e) {
      if (e.code === 'AUTH') { subida = null; return; }
      errores.push(`«${f.name}»: ${e.message}`);
    }
  }
  subida = null;
  indexar(D.crudo);
  mostrarRuta({conservarFoco: true});
  if (ok.length) toast(ok.length === 1 ? `Se subió «${sinExt(ok[0].nombre)}».` : `Se subieron ${ok.length} flujogramas.`, errores.length ? '' : 'ok');
  if (errores.length) setTimeout(() => toast('No se pudo subir ' + errores.join('; '), 'err'), ok.length ? 2500 : 0);
}
$('#fileIn').onchange = e => { const l = [...e.target.files]; e.target.value = ''; subirArchivos(l); };

/* arrastrar y soltar (solo administradores, en el explorador) */
let dragDepth = 0;
const conArchivos = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const puedeSoltar = () => Sesion.admin && !$('#vExplorar').hidden && !subida;
window.addEventListener('dragenter', e => {
  if (!conArchivos(e)) return;
  e.preventDefault();
  if (!puedeSoltar()) return;
  dragDepth++;
  $('#dropTxt').innerHTML = `Soltá los archivos para subirlos a<br>«${esc(nombreCarpeta(D.carpetas.get(carpetaActual())))}»`;
  $('#drop').hidden = false;
});
window.addEventListener('dragleave', e => { if (!conArchivos(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
window.addEventListener('dragover', e => { if (conArchivos(e)) e.preventDefault(); });
window.addEventListener('drop', e => {
  if (!conArchivos(e)) return;
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  if (puedeSoltar()) subirArchivos([...e.dataTransfer.files]);
});

/* ------------------------------ abrir un flujograma ------------------------------ */
const cacheModelos = new Map(), cacheBytes = new Map();
let aperturaN = 0, fuenteLista = null;
async function bytesDe(f) {
  const k = f.id + ':' + f.mod;
  if (cacheBytes.has(k)) return cacheBytes.get(k);
  const r = await api('archivo', {id: f.id});
  const u8 = deBase64(r.archivo.datos);
  cacheBytes.set(k, u8);
  return u8;
}
function estadoVisor(html) {
  const e = $('#vEstado');
  e.innerHTML = html; e.hidden = !html;
  if (html) { $('#summary').hidden = true; $('#workspace').hidden = true; }
}
async function abrirArchivo(id, vista) {
  const n = ++aperturaN;
  pantalla('visor');
  let f = D.archivos.get(id);
  if (!f) {
    estadoVisor(`<div class="box"><span class="loader-ring" aria-hidden="true"></span><h2>Buscando el flujograma…</h2></div>`);
    try { const r = await api('arbol', {forzar: true}); indexar(r.arbol); } catch (e) { /* se informa abajo */ }
    if (n !== aperturaN) return;
    f = D.archivos.get(id);
    if (!f) {
      $('#vTitulo').textContent = 'Flujograma no encontrado';
      $('#vCrumbs').innerHTML = crumbsHTML([D.raiz], true);
      $('#vVolver').href = '#/';
      $('#vAcciones').innerHTML = ''; $('#vDiagrama').hidden = true; $('#vTabs').hidden = true;
      document.title = 'Flujograma no encontrado · Flujogramas';
      estadoVisor(`<div class="box">${ic('alert', 'ico big')}<h2>No encontramos este flujograma</h2><p>Puede que lo hayan movido, renombrado o eliminado, o que no tengas acceso.</p><a class="btn btn-primary" href="#/">${ic('home')}Ir al inicio</a></div>`);
      return;
    }
  }
  $('#vTabs').hidden = false;
  const ruta = rutaDe(f.padre);
  $('#vCrumbs').innerHTML = crumbsHTML(ruta, true);
  $('#vTitulo').textContent = sinExt(f.nombre);
  $('#vVolver').href = '#/c/' + f.padre;
  $('#vVolver').setAttribute('aria-label', 'Volver a «' + nombreCarpeta(ruta[ruta.length - 1] || D.raiz) + '»');
  $('#vAcciones').innerHTML = Sesion.admin ? `<button class="btn btn-sm" data-act="descargar" data-id="${f.id}" title="Descargar el archivo original">${ic('download')}<span>Descargar</span></button>` : '';
  document.title = sinExt(f.nombre) + ' · Flujogramas · Fundación Visión';
  marcarReciente(f.id);

  const k = f.id + ':' + f.mod;
  let modelos = cacheModelos.get(k);
  if (!modelos) {
    Visor.cerrar();
    $('#vDiagrama').hidden = true;
    estadoVisor(`<div class="box"><span class="loader-ring" aria-hidden="true"></span><h2>Abriendo el flujograma…</h2><p>${esc(sinExt(f.nombre))}</p></div>`);
    try {
      if (!fuenteLista) fuenteLista = Promise.race([document.fonts.load('700 16px "Atkinson Hyperlegible"'), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
      const [u8] = await Promise.all([bytesDe(f), fuenteLista]);
      modelos = await parseBuffer(u8, f.nombre);
      cacheModelos.set(k, modelos);
    } catch (e) {
      if (n !== aperturaN || e.code === 'AUTH') return;
      estadoVisor(`<div class="box">${ic('alert', 'ico big')}<h2>No se pudo abrir el flujograma</h2><p>${esc(e instanceof ApiError ? e.message : 'El archivo no se pudo interpretar: ' + e.message + '.')}</p>
        <div class="actions" style="justify-content:center"><button class="btn btn-primary" data-act="reintentar">${ic('refresh')}Reintentar</button><a class="btn" href="#/c/${f.padre}">Volver a la carpeta</a></div></div>`);
      return;
    }
    if (n !== aperturaN) return;
  }
  estadoVisor('');
  const sel = $('#vDiagrama');
  sel.hidden = modelos.length < 2;
  sel.innerHTML = modelos.map((m, i) => `<option value="${i}">${esc(m.diagramName || 'Diagrama ' + (i + 1))}</option>`).join('');
  sel.onchange = () => Visor.abrir(modelos[+sel.value], {vista: Visor.vistaActual(), admin: Sesion.admin, mod: f.mod});
  Visor.onVista = v => { const h = `#/f/${f.id}/${v}`; if (location.hash !== h) history.replaceState(null, '', h); };
  Visor.abrir(modelos[0], {vista: VISTAS.includes(vista) ? vista : 'resumen', admin: Sesion.admin, mod: f.mod});
  enfocarTitulo('#vTitulo');
}

/* ------------------------------ clics generales ------------------------------ */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act],[data-menu]');
  if (!t || $('#vApp').hidden) return;
  if (t.dataset.menu) { e.preventDefault(); e.stopPropagation(); return menuAbierto && menuAbierto.boton === t ? cerrarMenu() : menuItem(t.dataset.menu, t.dataset.id, t); }
  const act = t.dataset.act;
  const acciones = {
    'nueva-carpeta': nuevaCarpeta,
    'subir': () => $('#fileIn').click(),
    'renombrar': () => renombrar(t.dataset.tipo, t.dataset.id),
    'eliminar': () => eliminar(t.dataset.tipo, t.dataset.id),
    'descargar': () => descargar(t.dataset.id),
    'refrescar': () => refrescarArbol({forzar: true}),
    'salir': () => salir(),
    'reintentar': () => mostrarRuta(),
  };
  if (!acciones[act]) return;
  cerrarMenu();
  acciones[act]();
});

/* ------------------------------ ingreso y salida ------------------------------ */
function mostrarUsuario() {
  const u = Sesion.usuario;
  $('#uAvatar').textContent = iniciales(u.nombre);
  $('#uNombre').textContent = u.nombre;
  $('#uRol').textContent = u.rol === 'admin' ? 'Admin' : 'Lector';
  $('#uRol').className = 'role-chip' + (u.rol === 'admin' ? ' admin' : '');
  $('#userBtn').setAttribute('aria-label', `Cuenta de ${u.nombre} (${u.rol === 'admin' ? 'administrador' : 'lector'})`);
  $('#mNombre').textContent = u.nombre;
  $('#mDetalle').textContent = `Usuario «${u.usuario}» · ${u.rol === 'admin' ? 'Administrador: puede subir, renombrar y organizar' : 'Lector: puede ver los flujogramas'}`;
}
function mostrarLogin(mensaje = '', tipo = 'info') {
  pantalla('login');
  document.title = 'Ingresar · Visor de flujogramas · Fundación Visión';
  const m = $('#loginMsg');
  m.hidden = !mensaje;
  m.className = 'callout ' + tipo;
  m.textContent = mensaje;
  setTimeout(() => ($('#lUsuario').value ? $('#lClave') : $('#lUsuario')).focus(), 0);
}
function limpiarDatos() {
  D.crudo = null; D.raiz = null; D.carpetas = new Map(); D.archivos = new Map();
  cacheModelos.clear(); cacheBytes.clear();
  $('#vExplorar').innerHTML = '';
}
function sesionVencida(msg) {
  if (!Sesion.datos) return;
  Sesion.borrar();
  limpiarDatos();
  cerrarMenu();
  if ($('#dlg').open) $('#dlg').close();
  mostrarLogin(msg || 'Tu sesión venció. Ingresá de nuevo.', 'info');
}
function salir() {
  Sesion.borrar();
  limpiarDatos();
  $('#lClave').value = '';
  history.replaceState(null, '', location.pathname + location.search);
  mostrarLogin('Cerraste la sesión.', 'done');
}
$('#lVer').onclick = () => {
  const i = $('#lClave'), ver = i.type === 'password';
  i.type = ver ? 'text' : 'password';
  $('#lVer').setAttribute('aria-pressed', ver);
  $('#lVer').setAttribute('aria-label', ver ? 'Ocultar la contraseña' : 'Mostrar la contraseña');
};
$('#fLogin').onsubmit = async e => {
  e.preventDefault();
  const u = $('#lUsuario'), c = $('#lClave'), b = $('#lEntrar'), m = $('#loginMsg');
  if (b.getAttribute('aria-busy') === 'true') return;
  [u, c].forEach(x => x.removeAttribute('aria-invalid'));
  const falta = [!u.value.trim() && u, !c.value && c].filter(Boolean);
  if (falta.length) {
    falta.forEach(x => x.setAttribute('aria-invalid', 'true'));
    m.className = 'callout error'; m.hidden = false;
    m.textContent = falta.length === 2 ? 'Escribí tu usuario y tu contraseña.' : falta[0] === u ? 'Escribí tu usuario.' : 'Escribí tu contraseña.';
    falta[0].focus();
    return;
  }
  b.setAttribute('aria-busy', 'true');
  b.innerHTML = '<span class="spin"></span>Ingresando…';
  m.hidden = true;
  try {
    const recordar = $('#lRecordar').checked;
    const r = await api('login', {usuario: u.value.trim(), clave: c.value, recordar});
    Sesion.guardar({token: r.token, exp: r.exp, usuario: r.usuario}, recordar);
    c.value = '';
    indexar(r.arbol);
    mostrarUsuario();
    mostrarRuta();
  } catch (err) {
    m.className = 'callout error'; m.hidden = false;
    m.textContent = err.code === 'CONFIG' ? 'El servicio de datos no está bien configurado: ' + err.message : err.message;
    if (err.code === 'AUTH') { c.setAttribute('aria-invalid', 'true'); c.select(); c.focus(); }
  } finally {
    b.removeAttribute('aria-busy');
    b.textContent = 'Ingresar';
  }
};

/* ------------------------------ inicio ------------------------------ */
function esqueleto() {
  pantalla('explorar');
  $('#vExplorar').innerHTML = `<div class="sk sk-line" style="width:120px"></div><div class="sk" style="height:38px;width:280px;margin:10px 0 28px"></div>
    <div class="grid">${'<div class="sk sk-card"></div>'.repeat(6)}</div><span class="sr-only" role="status">Cargando…</span>`;
}
async function iniciar() {
  if (!CFG.apiUrl) return pantalla('sinconfig');
  if (!Sesion.cargar()) return mostrarLogin();
  mostrarUsuario();
  esqueleto();
  try {
    const r = await api('inicio');
    Sesion.datos.usuario = r.usuario;
    mostrarUsuario();
    indexar(r.arbol);
    mostrarRuta();
  } catch (e) {
    if (e.code === 'AUTH') return;
    $('#vExplorar').innerHTML = `<div class="empty-state" style="margin-top:24px">${ic('alert', 'ico big')}<h1 style="font-size:22px;margin:0 0 6px;color:var(--tinta)">No se pudieron cargar los flujogramas</h1><p>${esc(e.message)}</p>
      <button class="btn btn-primary" id="reintentarInicio">${ic('refresh')}Reintentar</button></div>`;
    $('#reintentarInicio').onclick = iniciar;
  }
}
/* Si la pestaña estuvo inactiva un buen rato, la lista se actualiza sola. */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Sesion.datos && D.raiz && Date.now() - D.recibido > 10 * 60 * 1000 && !subida && !$('#dlg').open) refrescarArbol({silencioso: true});
});
iniciar();
