/**
 * =====================================================================
 *  Visor de flujogramas · servicio de datos (Google Apps Script)
 * =====================================================================
 *  Es el ÚNICO componente que puede leer la carpeta de Drive. El sitio
 *  publicado en GitHub no tiene datos: le pide todo a este servicio, que
 *  exige usuario y contraseña (planilla config/usuarios) en cada pedido.
 *
 *  Seguridad:
 *  - La carpeta de Drive NO se comparte con nadie: el servicio se ejecuta
 *    con la cuenta de quien lo implementa.
 *  - El navegador nunca recibe IDs de Drive: recibe identificadores
 *    opacos (firmados) que solo este servicio sabe traducir.
 *  - Solo se entregan archivos que están dentro de la carpeta raíz, fuera
 *    de «config», y con extensión de flujograma.
 *  - Las acciones de administración se validan aquí, no en el navegador.
 *
 *  Configuración (Configuración del proyecto → Propiedades del script):
 *    CARPETA_ID  ID o enlace de la carpeta raíz de flujogramas (obligatorio)
 *  Las demás propiedades (SECRETO, SECRETO_IDS) se generan solas.
 *  Después de pegar el código, ejecutá una vez la función «configurar».
 * =====================================================================
 */

const VERSION = '1.0.0';
const EXT_PERMITIDAS = ['bpm', 'bpmn', 'xpdl'];
const CARPETA_CONFIG = 'config';
const ARCHIVO_USUARIOS = 'usuarios';
const SESION_HORAS = 12;          // duración de una sesión normal
const SESION_RECORDAR_DIAS = 30;  // con «Mantener la sesión iniciada»
const MAX_INTENTOS = 5;           // intentos fallidos antes de bloquear
const BLOQUEO_MINUTOS = 15;
const CACHE_ARBOL_SEG = 1800;     // el árbol de carpetas se guarda 30 min (lo renueva la tarea automática)
const TAREA_MINUTOS = 10;         // cada cuánto se relee la carpeta en segundo plano
const CACHE_USUARIOS_SEG = 60;    // cambios en la planilla de usuarios se aplican en ≤ 1 min
const MAX_ARCHIVO_MB = 20;
const ITERACIONES_CLAVE = 400;
const PREFIJO_HASH = '$fv1$';

/* ============================== entrada ============================== */

function doGet() {
  return json_({ok: true, servicio: 'visor-flujogramas', version: VERSION});
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!req || typeof req !== 'object' || Array.isArray(req)) throw new Error();
  } catch (err) {
    return json_({ok: false, code: 'BAD_REQUEST', error: 'Solicitud inválida.'});
  }
  try {
    return json_(Object.assign({ok: true}, despachar_(req)));
  } catch (err) {
    if (err && err.code) return json_({ok: false, code: err.code, error: err.message});
    console.error('Error interno en «' + req.accion + '»: ' + (err && err.stack || err));
    return json_({ok: false, code: 'SERVER', error: 'Error interno del servicio. Intentá de nuevo en unos minutos.'});
  }
}

const ACCIONES_ = {
  login: {publica: true, fn: accLogin_},
  inicio: {fn: accInicio_},
  arbol: {fn: accArbol_},
  archivo: {fn: accArchivo_},
  crearCarpeta: {admin: true, fn: accCrearCarpeta_},
  subir: {admin: true, fn: accSubir_},
  renombrar: {admin: true, fn: accRenombrar_},
  eliminar: {admin: true, fn: accEliminar_},
};

function despachar_(req) {
  const nombre = String(req.accion || '');
  if (!Object.prototype.hasOwnProperty.call(ACCIONES_, nombre)) throw error_('BAD_REQUEST', 'Acción desconocida.');
  const acc = ACCIONES_[nombre];
  if (acc.publica) return acc.fn(req);
  const usuario = verificarToken_(req.token);
  if (acc.admin && usuario.rol !== 'admin') throw error_('FORBIDDEN', 'Esta acción es solo para administradores.');
  return acc.fn(req, usuario);
}

function error_(code, mensaje) {
  const e = new Error(mensaje);
  e.code = code;
  return e;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ============================== acciones ============================== */

function accLogin_(req) {
  const usuario = String(req.usuario || '').normalize('NFC').trim().toLowerCase();
  const clave = String(req.clave || '');
  if (!usuario || !clave) throw error_('AUTH', 'Ingresá tu usuario y tu contraseña.');
  if (usuario.length > 200 || clave.length > 200) throw error_('AUTH', 'Usuario o contraseña incorrectos.');

  const cache = CacheService.getScriptCache();
  const claveIntentos = 'intentos:' + resumen_(usuario);
  const intentos = Number(cache.get(claveIntentos) || 0);
  if (intentos >= MAX_INTENTOS) {
    throw error_('LOCKED', 'Hubo demasiados intentos fallidos con este usuario. Esperá ' + BLOQUEO_MINUTOS + ' minutos e intentá de nuevo.');
  }

  const datos = usuarios_();
  const u = datos.lista.find(x => x.usuario === usuario);
  if (!u || !verificarClave_(clave, u.clave)) {
    cache.put(claveIntentos, String(intentos + 1), BLOQUEO_MINUTOS * 60);
    Utilities.sleep(300 + Math.floor(Math.random() * 500));
    const quedan = MAX_INTENTOS - intentos - 1;
    throw error_('AUTH', 'Usuario o contraseña incorrectos.' + (quedan > 0 && quedan <= 2 ? ' Te ' + (quedan === 1 ? 'queda 1 intento' : 'quedan ' + quedan + ' intentos') + ' antes de un bloqueo temporal.' : ''));
  }
  cache.remove(claveIntentos);
  if (!u.activo) throw error_('AUTH', 'Tu usuario está deshabilitado. Consultá con un administrador.');

  /* Si la contraseña estaba escrita tal cual en la planilla, se reemplaza por su versión cifrada. */
  let guardada = u.clave;
  if (!esHash_(guardada) && datos.editable) {
    try {
      const nueva = hashClave_(clave);
      guardarClave_(datos, u, nueva);
      guardada = nueva;
      cache.remove('usuarios');
    } catch (err) {
      console.warn('No se pudo cifrar la contraseña de «' + u.usuario + '» en la planilla: ' + err);
    }
  }

  const duracion = req.recordar ? SESION_RECORDAR_DIAS * 86400 : SESION_HORAS * 3600;
  const exp = Math.floor(Date.now() / 1000) + duracion;
  const token = firmarToken_({u: u.usuario, h: huella_(guardada), exp: exp});
  const sesion = {usuario: u.usuario, nombre: u.nombre, rol: u.rol};
  return {token: token, exp: exp, usuario: sesion, arbol: vistaArbol_(arbol_(false), sesion)};
}

function accInicio_(req, usuario) {
  return {usuario: usuario, arbol: vistaArbol_(arbol_(false), usuario)};
}

function accArbol_(req, usuario) {
  let forzar = false;
  if (req.forzar) {
    /* Para no sobrecargar Drive: se relee como mucho cada 15 segundos. */
    const cache = CacheService.getScriptCache();
    if (!cache.get('arbol-reciente')) { forzar = true; cache.put('arbol-reciente', '1', 15); }
  }
  return {arbol: vistaArbol_(arbol_(forzar), usuario)};
}

function accArchivo_(req, usuario) {
  const item = resolver_(req.id, usuario, 'archivo');
  const f = DriveApp.getFileById(item.d);
  if (f.isTrashed()) throw error_('NOT_FOUND', 'El archivo ya no existe.');
  if (f.getSize() > MAX_ARCHIVO_MB * 1048576) throw error_('TOO_LARGE', 'El archivo es demasiado grande para mostrarlo.');
  return {archivo: {id: item.id, nombre: f.getName(), mod: f.getLastUpdated().getTime(), tam: f.getSize(),
    datos: Utilities.base64Encode(f.getBlob().getBytes())}};
}

function accCrearCarpeta_(req, usuario) {
  return conBloqueo_(() => {
    const arbol = arbol_(false);
    const padre = resolver_(req.padre, usuario, 'carpeta', arbol);
    const nombre = validarNombre_(req.nombre, 'carpeta');
    if (padre.raiz && normal_(nombre) === CARPETA_CONFIG) throw error_('BAD_REQUEST', 'Ese nombre está reservado para la configuración.');
    if (hermanoConNombre_(arbol, padre.id, nombre)) throw error_('EXISTS', 'Ya hay un elemento con ese nombre en esta carpeta.');
    const nueva = DriveApp.getFolderById(padre.d).createFolder(nombre);
    const item = {id: idPublico_(nueva.getId()), d: nueva.getId(), nombre: nombre, padre: padre.id, mod: Date.now()};
    arbol.carpetas.push(item);
    guardarArbol_(arbol);
    return {carpeta: itemPublico_(item, arbol)};
  });
}

function accSubir_(req, usuario) {
  return conBloqueo_(() => {
    const arbol = arbol_(false);
    const padre = resolver_(req.padre, usuario, 'carpeta', arbol);
    const nombre = validarNombre_(req.nombre, 'archivo');
    const ext = extension_(nombre);
    if (EXT_PERMITIDAS.indexOf(ext) < 0) throw error_('BAD_REQUEST', 'Solo se pueden subir archivos ' + EXT_PERMITIDAS.map(x => '.' + x).join(', ') + '.');
    let bytes;
    try { bytes = Utilities.base64Decode(String(req.datos || '')); } catch (err) { throw error_('BAD_REQUEST', 'El contenido del archivo llegó dañado.'); }
    if (!bytes.length) throw error_('BAD_REQUEST', 'El archivo está vacío.');
    if (bytes.length > MAX_ARCHIVO_MB * 1048576) throw error_('TOO_LARGE', 'El archivo supera los ' + MAX_ARCHIVO_MB + ' MB.');
    const esZip = (bytes[0] & 255) === 0x50 && (bytes[1] & 255) === 0x4b;
    if (ext === 'bpm' && !esZip) throw error_('BAD_REQUEST', 'El archivo no parece un .bpm de Bizagi.');

    const existente = hermanoConNombre_(arbol, padre.id, nombre);
    if (existente && (!req.reemplazar || existente.tipo !== 'archivo')) {
      throw error_('EXISTS', 'Ya hay un elemento llamado «' + nombre + '» en esta carpeta.');
    }
    if (existente) {
      DriveApp.getFileById(existente.item.d).setTrashed(true);
      arbol.archivos = arbol.archivos.filter(a => a.id !== existente.item.id);
    }
    const mime = ext === 'bpm' ? 'application/octet-stream' : 'application/xml';
    const f = DriveApp.getFolderById(padre.d).createFile(Utilities.newBlob(bytes, mime, nombre));
    const item = {id: idPublico_(f.getId()), d: f.getId(), nombre: nombre, padre: padre.id, mod: Date.now(), tam: bytes.length, ext: ext};
    arbol.archivos.push(item);
    guardarArbol_(arbol);
    return {archivo: itemPublico_(item, arbol), reemplazado: existente ? existente.item.id : null};
  });
}

function accRenombrar_(req, usuario) {
  return conBloqueo_(() => {
    const arbol = arbol_(false);
    const item = resolver_(req.id, usuario, 'cualquiera', arbol);
    if (item.raiz) throw error_('BAD_REQUEST', 'La carpeta principal no se puede renombrar desde aquí.');
    let nombre = validarNombre_(req.nombre, item.tipo);
    if (item.tipo === 'archivo') {
      const ext = extension_(nombre);
      if (EXT_PERMITIDAS.indexOf(ext) < 0) nombre += '.' + item.ext;
      if (extension_(nombre) !== item.ext) throw error_('BAD_REQUEST', 'No se puede cambiar el tipo del archivo.');
    } else if (item.padre === arbol.raiz.id && normal_(nombre) === CARPETA_CONFIG) {
      throw error_('BAD_REQUEST', 'Ese nombre está reservado para la configuración.');
    }
    const otro = hermanoConNombre_(arbol, item.padre, nombre);
    if (otro && otro.item.id !== item.id) throw error_('EXISTS', 'Ya hay un elemento con ese nombre en esta carpeta.');
    (item.tipo === 'archivo' ? DriveApp.getFileById(item.d) : DriveApp.getFolderById(item.d)).setName(nombre);
    const lista = item.tipo === 'archivo' ? arbol.archivos : arbol.carpetas;
    const guardado = lista.find(x => x.id === item.id);
    guardado.nombre = nombre;
    guardado.mod = Date.now();
    guardarArbol_(arbol);
    return {item: itemPublico_(guardado, arbol), tipo: item.tipo};
  });
}

function accEliminar_(req, usuario) {
  return conBloqueo_(() => {
    const arbol = arbol_(false);
    const item = resolver_(req.id, usuario, 'cualquiera', arbol);
    if (item.raiz) throw error_('BAD_REQUEST', 'La carpeta principal no se puede eliminar.');
    /* Va a la papelera de Drive: se puede recuperar durante 30 días. */
    (item.tipo === 'archivo' ? DriveApp.getFileById(item.d) : DriveApp.getFolderById(item.d)).setTrashed(true);
    if (item.tipo === 'archivo') {
      arbol.archivos = arbol.archivos.filter(a => a.id !== item.id);
    } else {
      const fuera = new Set([item.id]);
      let cambio = true;
      while (cambio) {
        cambio = false;
        for (const c of arbol.carpetas) if (!fuera.has(c.id) && fuera.has(c.padre)) { fuera.add(c.id); cambio = true; }
      }
      arbol.carpetas = arbol.carpetas.filter(c => !fuera.has(c.id));
      arbol.archivos = arbol.archivos.filter(a => !fuera.has(a.padre));
    }
    guardarArbol_(arbol);
    return {eliminado: item.id};
  });
}

/* ============================== árbol de carpetas ============================== */

function carpetaRaiz_() {
  const id = config_().carpetaId;
  try {
    return DriveApp.getFolderById(id);
  } catch (err) {
    throw error_('CONFIG', 'El servicio no puede abrir la carpeta configurada en CARPETA_ID.');
  }
}

/** Árbol completo (con IDs de Drive): solo vive en este servidor y en su caché. */
function arbol_(forzar) {
  if (!forzar) {
    const c = cacheLeerGrande_('arbol');
    if (c) return JSON.parse(c);
  }
  const raiz = carpetaRaiz_();
  const raizId = idPublico_(raiz.getId());
  const carpetas = [], archivos = [];
  const recorrer = (carpeta, padreId, nivel) => {
    if (nivel > 30) return;
    const it = carpeta.searchFolders('trashed = false');
    while (it.hasNext()) {
      const f = it.next(), nombre = f.getName();
      if (nivel === 0 && normal_(nombre) === CARPETA_CONFIG) continue;
      const id = idPublico_(f.getId());
      carpetas.push({id: id, d: f.getId(), nombre: nombre, padre: padreId, mod: f.getLastUpdated().getTime()});
      recorrer(f, id, nivel + 1);
    }
    const fi = carpeta.searchFiles('trashed = false');
    while (fi.hasNext()) {
      const a = fi.next(), nombre = a.getName(), ext = extension_(nombre);
      if (EXT_PERMITIDAS.indexOf(ext) < 0) continue;
      archivos.push({id: idPublico_(a.getId()), d: a.getId(), nombre: nombre, padre: padreId, mod: a.getLastUpdated().getTime(), tam: a.getSize(), ext: ext});
    }
  };
  recorrer(raiz, raizId, 0);
  const arbol = {raiz: {id: raizId, d: raiz.getId(), nombre: raiz.getName()}, carpetas: carpetas, archivos: archivos, generado: Date.now()};
  guardarArbol_(arbol);
  return arbol;
}

function guardarArbol_(arbol) {
  cacheGuardarGrande_('arbol', JSON.stringify(arbol), CACHE_ARBOL_SEG);
}

/** Un elemento es «privado» si su nombre, o el de alguna carpeta que lo contiene, empieza con «_». */
function privados_(arbol) {
  const porId = {};
  arbol.carpetas.forEach(c => { porId[c.id] = c; });
  const memo = {};
  const carpetaPrivada = id => {
    if (id in memo) return memo[id];
    const c = porId[id];
    memo[id] = false;
    memo[id] = !!c && (c.nombre.charAt(0) === '_' || carpetaPrivada(c.padre));
    return memo[id];
  };
  return item => item.nombre.charAt(0) === '_' || carpetaPrivada(item.padre);
}

function itemPublico_(x, arbol) {
  const o = {id: x.id, nombre: x.nombre, padre: x.padre, mod: x.mod};
  if (x.ext) { o.tam = x.tam; o.ext = x.ext; }
  if (privados_(arbol)(x)) o.priv = true;
  return o;
}

/** Lo que recibe el navegador: sin IDs de Drive y, para lectores, sin elementos privados. */
function vistaArbol_(arbol, usuario) {
  const esPriv = privados_(arbol), admin = usuario.rol === 'admin';
  const mapa = lista => lista.filter(x => admin || !esPriv(x)).map(x => {
    const o = {id: x.id, nombre: x.nombre, padre: x.padre, mod: x.mod};
    if (x.ext) { o.tam = x.tam; o.ext = x.ext; }
    if (admin && esPriv(x)) o.priv = true;
    return o;
  });
  return {raiz: {id: arbol.raiz.id, nombre: arbol.raiz.nombre}, carpetas: mapa(arbol.carpetas), archivos: mapa(arbol.archivos), generado: arbol.generado};
}

/**
 * Traduce un identificador opaco a su elemento. Solo funciona con elementos del árbol
 * (dentro de la carpeta raíz y fuera de «config»), así que no permite leer nada más de Drive.
 */
function resolver_(idPub, usuario, tipo, arbolDado) {
  idPub = String(idPub || '');
  if (!/^[\w-]{10,40}$/.test(idPub)) throw error_('NOT_FOUND', 'No se encontró el elemento.');
  const buscar = arbol => {
    if (arbol.raiz.id === idPub) return {id: arbol.raiz.id, d: arbol.raiz.d, nombre: arbol.raiz.nombre, tipo: 'carpeta', raiz: true};
    const c = arbol.carpetas.find(x => x.id === idPub);
    if (c) return Object.assign({tipo: 'carpeta'}, c);
    const a = arbol.archivos.find(x => x.id === idPub);
    if (a) return Object.assign({tipo: 'archivo'}, a);
    return null;
  };
  let arbol = arbolDado || arbol_(false);
  let item = buscar(arbol);
  if (!item && !arbolDado) {
    /* Puede ser un archivo recién agregado en Drive: se relee el árbol (como mucho cada 20 s). */
    const cache = CacheService.getScriptCache();
    if (!cache.get('arbol-releido')) {
      cache.put('arbol-releido', '1', 20);
      arbol = arbol_(true);
      item = buscar(arbol);
    }
  }
  if (!item) throw error_('NOT_FOUND', 'No se encontró el elemento. Puede que lo hayan movido o eliminado.');
  if (!item.raiz && usuario.rol !== 'admin' && privados_(arbol)(item)) throw error_('NOT_FOUND', 'No se encontró el elemento.');
  if (tipo !== 'cualquiera' && item.tipo !== tipo) throw error_('BAD_REQUEST', 'El elemento no es ' + (tipo === 'archivo' ? 'un archivo.' : 'una carpeta.'));
  return item;
}

function hermanoConNombre_(arbol, padreId, nombre) {
  const n = nombre.toLowerCase();
  const c = arbol.carpetas.find(x => x.padre === padreId && x.nombre.toLowerCase() === n);
  if (c) return {tipo: 'carpeta', item: c};
  const a = arbol.archivos.find(x => x.padre === padreId && x.nombre.toLowerCase() === n);
  return a ? {tipo: 'archivo', item: a} : null;
}

function validarNombre_(nombre, tipo) {
  nombre = String(nombre || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!nombre) throw error_('BAD_REQUEST', 'Escribí un nombre.');
  if (nombre.length > 150) throw error_('BAD_REQUEST', 'El nombre es demasiado largo (máximo 150 caracteres).');
  if (/[\\/]/.test(nombre)) throw error_('BAD_REQUEST', 'El nombre no puede tener barras ( / o \\ ).');
  if (nombre === '.' || nombre === '..') throw error_('BAD_REQUEST', 'Nombre no válido.');
  return nombre;
}

function extension_(nombre) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(nombre));
  return m ? m[1].toLowerCase() : '';
}

/** Minúsculas, sin tildes ni espacios ni signos: para comparar nombres de columnas y carpetas. */
function normal_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function conBloqueo_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw error_('BUSY', 'El servicio está ocupado. Intentá de nuevo en unos segundos.');
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ============================== usuarios ============================== */

function usuarios_() {
  const cache = CacheService.getScriptCache();
  const c = cache.get('usuarios');
  if (c) return JSON.parse(c);
  const datos = leerUsuarios_();
  try { cache.put('usuarios', JSON.stringify(datos), CACHE_USUARIOS_SEG); } catch (err) { /* demasiado grande para la caché */ }
  return datos;
}

function buscarArchivoUsuarios_(raiz) {
  let cfg = null;
  const it = raiz.searchFolders('trashed = false');
  while (it.hasNext()) { const f = it.next(); if (normal_(f.getName()) === CARPETA_CONFIG) { cfg = f; break; } }
  if (!cfg) throw error_('CONFIG', 'No se encontró la carpeta «config» dentro de la carpeta de flujogramas.');
  const candidatos = [];
  const fi = cfg.searchFiles('trashed = false');
  while (fi.hasNext()) {
    const f = fi.next();
    if (normal_(f.getName().replace(/\.(xlsx|csv)$/i, '')) === ARCHIVO_USUARIOS) candidatos.push(f);
  }
  if (!candidatos.length) return {cfg: cfg, archivo: null};
  /* Si hay varios, se prefiere la hoja de cálculo de Google (permite cifrar las contraseñas). */
  candidatos.sort((a, b) => (b.getMimeType() === MimeType.GOOGLE_SHEETS) - (a.getMimeType() === MimeType.GOOGLE_SHEETS));
  return {cfg: cfg, archivo: candidatos[0]};
}

function leerUsuarios_() {
  const {archivo} = buscarArchivoUsuarios_(carpetaRaiz_());
  if (!archivo) throw error_('CONFIG', 'No se encontró la planilla «usuarios» dentro de la carpeta config.');
  const mime = archivo.getMimeType();
  let hojas, editable = false;
  if (mime === MimeType.GOOGLE_SHEETS) {
    hojas = SpreadsheetApp.openById(archivo.getId()).getSheets().map(h => ({nombre: h.getName(), filas: h.getDataRange().getDisplayValues()}));
    editable = true;
  } else if (/\.csv$/i.test(archivo.getName()) || mime === 'text/csv') {
    hojas = [{nombre: 'csv', filas: Utilities.parseCsv(archivo.getBlob().getDataAsString('UTF-8'))}];
  } else {
    hojas = leerXlsx_(archivo.getBlob());
  }
  /* Se usa la hoja llamada «usuarios» o, si no hay, la primera que tenga las columnas necesarias. */
  const orden = hojas.map((h, i) => i).sort((a, b) => (normal_(hojas[b].nombre) === ARCHIVO_USUARIOS) - (normal_(hojas[a].nombre) === ARCHIVO_USUARIOS) || a - b);
  for (const i of orden) {
    const datos = interpretarUsuarios_(hojas[i].filas);
    if (!datos) continue;
    datos.archivoId = archivo.getId();
    datos.hoja = i;
    datos.editable = editable;
    return datos;
  }
  throw error_('CONFIG', 'La planilla de usuarios necesita, en la primera fila, las columnas «usuario» y «contraseña».');
}

const COLUMNAS_ = {
  usuario: ['usuario', 'user', 'username', 'login', 'correo', 'email', 'mail'],
  clave: ['contrasena', 'contrasenia', 'clave', 'password', 'pass'],
  nombre: ['nombre', 'nombrecompleto', 'nombreyapellido', 'name'],
  rol: ['rol', 'role', 'perfil', 'tipo'],
  activo: ['activo', 'activa', 'habilitado', 'estado', 'active'],
};

function interpretarUsuarios_(filas) {
  let cab = -1, col = {};
  for (let i = 0; i < Math.min(filas.length, 10) && cab < 0; i++) {
    const c = {};
    filas[i].forEach((v, j) => {
      const n = normal_(v);
      for (const k in COLUMNAS_) if (!(k in c) && COLUMNAS_[k].indexOf(n) >= 0) c[k] = j;
    });
    if ('usuario' in c && 'clave' in c) { cab = i; col = c; }
  }
  if (cab < 0) return null;
  const lista = [], vistos = {};
  for (let i = cab + 1; i < filas.length; i++) {
    const f = filas[i], celda = k => (k in col && f[col[k]] != null ? String(f[col[k]]).trim() : '');
    const usuario = celda('usuario').normalize('NFC').toLowerCase();
    if (!usuario || vistos[usuario]) continue;
    vistos[usuario] = true;
    const rolTxt = normal_(celda('rol')), act = normal_(celda('activo'));
    lista.push({
      usuario: usuario,
      nombre: celda('nombre') || usuario,
      clave: celda('clave'),
      rol: /^(admin|administrador|administradora|adm|administracion)$/.test(rolTxt) ? 'admin' : 'lector',
      activo: !/^(no|n|false|falso|0|inactivo|inactiva|baja|deshabilitado|deshabilitada|bloqueado|bloqueada)$/.test(act),
      fila: i + 1,
      colClave: col.clave + 1,
    });
  }
  return {lista: lista};
}

function guardarClave_(datos, u, valor) {
  const hoja = SpreadsheetApp.openById(datos.archivoId).getSheets()[datos.hoja || 0];
  hoja.getRange(u.fila, u.colClave).setValue(valor);
  SpreadsheetApp.flush();
}

/** Lee las hojas de un .xlsx sin convertirlo (Drive guarda los .xlsx subidos tal cual), en el orden del libro. */
function leerXlsx_(blob) {
  const partes = {};
  Utilities.unzip(blob.setContentType('application/zip')).forEach(b => { partes[b.getName().replace(/^\/+/, '')] = b; });
  const texto = n => partes[n] ? partes[n].getDataAsString('UTF-8') : '';
  const ent = s => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
    const t = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"}[e.toLowerCase()];
    if (t) return t;
    return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  });
  const textoDe = xml => {
    let s = '';
    const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
    let m;
    xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    while ((m = re.exec(xml))) s += m[1] ? ent(m[1]) : '';
    return s;
  };
  const compartidos = [];
  const ss = texto('xl/sharedStrings.xml');
  const reSi = /<si>([\s\S]*?)<\/si>|<si\/>/g;
  let m;
  while ((m = reSi.exec(ss))) compartidos.push(m[1] ? textoDe(m[1]) : '');

  const libro = texto('xl/workbook.xml'), rels = texto('xl/_rels/workbook.xml.rels');
  const hojas = [];
  const reHoja = /<sheet\b[^>]*>/g;
  let h;
  while ((h = reHoja.exec(libro))) {
    const nombre = ent((/\bname="([^"]*)"/.exec(h[0]) || [])[1] || '');
    const rid = (/\br:id="([^"]+)"/.exec(h[0]) || [])[1];
    const rel = rid && new RegExp('<Relationship\\b[^>]*\\bId="' + rid + '"[^>]*>').exec(rels);
    const destino = rel && /\bTarget="([^"]+)"/.exec(rel[0]);
    if (destino) hojas.push({nombre: nombre, ruta: destino[1].charAt(0) === '/' ? destino[1].slice(1) : 'xl/' + destino[1]});
  }
  if (!hojas.length) hojas.push({nombre: '', ruta: 'xl/worksheets/sheet1.xml'});
  const leidas = hojas.map(x => ({nombre: x.nombre, filas: filasXlsx_(texto(x.ruta), compartidos, ent, textoDe)})).filter(x => x.filas.length);
  if (!leidas.length) throw error_('CONFIG', 'No se pudo leer la planilla de usuarios (.xlsx).');
  return leidas;
}

function filasXlsx_(hoja, compartidos, ent, textoDe) {
  const filas = [];
  const reFila = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let f, nFila = 0;
  while ((f = reFila.exec(hoja))) {
    const r = /\br="(\d+)"/.exec(f[1]);
    nFila = r ? Number(r[1]) : nFila + 1;
    const fila = [];
    const reCelda = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let c, nCol = 0;
    while ((c = reCelda.exec(f[2]))) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]);
      if (ref) { nCol = 0; for (const ch of ref[1]) nCol = nCol * 26 + ch.charCodeAt(0) - 64; } else nCol++;
      const tipo = (/\bt="([^"]+)"/.exec(c[1]) || [])[1] || 'n';
      const cuerpo = c[2] || '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo);
      let valor = '';
      if (tipo === 's') valor = v ? compartidos[Number(v[1])] || '' : '';
      else if (tipo === 'inlineStr') valor = textoDe(cuerpo);
      else if (tipo === 'b') valor = v && v[1] === '1' ? 'VERDADERO' : 'FALSO';
      else valor = v ? ent(v[1]) : '';
      fila[nCol - 1] = valor;
    }
    filas[nFila - 1] = Array.from(fila, x => x == null ? '' : x);
  }
  return Array.from(filas, x => x || []);
}

/* ============================== contraseñas y sesiones ============================== */

function esHash_(s) { return String(s).indexOf(PREFIJO_HASH) === 0; }

function derivar_(clave, sal, iter) {
  const k = Utilities.newBlob(clave).getBytes();
  let h = Utilities.computeHmacSha256Signature(Utilities.newBlob(sal).getBytes(), k);
  for (let i = 1; i < iter; i++) h = Utilities.computeHmacSha256Signature(h, k);
  return Utilities.base64Encode(h);
}

function hashClave_(clave) {
  const sal = Utilities.getUuid().replace(/-/g, '');
  return PREFIJO_HASH + ITERACIONES_CLAVE + '$' + sal + '$' + derivar_(clave, sal, ITERACIONES_CLAVE);
}

function verificarClave_(clave, guardada) {
  guardada = String(guardada || '');
  if (!guardada) return false;
  if (esHash_(guardada)) {
    const p = guardada.slice(PREFIJO_HASH.length).split('$');
    if (p.length !== 3) return false;
    const iter = Math.min(Math.max(Number(p[0]) || 1, 1), 100000);
    return iguales_(derivar_(clave, p[1], iter), p[2]);
  }
  return iguales_(clave, guardada);
}

function iguales_(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

function b64url_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }

function firmar_(texto, secreto) { return b64url_(Utilities.computeHmacSha256Signature(texto, secreto)); }

/** Cambia si cambia la contraseña guardada: así, cambiarla en la planilla cierra las sesiones abiertas. */
function huella_(claveGuardada) { return firmar_('huella:' + claveGuardada, config_().secreto).slice(0, 16); }

/** Identificador opaco y estable de un elemento de Drive (no se puede revertir sin el secreto). */
function idPublico_(driveId) { return firmar_('id:' + driveId, config_().secretoIds).slice(0, 22); }

function resumen_(s) { return firmar_('r:' + s, config_().secreto).slice(0, 20); }

function firmarToken_(datos) {
  const cuerpo = Utilities.base64EncodeWebSafe(JSON.stringify(datos), Utilities.Charset.UTF_8);
  return cuerpo + '.' + firmar_('token:' + cuerpo, config_().secreto);
}

function verificarToken_(token) {
  const partes = String(token || '').split('.');
  if (partes.length !== 2 || !partes[0] || !partes[1]) throw error_('AUTH', 'Tenés que iniciar sesión.');
  if (!iguales_(firmar_('token:' + partes[0], config_().secreto), partes[1])) throw error_('AUTH', 'Tu sesión no es válida. Ingresá de nuevo.');
  let datos;
  try { datos = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0])).getDataAsString('UTF-8')); } catch (err) { throw error_('AUTH', 'Tu sesión no es válida. Ingresá de nuevo.'); }
  if (!datos || !datos.exp || datos.exp < Date.now() / 1000) throw error_('AUTH', 'Tu sesión venció. Ingresá de nuevo.');
  const u = usuarios_().lista.find(x => x.usuario === datos.u);
  if (!u || !u.activo || huella_(u.clave) !== datos.h) throw error_('AUTH', 'Tu sesión ya no es válida (cambió tu usuario o tu contraseña). Ingresá de nuevo.');
  return {usuario: u.usuario, nombre: u.nombre, rol: u.rol};
}

/* ============================== configuración y caché ============================== */

let configMemo_ = null;
function config_() {
  if (configMemo_) return configMemo_;
  const p = PropertiesService.getScriptProperties();
  let id = String(p.getProperty('CARPETA_ID') || '').trim();
  const m = /folders\/([\w-]{10,})/.exec(id) || /[?&]id=([\w-]{10,})/.exec(id);
  if (m) id = m[1];
  if (!/^[\w-]{10,}$/.test(id)) throw error_('CONFIG', 'El servicio no está configurado: falta la propiedad CARPETA_ID.');
  let secreto = p.getProperty('SECRETO'), secretoIds = p.getProperty('SECRETO_IDS');
  if (!secreto || !secretoIds) {
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      secreto = p.getProperty('SECRETO');
      secretoIds = p.getProperty('SECRETO_IDS');
      if (!secreto) { secreto = nuevoSecreto_(); p.setProperty('SECRETO', secreto); }
      if (!secretoIds) { secretoIds = nuevoSecreto_(); p.setProperty('SECRETO_IDS', secretoIds); }
    } finally { lock.releaseLock(); }
  }
  configMemo_ = {carpetaId: id, secreto: secreto, secretoIds: secretoIds};
  return configMemo_;
}

function nuevoSecreto_() {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now()));
}

/** CacheService admite hasta 100 KB por valor: los textos grandes se guardan en partes. */
function cacheGuardarGrande_(clave, texto, seg) {
  const cache = CacheService.getScriptCache(), TAM = 30000, n = Math.ceil(texto.length / TAM);
  if (n > 200) return;
  const obj = {};
  for (let i = 0; i < n; i++) obj[clave + ':' + i] = texto.substr(i * TAM, TAM);
  obj[clave + ':n'] = String(n);
  try { cache.putAll(obj, seg); } catch (err) { console.warn('No se pudo guardar «' + clave + '» en caché: ' + err); }
}

function cacheLeerGrande_(clave) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(clave + ':n') || 0);
  if (!n) return null;
  const claves = [];
  for (let i = 0; i < n; i++) claves.push(clave + ':' + i);
  const partes = cache.getAll(claves);
  let s = '';
  for (const k of claves) { if (partes[k] == null) return null; s += partes[k]; }
  return s;
}

/* ============================== funciones para el editor ============================== */

/**
 * Ejecutala UNA vez desde el editor (botón «Ejecutar») después de cargar CARPETA_ID.
 * Pide los permisos de Drive y Hojas de cálculo, genera los secretos y revisa la configuración.
 */
function configurar() {
  const cfg = config_();
  const raiz = carpetaRaiz_();
  console.log('Carpeta raíz: «' + raiz.getName() + '»');
  let {cfg: carpetaCfg, archivo} = buscarArchivoUsuarios_(raiz);
  if (!archivo) archivo = crearPlanillaUsuarios_(carpetaCfg);
  CacheService.getScriptCache().remove('usuarios');
  let datos = null;
  try {
    datos = leerUsuarios_();
  } catch (e) {
    if (e.code !== 'CONFIG') throw e;
    if (archivo.getMimeType() === MimeType.GOOGLE_SHEETS) {
      const hoja = SpreadsheetApp.openById(archivo.getId()).getSheets()[0];
      if (hoja.getDataRange().getDisplayValues().every(f => f.every(v => !String(v).trim()))) {
        ponerEncabezados_(hoja);
        console.log('La planilla «usuarios» estaba vacía: se agregaron los encabezados.');
      } else {
        console.warn(e.message);
      }
    } else {
      /* Un .xlsx/.csv vacío o sin encabezados: se crea al lado una hoja de cálculo de Google, que se usa en su lugar. */
      archivo = crearPlanillaUsuarios_(carpetaCfg);
      console.log('La planilla «' + ARCHIVO_USUARIOS + '» que había en config no tenía usuarios: desde ahora se usa la nueva hoja de cálculo de Google. Podés borrar el archivo viejo.');
    }
    CacheService.getScriptCache().remove('usuarios');
    try { datos = leerUsuarios_(); } catch (e2) { datos = null; }
  }
  const activos = datos ? datos.lista.filter(u => u.activo) : [];
  if (datos) {
    console.log('Planilla de usuarios: «' + archivo.getName() + '» (' + (datos.editable ? 'hoja de cálculo de Google: las contraseñas se cifran al primer ingreso' : 'archivo .xlsx/.csv: las contraseñas quedan como están escritas; conviene convertirlo a Hoja de cálculo de Google') + ').');
    console.log('Usuarios activos: ' + activos.length + ' (administradores: ' + activos.filter(u => u.rol === 'admin').length + ').');
  }
  const arbol = arbol_(true);
  console.log('Flujogramas encontrados: ' + arbol.archivos.length + ' en ' + (arbol.carpetas.length + 1) + (arbol.carpetas.length ? ' carpetas.' : ' carpeta.'));
  if (!activos.some(u => u.rol === 'admin')) console.warn('Atención: todavía no hay ningún administrador activo. Completá la planilla config/usuarios (una fila por persona; rol «admin» o «lector»).');
  activarActualizacionAutomatica();
  console.log('Listo. Ahora implementá el proyecto como «Aplicación web» (ver README). Servicio ' + VERSION + ', carpeta ' + cfg.carpetaId.slice(0, 4) + '…');
}

function ponerEncabezados_(hoja) {
  hoja.getRange(1, 1, 1, 5).setValues([['usuario', 'nombre', 'contraseña', 'rol', 'activo']]).setFontWeight('bold');
  hoja.setFrozenRows(1);
}

function crearPlanillaUsuarios_(carpetaCfg) {
  const ss = SpreadsheetApp.create(ARCHIVO_USUARIOS);
  ponerEncabezados_(ss.getSheets()[0]);
  const archivo = DriveApp.getFileById(ss.getId());
  archivo.moveTo(carpetaCfg);
  console.log('Se creó la hoja de cálculo «usuarios» en la carpeta config, con los encabezados listos.');
  return archivo;
}

/**
 * Relee la carpeta en segundo plano cada TAREA_MINUTOS: así nadie espera a que se lea Drive
 * y lo que se agregue directamente en Drive aparece solo. «configurar» la activa.
 */
function activarActualizacionAutomatica() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'tareaActualizarArbol').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('tareaActualizarArbol').timeBased().everyMinutes(TAREA_MINUTOS).create();
  console.log('Actualización automática activada: la lista se relee cada ' + TAREA_MINUTOS + ' minutos.');
}

function tareaActualizarArbol() {
  arbol_(true);
}

/** Cierra todas las sesiones abiertas (cada persona deberá ingresar de nuevo). */
function cerrarTodasLasSesiones() {
  PropertiesService.getScriptProperties().setProperty('SECRETO', nuevoSecreto_());
  configMemo_ = null;
  CacheService.getScriptCache().remove('usuarios');
  console.log('Listo: todas las sesiones quedaron cerradas.');
}

/** Vuelve a leer la carpeta y la planilla de usuarios en el próximo pedido. */
function limpiarCache() {
  CacheService.getScriptCache().removeAll(['usuarios', 'arbol:n']);
  console.log('Caché limpia.');
}

/** Para quien prefiera no escribir la contraseña en la planilla: genera el valor cifrado a pegar. */
function generarContrasenaCifrada() {
  const clave = 'escribí-aquí-la-contraseña';
  console.log(hashClave_(clave));
}
