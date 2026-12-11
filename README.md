# Visor de flujogramas

Sitio web para consultar los flujogramas de procesos (Bizagi `.bpm`, BPMN `.bpmn` y XPDL `.xpdl`)
guardados en una carpeta de Google Drive. Se publica en GitHub Pages y **no contiene datos**: todo
(carpetas, flujogramas y usuarios) sale de la carpeta de Drive.

- Navegación por carpetas y subcarpetas (la carpeta `config` nunca se muestra).
- Búsqueda de flujogramas y carpetas desde cualquier pantalla.
- Cuatro formas de ver un proceso: **Resumen**, **Completo**, **Lupa** y **Paso a paso**.
- Dos roles: **lector** (consulta) y **admin** (además sube, crea carpetas, renombra y manda a la papelera).
- Funciona en computadora y en celular.

## Cómo funciona y por qué es seguro

```
 Navegador ──(usuario + contraseña)──▶ Servicio de datos ──▶ Carpeta de Drive
 (GitHub Pages:                        (Google Apps Script,     (privada: no se
  solo la plantilla)                    corre con tu cuenta)      comparte con nadie)
```

- **La carpeta de Drive no se comparte.** El único que la lee es el servicio de Apps Script, que
  se ejecuta con la cuenta de quien lo instala.
- **El repositorio no tiene datos.** Ni IDs de carpetas, ni nombres, ni usuarios. La única dirección que
  aparece en el sitio es la del servicio, y sin usuario y contraseña ese servicio no responde nada.
- **El navegador nunca recibe IDs de Drive.** Recibe identificadores firmados que solo el servicio sabe
  traducir, y solo para archivos que están dentro de la carpeta, fuera de `config` y con extensión de
  flujograma. Con F12 no se puede llegar a la carpeta ni a otros archivos de Drive.
- **Los permisos se controlan en el servicio**, no en la página: un lector no puede subir ni borrar
  aunque modifique la página.
- **Contraseñas cifradas.** Si la planilla de usuarios es una hoja de cálculo de Google, cada contraseña
  escrita en texto se reemplaza por su versión cifrada la primera vez que esa persona ingresa.
- **Bloqueo por intentos.** 5 contraseñas incorrectas seguidas bloquean ese usuario 15 minutos.
- **Sesiones con vencimiento** (12 horas, o 30 días con «Mantener la sesión iniciada»). Cambiar la
  contraseña o deshabilitar a alguien en la planilla corta sus sesiones en menos de un minuto.

## La carpeta de Drive

```
Flujogramas/                 ← carpeta raíz (privada)
├── config/                  ← no se muestra en el sitio
│   └── usuarios             ← hoja de cálculo de Google con los usuarios
├── Administración/
│   ├── Facturación.bpm
│   └── Compras/
├── Mantenimiento/
│   └── Mantenimiento Correctivo.bpm
└── _Borradores/             ← empieza con «_»: solo la ven los admin
```

- Se muestran las carpetas y los archivos `.bpm`, `.bpmn` y `.xpdl`. Cualquier otro archivo se ignora.
- Lo que empieza con **`_`** (carpeta o archivo) es privado: solo lo ven los administradores. Sirve para
  borradores o versiones en revisión.
- Lo que se agrega directamente en Drive aparece solo en el sitio en unos minutos (o al instante con
  *Actualizar la lista de archivos*, en el menú del usuario).

### Planilla de usuarios (`config/usuarios`)

Una fila por persona. La primera fila lleva los encabezados:

| usuario | nombre      | contraseña | rol    | activo |
|---------|-------------|------------|--------|--------|
| mperez  | María Pérez | Cambiar123 | admin  | sí     |
| jgomez  | Juan Gómez  | Otra-clave | lector |        |

- **rol**: `admin` o `lector` (vacío = lector).
- **activo**: `no` deshabilita a la persona sin borrarla (vacío = activo).
- Para cambiar una contraseña, escribí la nueva en texto: se vuelve a cifrar en el siguiente ingreso.
- Conviene que sea una **hoja de cálculo de Google** (no `.xlsx`): así las contraseñas se cifran.
  Si la planilla es un `.xlsx`, funciona igual pero las contraseñas quedan legibles para quien abra el archivo.
  La función `configurar` crea la hoja de cálculo si no existe o si la que hay está vacía.

## Instalación

### 1. Servicio de datos (Google Apps Script)

Hacelo con la cuenta de Google que tiene la carpeta.

1. Entrá a <https://script.google.com> → **Nuevo proyecto**. Ponele un nombre (por ejemplo, *Visor de flujogramas*).
2. Borrá el contenido de `Código.gs` y pegá el de [`apps-script/Code.gs`](apps-script/Code.gs).
3. En **Configuración del proyecto** (engranaje) marcá *Mostrar el archivo de manifiesto «appsscript.json»*.
   Volvé al editor, abrí `appsscript.json` y reemplazalo por [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. En **Configuración del proyecto → Propiedades del script** agregá:
   - `CARPETA_ID` = el enlace o el ID de la carpeta raíz de Drive.
5. En el editor elegí la función **`configurar`** y tocá **Ejecutar**. Aceptá los permisos que pide
   (Drive, Hojas de cálculo y ejecución automática). En el registro vas a ver qué encontró.
6. Completá la planilla `config/usuarios` con al menos un usuario con rol `admin`.
7. **Implementar → Nueva implementación** → tipo **Aplicación web**:
   - *Ejecutar como*: **Yo**
   - *Quién tiene acceso*: **Cualquier usuario**
8. Copiá la **URL de la aplicación web** (termina en `/exec`).

> «Cualquier usuario» significa que cualquiera puede *llamar* al servicio, no ver la carpeta: el servicio
> exige usuario y contraseña en cada pedido. Si tu organización de Google Workspace no permite esa opción,
> hay que pedirle al administrador de Workspace que la habilite para este proyecto.

### 2. Sitio (GitHub Pages)

1. Subí este repositorio a GitHub (puede ser público: no tiene datos).
2. **Settings → Pages → Source**: elegí **GitHub Actions**.
3. **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   - Nombre: `API_URL`
   - Valor: la URL `/exec` del paso anterior.
4. **Actions → Publicar sitio → Run workflow** (también se publica solo con cada cambio en `main`).
5. La dirección del sitio aparece en **Settings → Pages**.

## Uso

| Puede…                                         | lector | admin |
|------------------------------------------------|:------:|:-----:|
| Navegar carpetas, buscar y ver flujogramas     | ✓      | ✓     |
| Ver lo que empieza con «_»                     |        | ✓     |
| Ver las observaciones del modelo (pasos sin salida, etc.) |  | ✓ |
| Subir flujogramas (botón o arrastrando)        |        | ✓     |
| Crear carpetas, renombrar, descargar           |        | ✓     |
| Mandar a la papelera de Drive (se recupera durante 30 días) | | ✓ |

## Mantenimiento

Funciones que se ejecutan desde el editor de Apps Script:

- **`configurar`**: revisa la configuración y vuelve a activar la actualización automática.
- **`cerrarTodasLasSesiones`**: obliga a todos a ingresar de nuevo.
- **`limpiarCache`**: vuelve a leer la carpeta y los usuarios en el próximo pedido.
- **`generarContrasenaCifrada`**: genera una contraseña ya cifrada para pegar en la planilla
  (útil si la planilla es `.xlsx`).

**Actualizar el código del servicio**: pegá el nuevo `Code.gs` y andá a **Implementar → Administrar
implementaciones → Editar (lápiz) → Versión: Nueva versión → Implementar**. Así la URL no cambia y no hay
que tocar GitHub.

Límites: archivos de hasta 20 MB; si la carpeta crece a miles de archivos, la primera lectura puede tardar
unos segundos (después queda guardada y se renueva sola cada 10 minutos).

## Versículos

- En la pantalla de ingreso se muestra un versículo distinto cada día.
- Ya dentro del sitio, si el mouse queda quieto 2 minutos aparece un globo chiquito con un versículo
  (distinto cada vez) que desaparece al mover el mouse. En celulares y tabletas no aparece.
- La lista está en [`web/js/versiculos.js`](web/js/versiculos.js).

## Desarrollo local

No hace falta Google para probar: `dev/simulador.mjs` ejecuta el mismo `Code.gs` en Node usando una carpeta
de la computadora como si fuera Drive (la planilla de usuarios es `config/usuarios.gsheet.json`).

```bash
node dev/simulador.mjs --carpeta "C:/ruta/a/una/carpeta/de/prueba" --puerto 8787
# abrir http://localhost:8787/
node dev/prueba-api.mjs                                   # pruebas de seguridad y permisos
python dev/prueba-web.py http://localhost:8787/ capturas  # recorrido completo en el navegador (Playwright)
```

Las pruebas esperan los usuarios `admin`/`admin123` y `lector`/`lector123` en la planilla de prueba.
`dev/ejemplo.bpmn` es un proceso ficticio para las pruebas. No subas procesos reales al repositorio.

## Estructura

```
web/                 sitio publicado (plantilla, sin datos)
  config.js          dirección del servicio (la completa GitHub Actions al publicar)
  js/bpm.js          lectura de .bpm / .bpmn / .xpdl
  js/visor.js        visor del diagrama (resumen, completo, lupa, paso a paso)
  js/app.js          ingreso, carpetas, búsqueda y administración
apps-script/         servicio de datos (Google Apps Script)
dev/                 simulador y pruebas
.github/workflows/   publicación en GitHub Pages
```

## Créditos

Desarrollado por Rolando Yokoyama 横山.

Texto bíblico tomado de la Reina-Valera © 1960 Sociedades Bíblicas en América Latina; © renovado 1988
Sociedades Bíblicas Unidas. Utilizado con permiso. Reina-Valera 1960™ es una marca registrada de la
American Bible Society y puede ser usada solamente bajo licencia.
