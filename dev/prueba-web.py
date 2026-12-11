"""Prueba de punta a punta del sitio contra el simulador (Playwright).

    python dev/prueba-web.py [http://localhost:8787/] [carpeta-capturas]

Usuarios de prueba: admin/admin123 (admin) y lector/lector123 (lector).
"""
import sys, os, re, random
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787/'
CAPT = Path(sys.argv[2] if len(sys.argv) > 2 else 'capturas')
CAPT.mkdir(parents=True, exist_ok=True)
BPM = Path(__file__).resolve().parent / 'ejemplo.bpmn'
errores, fallas = [], []


def chequear(cond, msg):
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        fallas.append(msg)


def captura(page, nombre):
    page.screenshot(path=str(CAPT / f'{nombre}.png'))


def ingresar(page, usuario, clave):
    page.fill('#lUsuario', usuario)
    page.fill('#lClave', clave)
    page.click('#lEntrar')


with sync_playwright() as p:
    nav = None
    for canal in (None, 'chrome', 'msedge'):
        try:
            nav = p.chromium.launch(channel=canal) if canal else p.chromium.launch()
            break
        except Exception:
            continue
    ctx = nav.new_context(viewport={'width': 1440, 'height': 900}, locale='es-PY')
    page = ctx.new_page()
    page.on('console', lambda m: m.type == 'error' and errores.append(m.text))
    page.on('pageerror', lambda e: errores.append(str(e)))

    print('Ingreso')
    page.goto(URL)
    expect(page.locator('#vLogin')).to_be_visible()
    captura(page, '01-ingreso')
    page.click('#lEntrar')
    chequear('Escribí tu usuario y tu contraseña' in page.inner_text('#loginMsg'), 'formulario vacío avisa qué falta')
    ingresar(page, 'lector', 'equivocada')
    expect(page.locator('#loginMsg')).to_contain_text('incorrectos')
    chequear(page.get_attribute('#lClave', 'aria-invalid') == 'true', 'contraseña incorrecta queda marcada')
    captura(page, '02-ingreso-error')
    ingresar(page, 'lector', 'lector123')
    expect(page.locator('#vExplorar h1')).to_have_text('Flujogramas')
    captura(page, '03-inicio-lector')
    texto = page.inner_text('#vExplorar')
    chequear('_Borradores' not in texto and 'config' not in texto.lower(), 'el lector no ve config ni _Borradores')
    chequear(page.locator('[data-act="subir"]').count() == 0, 'el lector no tiene botones de administración')

    print('Navegación')
    page.click('text=Administración')
    expect(page.locator('#vExplorar h1')).to_have_text('Administración')
    chequear('#/c/' in page.url, 'la carpeta tiene su propia dirección')
    captura(page, '04-carpeta')
    page.click('text=Compras')
    expect(page.locator('#vExplorar .empty-state')).to_be_visible()
    captura(page, '05-carpeta-vacia')
    page.go_back()
    expect(page.locator('#vExplorar h1')).to_have_text('Administración')
    chequear(True, 'el botón Atrás del navegador funciona')
    page.click('text=Facturación y Cobranzas')
    expect(page.locator('#summary .hero h2')).to_be_visible(timeout=15000)
    captura(page, '06-resumen-lector')
    chequear(page.locator('#obs').count() == 0, 'el lector no ve las observaciones del modelo')
    chequear(page.inner_text('#vTitulo').startswith('Facturación'), 'título del flujograma sin extensión')

    print('Modos del visor')
    for vista in ['completo', 'lupa', 'pasos']:
        page.click(f'#tab-{vista}')
        expect(page.locator('#workspace')).to_be_visible()
        page.wait_for_timeout(700)
        chequear(page.url.endswith('/' + vista), f'la vista «{vista}» queda en la dirección')
        captura(page, f'07-{vista}')
    page.click('.opt >> nth=0')
    page.wait_for_timeout(600)
    chequear('Paso 2' in page.inner_text('#aside'), 'paso a paso avanza')
    captura(page, '08-pasos-2')
    page.click('#tab-completo')
    page.fill('#findIn', 'factura')
    page.wait_for_timeout(300)
    salida = page.inner_text('#findOut')
    chequear(bool(re.search(r'de \d+', salida)), f'buscar en el diagrama encuentra pasos ({salida})')
    page.press('#findIn', 'Enter')
    page.wait_for_timeout(600)
    chequear('detalle del paso' in page.inner_text('#aside').lower(), 'Enter lleva al primer resultado y muestra su detalle')
    captura(page, '09-buscar-en-diagrama')
    page.mouse.move(700, 500)
    page.mouse.wheel(0, -600)
    page.wait_for_timeout(300)
    chequear(page.locator('#mini').is_visible(), 'al acercar con la rueda aparece el minimapa')

    print('Búsqueda global')
    page.click('#q')
    page.keyboard.type('mante')
    expect(page.locator('#qList')).to_be_visible()
    captura(page, '10-busqueda')
    chequear('Mantenimiento Correctivo' in page.inner_text('#qList') and '(v2)' not in page.inner_text('#qList'), 'la búsqueda encuentra el archivo y no muestra los privados')
    page.keyboard.press('Enter')
    expect(page.locator('#vTitulo')).to_have_text('Mantenimiento Correctivo')
    expect(page.locator('#summary .hero')).to_be_visible(timeout=15000)
    page.click('#vVolver')
    expect(page.locator('#vExplorar h1')).to_have_text('Mantenimiento')
    page.click('.brand')
    expect(page.locator('#vExplorar')).to_contain_text('recientemente')
    chequear(True, 'el inicio muestra los abiertos recientemente')
    captura(page, '11-inicio-recientes')

    print('Sesión')
    page.reload()
    expect(page.locator('#vExplorar h1')).to_have_text('Flujogramas')
    chequear(True, 'la sesión sigue al recargar la página')
    page.click('#userBtn')
    captura(page, '12-menu-usuario')
    page.click('[data-act="salir"]')
    expect(page.locator('#vLogin')).to_be_visible()
    chequear(page.evaluate('sessionStorage.length + localStorage.getItem("fv-sesion") === 0 + null') or page.evaluate('!sessionStorage.getItem("fv-sesion") && !localStorage.getItem("fv-sesion")'), 'al salir se borra la sesión')

    print('Administración')
    ingresar(page, 'admin', 'admin123')
    expect(page.locator('#vExplorar h1')).to_have_text('Flujogramas')
    chequear('_Borradores' in page.inner_text('#vExplorar'), 'el admin ve _Borradores con su marca')
    captura(page, '13-inicio-admin')
    page.click('[data-act="nueva-carpeta"]')
    CARPETA = f'Calidad {random.randint(1000, 9999)}'  # nombre nuevo en cada corrida
    page.fill('#dlgInput', CARPETA)
    captura(page, '14-dialogo-carpeta')
    page.click('#dlgOk')
    expect(page.locator('#toast')).to_contain_text(CARPETA)
    page.click('[data-act="nueva-carpeta"]')
    page.fill('#dlgInput', CARPETA.lower())
    page.click('#dlgOk')
    expect(page.locator('#dlgErr')).to_contain_text('Ya hay')
    chequear(True, 'nombre repetido: el error aparece en el mismo diálogo')
    page.keyboard.press('Escape')
    page.click(f'text={CARPETA}')
    expect(page.locator('#vExplorar h1')).to_have_text(CARPETA)
    page.set_input_files('#fileIn', str(BPM))
    expect(page.locator('#toast')).to_contain_text('Se subió', timeout=15000)
    captura(page, '15-subido')
    page.click('.row + .item-menu-btn, .iw .item-menu-btn >> nth=0')
    captura(page, '16-menu-archivo')
    page.click('.menu [data-act="renombrar"]')
    page.fill('#dlgInput', 'Proceso de calidad')
    page.click('#dlgOk')
    expect(page.locator('.rows')).to_contain_text('Proceso de calidad')
    page.click('.iw .item-menu-btn >> nth=0')
    page.click('.menu [data-act="eliminar"]')
    captura(page, '17-confirmar-eliminar')
    page.click('#dlgOk')
    expect(page.locator('#vExplorar .empty-state')).to_be_visible()
    chequear(True, 'renombrar y mover a la papelera funcionan')
    page.goto(URL + '#/')
    page.click('text=Facturación y Cobranzas >> nth=0') if page.locator('text=Facturación y Cobranzas').count() else page.click('text=Proceso en la raíz')
    expect(page.locator('#summary .hero')).to_be_visible(timeout=15000)
    chequear(page.locator('#obs').count() == 1, 'el admin ve las observaciones del modelo')
    captura(page, '18-resumen-admin')

    print('Celular')
    movil = nav.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='es-PY')
    mp = movil.new_page()
    mp.on('pageerror', lambda e: errores.append(str(e)))
    mp.goto(URL)
    captura(mp, '20-movil-ingreso')
    ingresar(mp, 'lector', 'lector123')
    expect(mp.locator('#vExplorar h1')).to_have_text('Flujogramas')
    captura(mp, '21-movil-inicio')
    mp.click('text=Mantenimiento >> nth=0')
    mp.click('text=Mantenimiento Correctivo')
    expect(mp.locator('#summary .hero')).to_be_visible(timeout=15000)
    captura(mp, '22-movil-resumen')
    mp.click('#tab-pasos')
    mp.wait_for_timeout(900)
    vb = [float(x) for x in mp.get_attribute('#dg', 'viewBox').split()]
    chequear(vb[2] < 2000, f'en el celular, paso a paso acerca la vista al primer paso (ancho visible {vb[2]:.0f})')
    captura(mp, '23-movil-pasos')
    ancho = mp.evaluate('document.documentElement.scrollWidth')
    chequear(ancho <= 391, f'sin desplazamiento horizontal en el celular (ancho {ancho})')

    nav.close()

print('\nErrores de consola:', errores or 'ninguno')
print(f'{"FALLAS: " + str(len(fallas)) if fallas else "Todo correcto"}')
sys.exit(1 if fallas or errores else 0)
