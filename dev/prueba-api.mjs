/**
 * Pruebas de la API (seguridad y permisos) contra el simulador.
 *   node dev/prueba-api.mjs [http://localhost:8787/api]
 * Requiere los usuarios de prueba: admin/admin123 (admin), lector/lector123 (lector), baja/baja123 (inactivo).
 */
const API = process.argv[2] || 'http://localhost:8787/api';
let fallas = 0, total = 0;
const llamar = async body => (await fetch(API, {method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body)})).json();
const ok = (cond, msg, extra) => { total++; if (cond) console.log('  ✓ ' + msg); else { fallas++; console.log('  ✗ ' + msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

console.log('Ingreso');
let r = await llamar({accion: 'login', usuario: 'admin', clave: 'mala'});
ok(!r.ok && r.code === 'AUTH', 'contraseña incorrecta → AUTH', r);
r = await llamar({accion: 'login', usuario: 'noexiste', clave: 'x'});
ok(!r.ok && r.code === 'AUTH' && /incorrectos/.test(r.error), 'usuario inexistente → mismo mensaje genérico', r);
r = await llamar({accion: 'login', usuario: 'baja', clave: 'baja123'});
ok(!r.ok && /deshabilitado/.test(r.error), 'usuario inactivo no entra', r);
const adm = await llamar({accion: 'login', usuario: ' ADMIN ', clave: 'admin123'});
ok(adm.ok && adm.usuario.rol === 'admin', 'admin entra (usuario sin distinguir mayúsculas ni espacios)', adm);
const lec = await llamar({accion: 'login', usuario: 'lector', clave: 'lector123', recordar: true});
ok(lec.ok && lec.usuario.rol === 'lector', 'lector entra', lec);
ok(lec.exp - Date.now() / 1000 > 20 * 86400, '«mantener sesión» da una sesión larga');

console.log('Lo que ve cada rol');
const texto = JSON.stringify(adm.arbol) + JSON.stringify(lec.arbol);
ok(!/config|usuarios/i.test(texto), 'la carpeta config y la planilla no aparecen en el árbol');
ok(!/\.pdf/i.test(texto), 'solo se listan flujogramas (no PDF)');
ok(adm.arbol.carpetas.some(c => c.nombre === '_Borradores' && c.priv), 'admin ve la carpeta privada «_Borradores» marcada');
ok(!lec.arbol.carpetas.some(c => c.nombre.startsWith('_')) && !lec.arbol.archivos.some(a => /v2/.test(a.nombre)), 'lector no ve «_Borradores» ni su contenido');
ok(!/"d"\s*:/.test(texto) && adm.arbol.archivos.every(a => !/^1[\w-]{30,}$/.test(a.id)), 'no se envían IDs de Drive');

console.log('Sesiones');
r = await llamar({accion: 'arbol'});
ok(!r.ok && r.code === 'AUTH', 'sin token → AUTH');
r = await llamar({accion: 'arbol', token: 'basura'});
ok(!r.ok && r.code === 'AUTH', 'token basura → AUTH');
const [cuerpo, firma] = lec.token.split('.');
const falso = Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(cuerpo, 'base64url').toString()), u: 'admin'})).toString('base64url');
r = await llamar({accion: 'arbol', token: falso + '.' + firma});
ok(!r.ok && r.code === 'AUTH', 'token alterado (lector → admin) → AUTH', r);
r = await llamar({accion: 'inicio', token: lec.token});
ok(r.ok && r.usuario.usuario === 'lector', 'token válido → inicio ok');
r = await llamar({accion: 'constructor', token: lec.token});
ok(!r.ok && r.code === 'BAD_REQUEST', 'acción desconocida/prototipo → BAD_REQUEST', r);
r = await llamar('esto no es json');
ok(!r.ok && r.code === 'BAD_REQUEST', 'cuerpo inválido → BAD_REQUEST');

console.log('Archivos');
const archivoPub = lec.arbol.archivos[0];
r = await llamar({accion: 'archivo', token: lec.token, id: archivoPub.id});
ok(r.ok && r.archivo.datos.length > 1000 && Buffer.from(r.archivo.datos, 'base64').subarray(0, 2).toString() === 'PK', 'lector descarga un flujograma', r);
const privado = adm.arbol.archivos.find(a => a.priv);
r = await llamar({accion: 'archivo', token: lec.token, id: privado.id});
ok(!r.ok && r.code === 'NOT_FOUND', 'lector no puede abrir un archivo privado aunque conozca su id', r);
r = await llamar({accion: 'archivo', token: adm.token, id: privado.id});
ok(r.ok, 'admin abre el archivo privado');
r = await llamar({accion: 'archivo', token: adm.token, id: '1' + 'A'.repeat(32)});
ok(!r.ok && r.code === 'NOT_FOUND', 'un ID de Drive arbitrario no sirve', r);
r = await llamar({accion: 'archivo', token: adm.token, id: adm.arbol.carpetas[0].id});
ok(!r.ok && r.code === 'BAD_REQUEST', 'pedir una carpeta como archivo → error');

console.log('Permisos de administración');
for (const accion of ['crearCarpeta', 'subir', 'renombrar', 'eliminar']) {
  r = await llamar({accion, token: lec.token, padre: lec.arbol.raiz.id, id: archivoPub.id, nombre: 'x'});
  ok(!r.ok && r.code === 'FORBIDDEN', `lector no puede «${accion}»`, r);
}
const raiz = adm.arbol.raiz.id;
r = await llamar({accion: 'crearCarpeta', token: adm.token, padre: raiz, nombre: 'config'});
ok(!r.ok, 'no se puede crear otra «config» en la raíz', r);
r = await llamar({accion: 'crearCarpeta', token: adm.token, padre: raiz, nombre: 'a/b'});
ok(!r.ok, 'nombres con barra se rechazan', r);
const nueva = await llamar({accion: 'crearCarpeta', token: adm.token, padre: raiz, nombre: '  Prueba   API '});
ok(nueva.ok && nueva.carpeta.nombre === 'Prueba API', 'admin crea carpeta (nombre normalizado)', nueva);
r = await llamar({accion: 'crearCarpeta', token: adm.token, padre: raiz, nombre: 'prueba api'});
ok(!r.ok && r.code === 'EXISTS', 'no se duplican nombres (sin distinguir mayúsculas)', r);
const contenido = (await llamar({accion: 'archivo', token: adm.token, id: archivoPub.id})).archivo.datos;
r = await llamar({accion: 'subir', token: adm.token, padre: nueva.carpeta.id, nombre: 'malo.exe', datos: contenido});
ok(!r.ok, 'no se suben extensiones no permitidas', r);
r = await llamar({accion: 'subir', token: adm.token, padre: nueva.carpeta.id, nombre: 'falso.bpm', datos: Buffer.from('hola').toString('base64')});
ok(!r.ok, 'un .bpm que no es ZIP se rechaza', r);
const sub = await llamar({accion: 'subir', token: adm.token, padre: nueva.carpeta.id, nombre: 'Subido.bpm', datos: contenido});
ok(sub.ok && sub.archivo.ext === 'bpm', 'admin sube un .bpm', sub);
r = await llamar({accion: 'subir', token: adm.token, padre: nueva.carpeta.id, nombre: 'Subido.bpm', datos: contenido});
ok(!r.ok && r.code === 'EXISTS', 'subir con el mismo nombre pide confirmación', r);
const rep = await llamar({accion: 'subir', token: adm.token, padre: nueva.carpeta.id, nombre: 'Subido.bpm', datos: contenido, reemplazar: true});
ok(rep.ok && rep.reemplazado === sub.archivo.id, 'reemplazar funciona', rep);
r = await llamar({accion: 'archivo', token: lec.token, id: rep.archivo.id});
ok(r.ok, 'el lector ve el archivo recién subido');
const ren = await llamar({accion: 'renombrar', token: adm.token, id: rep.archivo.id, nombre: 'Renombrado'});
ok(ren.ok && ren.item.nombre === 'Renombrado.bpm', 'renombrar conserva la extensión', ren);
r = await llamar({accion: 'renombrar', token: adm.token, id: rep.archivo.id, nombre: 'otro.bpmn'});
ok(!r.ok, 'no se puede cambiar el tipo de archivo', r);
r = await llamar({accion: 'renombrar', token: adm.token, id: raiz, nombre: 'x'});
ok(!r.ok, 'la raíz no se renombra', r);
r = await llamar({accion: 'eliminar', token: adm.token, id: raiz});
ok(!r.ok, 'la raíz no se elimina', r);
const del = await llamar({accion: 'eliminar', token: adm.token, id: nueva.carpeta.id});
ok(del.ok, 'admin envía la carpeta a la papelera', del);
r = await llamar({accion: 'archivo', token: adm.token, id: rep.archivo.id});
ok(!r.ok && r.code === 'NOT_FOUND', 'su contenido deja de estar disponible', r);
r = await llamar({accion: 'arbol', token: adm.token});
ok(r.ok && !r.arbol.carpetas.some(c => c.nombre === 'Prueba API'), 'el árbol se actualiza');

console.log('Bloqueo por intentos');
for (let i = 0; i < 5; i++) await llamar({accion: 'login', usuario: 'lector', clave: 'mal' + i});
r = await llamar({accion: 'login', usuario: 'lector', clave: 'lector123'});
ok(!r.ok && r.code === 'LOCKED', 'tras 5 intentos fallidos el usuario queda bloqueado un rato', r);
r = await llamar({accion: 'inicio', token: lec.token});
ok(r.ok, 'el bloqueo no corta sesiones ya abiertas');

console.log(`\n${total - fallas}/${total} pruebas correctas`);
process.exit(fallas ? 1 : 0);
