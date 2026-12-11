/**
 * Simulador local del servicio de Google Apps Script (solo para desarrollo y pruebas).
 *
 * Ejecuta apps-script/Code.gs tal cual, reemplazando DriveApp, SpreadsheetApp, CacheService,
 * etc. por equivalentes que trabajan sobre una carpeta del disco, y sirve el sitio de web/.
 *
 *   node dev/simulador.mjs --carpeta <carpeta raíz de prueba> [--puerto 8787] [--demora 0]
 *
 * Una planilla de Google se simula con un archivo «nombre.gsheet.json» (matriz de filas).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(AQUI, '..');
const WEB = path.join(REPO, 'web');
const RAIZ = path.resolve(arg('carpeta', ''));
const PUERTO = Number(arg('puerto', 8787));
const DEMORA = Number(arg('demora', 0));
const ESTADO = path.resolve(arg('estado', path.join(RAIZ, '..', '.simulador')));
if (!arg('carpeta') || !fs.existsSync(RAIZ)) { console.error('Indicá --carpeta <carpeta raíz de prueba>'); process.exit(1); }
const PAPELERA = path.join(ESTADO, 'papelera');
const MI_UNIDAD = path.join(ESTADO, 'mi-unidad');
fs.mkdirSync(PAPELERA, {recursive: true});
fs.mkdirSync(MI_UNIDAD, {recursive: true});

/* ---------------- bytes ---------------- */
const firmados = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));
const aBuffer = x => Buffer.isBuffer(x) ? x : typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(Array.from(x, b => b & 255));

class Blob_ {
  constructor(buf, tipo, nombre) { this._buf = buf; this._tipo = tipo || null; this._nombre = nombre || null; }
  getBytes() { return firmados(this._buf); }
  getDataAsString() { return this._buf.toString('utf8'); }
  getContentType() { return this._tipo; }
  setContentType(t) { this._tipo = t; return this; }
  getName() { return this._nombre; }
  setName(n) { this._nombre = n; return this; }
}

function unzip(u8) {
  let e = -1;
  for (let i = u8.length - 22; i >= 0; i--) if (u8.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Invalid zip');
  const n = u8.readUInt16LE(e + 10);
  let p = u8.readUInt32LE(e + 16);
  const out = [];
  for (let k = 0; k < n; k++) {
    const metodo = u8.readUInt16LE(p + 10), csize = u8.readUInt32LE(p + 20);
    const nl = u8.readUInt16LE(p + 28), xl = u8.readUInt16LE(p + 30), cl = u8.readUInt16LE(p + 32), off = u8.readUInt32LE(p + 42);
    const nombre = u8.subarray(p + 46, p + 46 + nl).toString('utf8');
    const ini = off + 30 + u8.readUInt16LE(off + 26) + u8.readUInt16LE(off + 28);
    const datos = u8.subarray(ini, ini + csize);
    if (!nombre.endsWith('/')) out.push([nombre, metodo === 8 ? zlib.inflateRawSync(datos) : Buffer.from(datos)]);
    p += 46 + nl + xl + cl;
  }
  return out;
}

const Utilities = {
  Charset: {UTF_8: 'UTF-8', US_ASCII: 'US-ASCII'},
  DigestAlgorithm: {SHA_256: 'sha256', SHA_1: 'sha1', MD5: 'md5'},
  computeHmacSha256Signature: (v, k) => firmados(crypto.createHmac('sha256', aBuffer(k)).update(aBuffer(v)).digest()),
  computeDigest: (alg, v) => firmados(crypto.createHash(alg).update(aBuffer(v)).digest()),
  base64Encode: d => aBuffer(d).toString('base64'),
  base64EncodeWebSafe: d => aBuffer(d).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
  base64Decode: s => { if (/[^A-Za-z0-9+/=\s]/.test(s)) throw new Error('Could not decode string.'); return firmados(Buffer.from(s, 'base64')); },
  base64DecodeWebSafe: s => { if (/[^A-Za-z0-9\-_=\s]/.test(s)) throw new Error('Could not decode string.'); return firmados(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')); },
  newBlob: (d, t, n) => new Blob_(aBuffer(d), t, n),
  unzip: b => unzip(b._buf).map(([n, buf]) => new Blob_(buf, null, n)),
  getUuid: () => crypto.randomUUID(),
  sleep: () => {},
  parseCsv: s => s.split(/\r?\n/).filter(Boolean).map(l => l.split(',')),
};

/* ---------------- Drive sobre el disco ---------------- */
const MIME_HOJA = 'application/vnd.google-apps.spreadsheet', MIME_CARPETA = 'application/vnd.google-apps.folder';
const porId = new Map(), porRuta = new Map();
function idDe(ruta) {
  let id = porRuta.get(ruta);
  if (!id) {
    id = '1' + crypto.createHash('sha1').update(path.relative(path.dirname(RAIZ), ruta)).digest('base64url').slice(0, 32);
    porRuta.set(ruta, id); porId.set(id, ruta);
  }
  return id;
}
function reubicar(vieja, nueva) {
  for (const [ruta, id] of [...porRuta]) {
    if (ruta === vieja || ruta.startsWith(vieja + path.sep)) {
      const r = nueva + ruta.slice(vieja.length);
      porRuta.delete(ruta); porRuta.set(r, id); porId.set(id, r);
    }
  }
}
const iterador = lista => { let i = 0; return {hasNext: () => i < lista.length, next: () => lista[i++]}; };
const esHoja = r => r.endsWith('.gsheet.json');
function mimeDe(r) {
  if (esHoja(r)) return MIME_HOJA;
  const ext = path.extname(r).toLowerCase();
  return {'.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv', '.bpmn': 'application/xml', '.xpdl': 'application/xml', '.xml': 'application/xml', '.pdf': 'application/pdf'}[ext] || 'application/octet-stream';
}
function moverAPapelera(ruta) {
  const destino = path.join(PAPELERA, Date.now() + '-' + path.basename(ruta));
  fs.renameSync(ruta, destino);
  reubicar(ruta, destino);
}
class Item {
  constructor(ruta) { this._id = idDe(ruta); }
  get _ruta() { return porId.get(this._id); }
  getId() { return this._id; }
  getLastUpdated() { return new Date(fs.statSync(this._ruta).mtimeMs); }
  isTrashed() { return this._ruta.startsWith(PAPELERA); }
  setTrashed(v) { if (v && !this.isTrashed()) moverAPapelera(this._ruta); return this; }
  getParents() { const p = path.dirname(this._ruta); return iterador(this._ruta === RAIZ ? [] : [new Carpeta(p)]); }
  moveTo(carpeta) { const nueva = path.join(carpeta._ruta, path.basename(this._ruta)); fs.renameSync(this._ruta, nueva); reubicar(this._ruta, nueva); return this; }
}
class Carpeta extends Item {
  getName() { return path.basename(this._ruta); }
  setName(n) { const nueva = path.join(path.dirname(this._ruta), n); fs.renameSync(this._ruta, nueva); reubicar(this._ruta, nueva); return this; }
  getMimeType() { return MIME_CARPETA; }
  _hijos(dirs) {
    return fs.readdirSync(this._ruta, {withFileTypes: true}).filter(d => d.isDirectory() === dirs)
      .map(d => dirs ? new Carpeta(path.join(this._ruta, d.name)) : new Archivo(path.join(this._ruta, d.name)));
  }
  getFolders() { return iterador(this._hijos(true)); }
  getFiles() { return iterador(this._hijos(false)); }
  searchFolders() { return this.getFolders(); }
  searchFiles() { return this.getFiles(); }
  createFolder(n) { const r = path.join(this._ruta, n); fs.mkdirSync(r); return new Carpeta(r); }
  createFile(blob) { const r = path.join(this._ruta, blob.getName()); fs.writeFileSync(r, blob._buf); return new Archivo(r); }
}
class Archivo extends Item {
  getName() { return path.basename(this._ruta).replace(/\.gsheet\.json$/, ''); }
  setName(n) { const nueva = path.join(path.dirname(this._ruta), n + (esHoja(this._ruta) ? '.gsheet.json' : '')); fs.renameSync(this._ruta, nueva); reubicar(this._ruta, nueva); return this; }
  getMimeType() { return mimeDe(this._ruta); }
  getSize() { return esHoja(this._ruta) ? 0 : fs.statSync(this._ruta).size; }
  getBlob() { return new Blob_(fs.readFileSync(this._ruta), this.getMimeType(), this.getName()); }
}
const noEncontrado = () => new Error('Unexpected error while getting the method or property getFolderById on object DriveApp.');
const DriveApp = {
  getFolderById(id) { const r = porId.get(id) || (id === idDe(RAIZ) ? RAIZ : null); if (!r || !fs.existsSync(r) || !fs.statSync(r).isDirectory()) throw noEncontrado(); return new Carpeta(r); },
  getFileById(id) { const r = porId.get(id); if (!r || !fs.existsSync(r) || fs.statSync(r).isDirectory()) throw noEncontrado(); return new Archivo(r); },
};
idDe(RAIZ);

const SpreadsheetApp = {
  openById(id) {
    const r = porId.get(id);
    const filas = () => JSON.parse(fs.readFileSync(porId.get(id), 'utf8'));
    const guardar = f => fs.writeFileSync(porId.get(id), JSON.stringify(f, null, 1));
    const hoja = {
      getDataRange: () => ({getDisplayValues: () => filas().map(f => f.map(v => (v == null ? '' : String(v))))}),
      getRange: (fila, col, nf = 1, nc = 1) => ({
        setValue(v) { const f = filas(); while (f.length < fila) f.push([]); f[fila - 1][col - 1] = String(v); guardar(f); return this; },
        setValues(vals) { const f = filas(); vals.forEach((v, i) => { while (f.length < fila + i) f.push([]); v.forEach((x, j) => { f[fila - 1 + i][col - 1 + j] = String(x); }); }); guardar(f); return this; },
        setFontWeight() { return this; },
      }),
      setFrozenRows() {},
      getName: () => 'Hoja 1',
    };
    if (!r) throw noEncontrado();
    return {getSheets: () => [hoja], getId: () => id};
  },
  create(nombre) { const r = path.join(MI_UNIDAD, nombre + '.gsheet.json'); fs.writeFileSync(r, '[]'); return SpreadsheetApp.openById(idDe(r)); },
  flush() {},
};

/* ---------------- caché, propiedades y demás ---------------- */
const memoria = new Map();
const cache = {
  get(k) { const x = memoria.get(k); if (!x || x.exp < Date.now()) { memoria.delete(k); return null; } return x.v; },
  put(k, v, seg = 600) { if (Buffer.byteLength(String(v)) > 100 * 1024) throw new Error('Argument too large: value'); memoria.set(k, {v: String(v), exp: Date.now() + Math.min(seg, 21600) * 1000}); },
  putAll(o, seg) { for (const k in o) cache.put(k, o[k], seg); },
  getAll(ks) { const o = {}; for (const k of ks) { const v = cache.get(k); if (v != null) o[k] = v; } return o; },
  remove(k) { memoria.delete(k); },
  removeAll(ks) { ks.forEach(k => memoria.delete(k)); },
};
const archivoProps = path.join(ESTADO, 'propiedades.json');
const props = fs.existsSync(archivoProps) ? JSON.parse(fs.readFileSync(archivoProps, 'utf8')) : {};
if (!props.CARPETA_ID || arg('reiniciar-id')) props.CARPETA_ID = 'https://drive.google.com/drive/folders/' + idDe(RAIZ) + '?usp=sharing';
const guardarProps = () => fs.writeFileSync(archivoProps, JSON.stringify(props, null, 1));
guardarProps();
const propiedades = {
  getProperty: k => (k in props ? props[k] : null),
  setProperty(k, v) { props[k] = String(v); guardarProps(); return this; },
  deleteProperty(k) { delete props[k]; guardarProps(); return this; },
  getProperties: () => ({...props}),
};

const contexto = vm.createContext({
  Utilities, DriveApp, SpreadsheetApp, console, Logger: {log: console.log},
  MimeType: {GOOGLE_SHEETS: MIME_HOJA, FOLDER: MIME_CARPETA},
  CacheService: {getScriptCache: () => cache},
  PropertiesService: {getScriptProperties: () => propiedades},
  ScriptApp: {getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({timeBased: () => ({everyMinutes: () => ({create() {}})})})},
  LockService: {getScriptLock: () => ({tryLock: () => true, waitLock() {}, releaseLock() {}, hasLock: () => true})},
  ContentService: {MimeType: {JSON: 'application/json'}, createTextOutput: s => ({setMimeType() { return this; }, getContent: () => s})},
});
vm.runInContext(fs.readFileSync(path.join(REPO, 'apps-script', 'Code.gs'), 'utf8'), contexto, {filename: 'Code.gs'});
const ejecutar = codigo => vm.runInContext('configMemo_ = null; ' + codigo, contexto);

/* ---------------- servidor HTTP ---------------- */
const TIPOS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'};
const espera = ms => new Promise(r => setTimeout(r, ms));
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'OPTIONS') { res.writeHead(405); return res.end(); }
      let cuerpo = '';
      for await (const c of req) cuerpo += c;
      if (DEMORA) await espera(DEMORA);
      contexto.__e = {postData: {contents: cuerpo}};
      const salida = req.method === 'POST' ? ejecutar('doPost(__e).getContent()') : ejecutar('doGet().getContent()');
      res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8'});
      return res.end(salida);
    }
    if (url.pathname === '/__ejecutar') {
      const fn = url.searchParams.get('fn');
      if (!['configurar', 'limpiarCache', 'cerrarTodasLasSesiones'].includes(fn)) { res.writeHead(400); return res.end('función no permitida'); }
      ejecutar(fn + '()');
      res.writeHead(200); return res.end('ok');
    }
    if (url.pathname === '/__cache') { memoria.clear(); res.writeHead(200); return res.end('ok'); }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const archivo = path.join(WEB, rel);
    if (!archivo.startsWith(WEB) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) { res.writeHead(404); return res.end('no encontrado'); }
    let datos = fs.readFileSync(archivo);
    if (rel === '/config.js') datos = Buffer.from(datos.toString('utf8').replace(/apiUrl:\s*'[^']*'/, `apiUrl: 'http://localhost:${PUERTO}/api'`));
    res.writeHead(200, {'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    res.end(datos);
  } catch (err) {
    console.error(err);
    res.writeHead(500); res.end(String(err));
  }
}).listen(PUERTO, () => console.log(`Simulador listo: http://localhost:${PUERTO}/  (carpeta: ${RAIZ})`));
