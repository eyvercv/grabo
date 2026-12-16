<p align="center">
  <img src="./.github/banner-es.png" alt="Grabo" width="100%">
</p>

<p align="center">
  <b>Lo que ves, a tu disco.</b><br>
  <i>Guarda con un botón el vídeo, la foto o el GIF que tienes abierto en cualquier web.</i><br>
  <sub>Versión 2.3.0 · <a href="https://github.com/eyvercv/grabo/releases/latest/download/grabo.zip">Descargar</a> · <a href="https://eyver.my/grabo/">Web</a> · <a href="https://github.com/eyvercv/grabo">Dar una estrella</a></sub>
</p>

<p align="center">
  <a href="#qué-hace">Qué hace</a> ·
  <a href="#marca">Marca</a> ·
  <a href="#tecnología">Tecnología</a> ·
  <a href="#instalar">Instalar</a>
</p>

<p align="center"><sub><a href="README.md">English</a> · Español · <a href="README-ZH.md">中文</a></sub></p>

<p align="center">
  <img src="./docs/imagenes/portada-es.png" alt="Panel lateral de Grabo grabando un vídeo de YouTube en calidad máxima" width="900">
</p>

## Qué hace

Grabo es una extensión de Chrome con **panel lateral**. Se abre con el icono o con `Alt+Shift+A` y lista las imágenes, GIF y vídeos de la pestaña en la que estás, **empezando por lo que está abierto y a la vista ahora mismo**. Los descarga con un clic. Funciona en tu navegador, sin servidor propio, sin cuenta y sin analítica. La interfaz está en español.

<p align="center">
  <img src="./docs/imagenes/pantallas-es.png" alt="Tres casos reales: el visor de fotos de Wikipedia, un vídeo de YouTube y GIF animados en Wikimedia Commons" width="900">
</p>

### Usar

- **En pantalla (por defecto)**: **Lo que estás viendo** muestra lo que tapa el centro de la página: la vista previa de un reel o carrusel de Instagram, el visor de fotos de Wikipedia, el reproductor de YouTube. Llega ya marcado. **También en pantalla** lista el resto de lo visible.
- **Filtros**: En pantalla · Todo · Imágenes · GIF · Vídeo. Lo oculto solo sale en *Todo*.
- **Imágenes, GIF y vídeos directos** se guardan en `Descargas/Grabo/<sitio>/`. Varios archivos a la vez llegan en un solo ZIP. En las imágenes se usa el candidato más grande del `srcset`. Entre los GIF van los mp4 que X usa como GIF.
- **Vídeos** de cualquier web, sea o no una red social: van al motor incluido (yt-dlp + ffmpeg), que el navegador arranca y cierra solo. Sirve para archivos directos, streaming HLS y DASH, reproductores incrustados de otra web y páginas de YouTube, Instagram, TikTok, X, Facebook, Vimeo, Twitch, Reddit, Pinterest, Threads, Dailymotion y las demás que conoce yt-dlp. Cada vídeo baja en hasta 16 trozos a la vez, tres vídeos en paralelo, y se une al final. **Instagram** usa la sesión que ya tienes abierta en la pestaña.
- **Calidad**: la mejor disponible por defecto, o un límite de 4K a 360p. Se recuerda.
- **Selección**: marca las miniaturas que quieras y pulsa **Descargar (N)**; la **↓** de una miniatura baja solo esa. **Elegir** marca de un clic lo abierto, todo, solo los vídeos, solo las imágenes o nada.
- **Actualizar**: el panel se relee solo al cambiar de pestaña, al cambiar la URL y cuando el ratón vuelve al panel. **↻** lo fuerza.
- **Atajo**: `Alt+Shift+A` (cámbialo en `chrome://extensions/shortcuts`).

### Cómo funciona

- **Lectura**: en cada lectura, `panel.js` inyecta `medios.js` y `recolector.js` en la pestaña activa. El recolector reúne `<img>` (con `srcset` y `<picture>`), `<video>` y su póster, reproductores incrustados, fondos CSS, enlaces a archivos de medios y las etiquetas `og:image`/`og:video`. Descarta iconos y avatares de menos de 64 px y las URL repetidas.
- **Lo abierto**: un diálogo visible que tapa el centro de la pantalla (vista previa de Instagram, lightbox) o, si no, el bloque con medios que está en el centro. Dentro de él solo cuenta como visible lo que cae en su recuadro, así que las otras fotos de un carrusel quedan fuera. Un aviso de cookies no cuenta como abierto.
- **Orden**: primero lo abierto, luego lo visible, después lo más cercano al centro y lo más grande. Hasta 800 elementos por página.
- **Nombres de archivo**: salen de la URL, sin caracteres especiales ni de control. Solo se respeta una extensión de medio (`jpg`, `png`, `gif`, `webp`, `avif`, `bmp`, `mp4`, `webm`, `mov`, `m4v`, `ogv`); cualquier otra, como `.exe`, recibe la extensión de su tipo.
- **Streaming**: `background.js` anota en memoria las listas HLS/DASH que pide cada pestaña, y el motor las baja cuando yt-dlp no conoce la web. El motor habla por Native Messaging: no abre ningún puerto y solo lo puede usar esta extensión.
- **Seguridad**: el recolector descarta las URL que apuntan a la red interna (`localhost`, `127.*`, `10.*`, `192.168.*`, `172.16-31.*`, `169.254.*` y hosts sin punto) salvo que sean el mismo host de la página, y las URL enormes (más de 8.192 caracteres, 2 MB en imágenes `data:`). Una web no puede hacer que Grabo pida cosas a tu router o a un servicio de metadatos en la nube. Solo se aceptan URL `http`, `https` y `data:image`.
- **Permisos**:
  - `sidePanel`: el panel.
  - `scripting`: inyectar el recolector en la pestaña activa.
  - `downloads`: guardar los archivos en `Descargas/Grabo/`.
  - `nativeMessaging`: hablar con el motor de tu equipo.
  - `webRequest`: ver qué listas de vídeo pide la página. Solo observa; no cambia ni bloquea nada.
  - `storage`: guardar esas listas en memoria hasta que cambia la página o se cierra el navegador.
  - `<all_urls>` (acceso a sitios): hace falta para releer la pestaña activa cuando cambia, sin que hagas clic. El precio es que Grabo puede leer cualquier página que visites mientras esté instalado; solo lista medios y vídeos en streaming, y no envía nada a ningún sitio salvo al motor de tu propio equipo y, para un vídeo de Instagram, su número al propio Instagram. Con el panel abierto, el motor lee por adelantado la página del vídeo abierto, así que contacta con ese sitio antes del clic; no guarda nada hasta que pulsas el botón.
  - El permiso `tabs` no se pide.

### Límites

- El motor necesita Windows, Python, ffmpeg y abrir `motor\instalar.bat` una vez. Sin él siguen bajando las imágenes, los GIF y los archivos mp4/webm directos, y el panel dice qué falta.
- No se pueden bajar vídeos con DRM (Netflix, Disney+…), emisiones en directo ni vídeos que exigen iniciar sesión en el sitio (salvo Instagram). Vimeo ya pide cuenta en muchos vídeos.
- Chrome no deja leer algunas páginas: ajustes, la tienda, PDF y la pestaña nueva. El panel lo dice.
- Grabo lista lo que la página ya cargó. Lo que se carga solo al desplazarse o al hacer clic aparece al leer de nuevo (**↻**).
- En Instagram hace falta tener la sesión abierta: sin ella responde 401. La prueba automática usa una página simulada; el sitio real se comprobó a mano con dos reels y puede cambiar sin aviso.
- Panel lateral y Edge: las pruebas de punta a punta y las capturas se hicieron con la extensión cargada en Edge.

### Archivos

| Archivo | Qué hace |
| --- | --- |
| `manifest.json` | Manifest V3: panel lateral, atajo `Alt+Shift+A` y permisos |
| `background.js` | hace que el icono abra el panel lateral y anota las listas de vídeo de cada pestaña |
| `motor/` | el motor de vídeo (`motor.py`), su instalador y su prueba |
| `panel.html/css/js` | el panel: filtros, miniaturas, selección, descargas y llamadas al motor |
| `medios.js` | funciones puras: plataformas, mejor `srcset`, tipo, streaming, red interna, orden y nombres de archivo |
| `zip.js` | junta varias descargas en un solo ZIP, sin librerías |
| `recolector.js` | se inyecta en la página: localiza lo abierto y reúne todos los medios |
| `fonts/` | Bricolage Grotesque 800 y Hanken Grotesk, con su licencia |
| `iconos/` | `grabo.svg` y los iconos PNG |
| `marca/` | logo, tokens, manual de marca y vídeo |
| `test/` | pruebas unitarias, de punta a punta, en webs reales y capturas |
| `docs/` | la [web](https://eyver.my/grabo/), las imágenes del README (`docs/imagenes/`) y lo que las genera (`docs/fuente/`) |

## Biblioteca local

Pasa el cursor sobre una imagen, GIF, vídeo o audio para añadir un marcador a una carpeta, transcribir el audio a un TXT con el nombre del medio o descargarlo. En vídeos puedes elegir entre el original y solo el audio en MP3. Abre **Biblioteca** desde el panel lateral para crear carpetas, buscar y localizar tus archivos. Para guardar texto, selecciónalo y elige **Guardar selección en Grabo** con el clic derecho. Se guarda en la carpeta activa.

La Biblioteca conserva marcadores y textos seleccionados. Las transcripciones quedan en `Descargas/Grabo/Biblioteca`. Al terminar una descarga se abre su carpeta. Si actualizas Grabo, ejecuta de nuevo `motor/instalar.bat` para convertir a MP3 y transcribir. Cada modelo se descarga la primera vez que lo usas. La transcripción se ejecuta en tu equipo.

En **Biblioteca** puedes seleccionar toda una carpeta, mover o quitar varias entradas y eliminar una carpeta conservando su contenido en otra. Quitar entradas conserva los archivos descargados.

En YouTube, el botón de voz ofrece las pistas del creador, automáticas y las traducciones disponibles. Guarda TXT o SRT sin bajar el vídeo. La transcripción local ofrece un modo rápido (Whisper Tiny) y otro más preciso (Whisper Base).

## Marca

<p align="center">
  <a href="./marca/video/grabo-es.mp4"><img src="./marca/video/grabo-es.webp" alt="Ver el vídeo" width="900"></a>
  <br><a href="./marca/video/grabo-es.mp4">▶ Ver el vídeo</a>
</p>

**Grabo**, de grabar: lo que hace un botón de grabación y lo que se hace en un disco. El símbolo es ese botón con una ranura: lo que ves baja por ella y se queda en tu disco. Es el icono de la extensión, la marca de lo elegido en el panel y, en grande, la única ilustración.

<p align="center">
  <img src="./docs/imagenes/paleta-es.png" alt="Paleta de Grabo: Punto, Enlace, Tinta, Gris, Línea, Papel y Blanco" width="760">
</p>

- **Archivos**: [logo y símbolo](./marca/logo) (SVG y PNG, en claro, oscuro y una tinta), [tokens](./marca/tokens) (CSS, SCSS, DTCG, Tailwind), [manual de marca en PDF, en inglés](./marca/manual/grabo-guidelines.pdf) y [anuncios](./docs/imagenes/anuncios) en tres tamaños.
- **Color**: un solo naranja, el **punto** `#F94A16`, para el símbolo y el botón principal, siempre con texto en tinta encima (5:1). Como texto se oscurece a `#D03908` (4,9:1 sobre blanco). Tinta `#1B1A17`, gris `#5B5351`, línea `#E8E5E5`, papel `#F5F2F2`.
- **Modo oscuro**: el panel sigue al navegador: fondo `#140E0C`, superficies `#211A18` y `#312927`, texto `#FCFAF9`.
- **Tipografía**: Bricolage Grotesque 800 para el nombre y los titulares, siempre en minúsculas en el logo; Hanken Grotesk para todo lo demás. Van incluidas en [`fonts/`](fonts/).

## Tecnología

| Capa | Elección |
| --- | --- |
| Extensión | Chrome Manifest V3, JavaScript sin framework ni build |
| Interfaz | Panel lateral, CSS sin framework, claro y oscuro; Bricolage Grotesque y Hanken Grotesk |
| Descargas | `chrome.downloads` y un motor en Python (yt-dlp, ffmpeg) por Native Messaging, en `Descargas/Grabo/<sitio>/` |
| Pruebas unitarias | `node --test test/`, sin dependencias |
| De punta a punta | Playwright con la extensión real cargada en Edge |

## Instalar

1. Descarga [`grabo.zip`](https://github.com/eyvercv/grabo/releases/latest/download/grabo.zip) y descomprímelo en una carpeta que vayas a conservar (o clona este repositorio).
2. Abre `chrome://extensions` y activa **Modo de desarrollador**.
3. **Cargar descomprimida** → elige la carpeta descomprimida.
4. Para los vídeos, abre una vez `motor\instalar.bat` (necesita [Python](https://www.python.org/downloads/)) y vuelve a cargar la extensión. No hay que dejar nada encendido.
5. Pulsa el icono de Grabo o `Alt+Shift+A` para abrir el panel.

Si vienes de la versión 1.5.0 o anterior: Quita la anterior y carga la carpeta nueva; desde la 1.5.0 conserva el identificador y el motor, que solo necesita `motor\instalar.bat` otra vez si mueves su carpeta. Las descargas nuevas van a `Descargas/Grabo/`; la carpeta anterior se queda donde está.

Pruebas de las funciones puras: `node --test test/`. Motor: `python motor/test_motor.py`. De punta a punta, con la extensión real en Edge y descargas reales: `PLAYWRIGHT_DIR=<carpeta con playwright> node test/e2e.mjs`. En diez webs reales: `PLAYWRIGHT_DIR=<carpeta con playwright> node test/sitios.mjs`. Capturas: `PLAYWRIGHT_DIR=<carpeta con playwright> node test/capturas.mjs`. Las imágenes del README se regeneran con `node docs/fuente/generar.mjs`.

No hay claves ni cuentas en este repositorio: la extensión no usa servidor propio.

## Créditos y licencia

Hecho por **eyvercv** ([@eyvercv](https://github.com/eyvercv)). Bricolage Grotesque y Hanken Grotesk son fuentes abiertas ([SIL OFL](fonts/OFL.txt)). Las capturas son reales, de páginas públicas: Wikipedia (foto de un pavo real de Wilfredo Rodríguez, CC0), YouTube (*Big Buck Bunny*, Blender Foundation) y Wikimedia Commons.
