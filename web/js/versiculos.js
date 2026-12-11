/* =====================================================================
   Versículos
   - En la pantalla de ingreso: uno distinto cada día.
   - Ya dentro: si el mouse queda quieto 2 minutos aparece un globo chiquito
     con un versículo (distinto cada vez) que desaparece al mover el mouse.

   Texto bíblico tomado de la Reina-Valera © 1960 Sociedades Bíblicas en
   América Latina; © renovado 1988 Sociedades Bíblicas Unidas. Utilizado con
   permiso. Reina-Valera 1960™ es una marca registrada de la American Bible
   Society y puede ser usada solamente bajo licencia.
   ===================================================================== */
(() => {
  'use strict';

  const VERSOS = [
    ['Habacuc 2:2', 'Escribe la visión, y declárala en tablas, para que corra el que leyere en ella.'],
    ['Proverbios 20:12', 'El oído que oye, y el ojo que ve, ambas cosas igualmente ha hecho Jehová.'],
    ['Mateo 6:22', 'La lámpara del cuerpo es el ojo; así que, si tu ojo es bueno, todo tu cuerpo estará lleno de luz.'],
    ['Salmos 119:18', 'Abre mis ojos, y miraré las maravillas de tu ley.'],
    ['Salmos 146:8', 'Jehová abre los ojos a los ciegos; Jehová levanta a los caídos; Jehová ama a los justos.'],
    ['Juan 9:25', 'Una cosa sé, que habiendo yo sido ciego, ahora veo.'],
    ['Isaías 35:5', 'Entonces los ojos de los ciegos serán abiertos, y los oídos de los sordos se abrirán.'],
    ['Salmos 121:1-2', 'Alzaré mis ojos a los montes; ¿de dónde vendrá mi socorro? Mi socorro viene de Jehová, que hizo los cielos y la tierra.'],
    ['Salmos 32:8', 'Te haré entender, y te enseñaré el camino en que debes andar; sobre ti fijaré mis ojos.'],
    ['Proverbios 4:25-26', 'Tus ojos miren lo recto, y diríjanse tus párpados hacia lo que tienes delante. Examina la senda de tus pies, y todos tus caminos sean rectos.'],
    ['Salmos 119:105', 'Lámpara es a mis pies tu palabra, y lumbrera a mi camino.'],
    ['Isaías 30:21', 'Entonces tus oídos oirán a tus espaldas palabra que diga: Este es el camino, andad por él; y no echéis a la mano derecha, ni tampoco torzáis a la mano izquierda.'],
    ['1 Corintios 14:40', 'Pero hágase todo decentemente y con orden.'],
    ['Proverbios 16:3', 'Encomienda a Jehová tus obras, y tus pensamientos serán afirmados.'],
    ['Proverbios 16:9', 'El corazón del hombre piensa su camino; mas Jehová endereza sus pasos.'],
    ['Lucas 14:28', 'Porque ¿quién de vosotros, queriendo edificar una torre, no se sienta primero y calcula los gastos, a ver si tiene lo que necesita para acabarla?'],
    ['Proverbios 15:22', 'Los pensamientos son frustrados donde no hay consejo; mas en la multitud de consejeros se afirman.'],
    ['Proverbios 21:5', 'Los pensamientos del diligente ciertamente tienden a la abundancia; mas todo el que se apresura alocadamente, de cierto va a la pobreza.'],
    ['Proverbios 24:3-4', 'Con sabiduría se edificará la casa, y con prudencia se afirmará; y con ciencia se llenarán las cámaras de todo bien preciado y agradable.'],
    ['Eclesiastés 3:1', 'Todo tiene su tiempo, y todo lo que se quiere debajo del cielo tiene su hora.'],
    ['Eclesiastés 4:9', 'Mejores son dos que uno; porque tienen mejor paga de su trabajo.'],
    ['Colosenses 3:23', 'Y todo lo que hagáis, hacedlo de corazón, como para el Señor y no para los hombres.'],
    ['1 Corintios 10:31', 'Si, pues, coméis o bebéis, o hacéis otra cosa, hacedlo todo para la gloria de Dios.'],
    ['Salmos 90:17', 'Sea la luz de Jehová nuestro Dios sobre nosotros, y la obra de nuestras manos confirma sobre nosotros; sí, la obra de nuestras manos confirma.'],
    ['Gálatas 6:9', 'No nos cansemos, pues, de hacer bien; porque a su tiempo segaremos, si no desmayamos.'],
    ['1 Pedro 4:10', 'Cada uno según el don que ha recibido, minístrelo a los otros, como buenos administradores de la multiforme gracia de Dios.'],
    ['Romanos 12:11', 'En lo que requiere diligencia, no perezosos; fervientes en espíritu, sirviendo al Señor.'],
    ['Proverbios 22:29', '¿Has visto hombre solícito en su trabajo? Delante de los reyes estará; no estará delante de los de baja condición.'],
    ['Mateo 5:16', 'Así alumbre vuestra luz delante de los hombres, para que vean vuestras buenas obras, y glorifiquen a vuestro Padre que está en los cielos.'],
    ['Mateo 11:28', 'Venid a mí todos los que estáis trabajados y cargados, y yo os haré descansar.'],
    ['Salmos 46:10', 'Estad quietos, y conoced que yo soy Dios.'],
    ['Filipenses 4:13', 'Todo lo puedo en Cristo que me fortalece.'],
    ['Josué 1:9', 'Mira que te mando que te esfuerces y seas valiente; no temas ni desmayes, porque Jehová tu Dios estará contigo en dondequiera que vayas.'],
    ['Isaías 40:31', 'Pero los que esperan a Jehová tendrán nuevas fuerzas; levantarán alas como las águilas; correrán, y no se cansarán; caminarán, y no se fatigarán.'],
    ['Isaías 41:10', 'No temas, porque yo estoy contigo; no desmayes, porque yo soy tu Dios que te esfuerzo; siempre te ayudaré, siempre te sustentaré con la diestra de mi justicia.'],
    ['Proverbios 3:5-6', 'Fíate de Jehová de todo tu corazón, y no te apoyes en tu propia prudencia. Reconócelo en todos tus caminos, y él enderezará tus veredas.'],
    ['Salmos 37:5', 'Encomienda a Jehová tu camino, y confía en él; y él hará.'],
    ['Lamentaciones 3:22-23', 'Por la misericordia de Jehová no hemos sido consumidos, porque nunca decayeron sus misericordias. Nuevas son cada mañana; grande es tu fidelidad.'],
    ['Salmos 118:24', 'Este es el día que hizo Jehová; nos gozaremos y alegraremos en él.'],
    ['Jeremías 29:11', 'Porque yo sé los pensamientos que tengo acerca de vosotros, dice Jehová, pensamientos de paz, y no de mal, para daros el fin que esperáis.'],
    ['Santiago 1:5', 'Y si alguno de vosotros tiene falta de sabiduría, pídala a Dios, el cual da a todos abundantemente y sin reproche, y le será dada.'],
    ['Mateo 7:7', 'Pedid, y se os dará; buscad, y hallaréis; llamad, y se os abrirá.'],
    ['Juan 8:12', 'Yo soy la luz del mundo; el que me sigue, no andará en tinieblas, sino que tendrá la luz de la vida.'],
    ['Salmos 23:1', 'Jehová es mi pastor; nada me faltará.'],
    ['Mateo 6:34', 'Así que, no os afanéis por el día de mañana, porque el día de mañana traerá su afán. Basta a cada día su propio mal.'],
    ['Romanos 8:28', 'Y sabemos que a los que aman a Dios, todas las cosas les ayudan a bien, esto es, a los que conforme a su propósito son llamados.'],
    ['Salmos 19:8', 'Los mandamientos de Jehová son rectos, que alegran el corazón; el precepto de Jehová es puro, que alumbra los ojos.'],
    ['Miqueas 6:8', 'Oh hombre, él te ha declarado lo que es bueno, y qué pide Jehová de ti: solamente hacer justicia, y amar misericordia, y humillarte ante tu Dios.'],
    ['2 Timoteo 1:7', 'Porque no nos ha dado Dios espíritu de cobardía, sino de poder, de amor y de dominio propio.'],
    ['Salmos 16:11', 'Me mostrarás la senda de la vida; en tu presencia hay plenitud de gozo; delicias a tu diestra para siempre.'],
    ['Hebreos 12:2', 'Puestos los ojos en Jesús, el autor y consumador de la fe.'],
    ['Salmos 127:1', 'Si Jehová no edificare la casa, en vano trabajan los que la edifican; si Jehová no guardare la ciudad, en vano vela la guardia.'],
  ];

  const ESPERA_MS = 2 * 60 * 1000;          // mouse quieto antes de mostrar el globo
  const UMBRAL_PX = 4;                      // movimientos menores no cuentan (temblor del mouse)
  const CLAVE = 'fv-versiculos';            // recorrido del globo guardado en el navegador
  const PRIMERO = VERSOS.findIndex(v => v[0] === 'Salmos 46:10'); // el primer globo: «Estad quietos…»
  const $ = id => document.getElementById(id);

  /* ---------- versículo del día (ingreso) ---------- */
  function delDia(fecha = new Date()) {
    const dia = Math.floor(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) / 864e5);
    return VERSOS[dia % VERSOS.length];
  }
  function mostrarDelDia() {
    const [ref, txt] = delDia();
    $('versoTxt').textContent = txt;
    $('versoRef').textContent = ref + ' · RVR1960';
    $('versoDia').hidden = false;
  }

  /* ---------- globo: recorre todos los versículos antes de repetir, también entre visitas ---------- */
  const mezclar = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const todosMenos = x => VERSOS.map((_, i) => i).filter(i => i !== x);
  function siguiente() {
    let e = null;
    try { e = JSON.parse(localStorage.getItem(CLAVE)); } catch (_) { /* sin almacenamiento */ }
    let i;
    if (!e || !Array.isArray(e.r)) {
      i = PRIMERO;
      e = {r: mezclar(todosMenos(PRIMERO))};
    } else {
      e.r = e.r.filter(x => Number.isInteger(x) && x >= 0 && x < VERSOS.length && x !== e.u);
      if (!e.r.length) e.r = mezclar(todosMenos(e.u));
      i = e.r.pop();
    }
    e.u = i;
    try { localStorage.setItem(CLAVE, JSON.stringify(e)); } catch (_) { /* sin almacenamiento */ }
    return VERSOS[i];
  }

  const conMouse = matchMedia('(hover: hover) and (pointer: fine)');
  const dentro = () => ['explorar', 'visor'].includes(document.body.dataset.pantalla);
  let ultimo = Date.now(), timer = 0, ancla = null, pos = null;

  function armar(ms) { clearTimeout(timer); timer = setTimeout(revisar, Math.max(ms, 0)); }
  function revisar() {
    const falta = ESPERA_MS - (Date.now() - ultimo);
    if (falta > 50) return armar(falta);
    if (!conMouse.matches || !dentro() || document.hidden || document.querySelector('dialog[open]')) {
      ultimo = Date.now();
      return armar(ESPERA_MS);
    }
    mostrar();
  }

  function mostrar() {
    const [ref, txt] = siguiente();
    const g = $('globo');
    $('globoTxt').textContent = txt;
    $('globoRef').textContent = ref;
    g.className = 'globo';
    g.style.left = '0px';
    g.style.top = '0px';
    g.hidden = false;
    /* Al lado del puntero, del lado donde entre; el globo «apunta» al mouse con su esquina más recta. */
    const p = pos || {x: innerWidth - 24, y: innerHeight - 24};
    const r = {width: g.offsetWidth, height: g.offsetHeight}, M = 12, D = 16; // sin la escala de la animación
    let x = p.x + D, y = p.y - r.height - D;
    if (x + r.width > innerWidth - M) { x = p.x - D - r.width; g.classList.add('izq'); }
    if (y < M) { y = p.y + D + 8; g.classList.add('abajo'); }
    g.style.left = Math.round(Math.min(Math.max(x, M), innerWidth - r.width - M)) + 'px';
    g.style.top = Math.round(Math.min(Math.max(y, M), innerHeight - r.height - M)) + 'px';
  }

  function ocultar() {
    const g = $('globo');
    if (g.hidden) return;
    g.hidden = true;
    armar(ESPERA_MS);
  }

  function actividad() {
    ultimo = Date.now();
    ocultar();
  }

  function iniciar() {
    if (document.body.dataset.pantalla === 'login') mostrarDelDia();
    /* Cada vez que se vuelve al ingreso (por ejemplo, al salir) se actualiza el del día. */
    new MutationObserver(() => {
      if (document.body.dataset.pantalla === 'login') mostrarDelDia();
      if (!dentro()) actividad();
    }).observe(document.body, {attributes: true, attributeFilter: ['data-pantalla']});

    addEventListener('mousemove', e => {
      pos = {x: e.clientX, y: e.clientY};
      if (ancla && Math.hypot(e.clientX - ancla.x, e.clientY - ancla.y) < UMBRAL_PX) return;
      ancla = pos;
      actividad();
    }, {passive: true});
    for (const ev of ['mousedown', 'wheel', 'keydown', 'touchstart']) addEventListener(ev, actividad, {passive: true, capture: true});
    document.addEventListener('visibilitychange', actividad);
    armar(ESPERA_MS);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
