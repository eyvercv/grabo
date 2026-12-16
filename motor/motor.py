"""Motor de Grabo: el navegador lo arranca y lo cierra solo (Native Messaging).

No abre ningún puerto: se habla por stdin/stdout y solo lo puede usar la extensión que figura en su manifiesto.
Cada mensaje es su longitud en 4 bytes (little endian) y un JSON:
  extensión → {id, url, manifiestos, titulo, pagina, sitio, calidad, varios}   |   {cancelar: id}   |   {preparar: {url, pagina}}
  motor     → {id, estado: 'progreso', bytes, total, fase}   |   {id, estado: 'listo', archivos}   |   {id, estado: 'error', error}
"""
import functools
import glob
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote, urlsplit

import yt_dlp
from yt_dlp.downloader import PROTOCOL_MAP
from yt_dlp.downloader.fragment import FragmentFD
from yt_dlp.downloader.http import HttpFD
from yt_dlp.networking import Request
from yt_dlp.utils import DownloadCancelled, DownloadError, sanitize_filename

PARTES = 16  # trozos a la vez por vídeo
A_LA_VEZ = 3  # vídeos a la vez
TROZO = 4 << 20
CALIDADES = {'2160', '1440', '1080', '720', '480', '360'}
VIGENCIA = 600  # s: los enlaces firmados de los sitios suelen durar más; pasado esto se vuelve a leer la página
PREPARADOS = {}  # (url, pagina) → (momento, Future con la página ya leída por yt-dlp, sin elegir formato)


class Rangos(FragmentFD, HttpFD):
    """Un archivo directo, bajado en trozos paralelos que yt-dlp une en orden. Sin soporte del servidor, de una pieza."""

    def real_download(self, destino, info):
        total = self._tamano(info)
        if total < 2 * TROZO:
            return HttpFD.real_download(self, destino, info)
        info = {**info, 'downloader_options': {}}  # YouTube pide partir en 10 MB: aquí ya va partido
        inicios = range(0, total, TROZO)
        ctx = {'filename': destino, 'total_frags': len(inicios)}
        self._prepare_and_start_frag_download(ctx, info)
        trozos = [{'frag_index': n, 'url': info['url'], 'byte_range': {'start': i, 'end': min(i + TROZO, total)}}
                  for n, i in enumerate(inicios, 1)]
        bien = self.download_and_append_fragments(ctx, trozos, info)
        if bien and os.path.getsize(destino) != total:
            raise DownloadError('el archivo quedó incompleto')
        return bien

    def _tamano(self, info):
        """Bytes del archivo si el servidor acepta pedirlo por partes; si no, 0."""
        try:
            with self.ydl.urlopen(Request(info['url'], headers={**(info.get('http_headers') or {}), 'Accept-Encoding': 'identity', 'Range': 'bytes=0-0'})) as r:
                return int(r.headers['Content-Range'].rpartition('/')[2]) if r.status == 206 else 0
        except Exception:  # sin Content-Range, tamaño «*» o petición rechazada: que lo intente la descarga normal
            return 0


unir = FragmentFD.download_and_append_fragments


def unir_y_cerrar(self, ctx, *args, **opciones):
    """Al cancelar, yt-dlp deja abierto el archivo a medias, y Windows no borra un archivo abierto."""
    try:
        return unir(self, ctx, *args, **opciones)
    finally:
        ctx['dest_stream'].close()


FragmentFD.download_and_append_fragments = unir_y_cerrar
# shortcut: PROTOCOL_MAP y FragmentFD son internos de yt-dlp; si una versión nueva los cambia, falla motor/test_motor.py.
PROTOCOL_MAP.update(http=Rangos, https=Rangos)


class Mudo:
    def debug(self, _): pass
    info = warning = error = debug


def ffmpeg():
    """El navegador no siempre hereda el PATH completo: se mira también donde lo deja winget."""
    return shutil.which('ffmpeg') or next(iter(glob.glob(os.path.expandvars(
        r'%LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg*\*\bin\ffmpeg.exe'))), None)


def carpeta_descargas():
    """Descargas de Windows, aunque se haya movido de sitio."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders') as k:
            return Path(os.path.expandvars(winreg.QueryValueEx(k, '{374DE290-123F-4565-9164-39C4925E467B}')[0]))
    except (ImportError, OSError):
        return Path.home() / 'Downloads'


def carpeta_sitio(sitio):
    """El sitio lo decide la página: solo vale como nombre de una carpeta, nunca como ruta."""
    limpio = re.sub(r'[^\w.-]', '_', str(sitio or ''))[:60].strip('. ')
    return carpeta_descargas() / 'Grabo' / (limpio or 'pagina')


def carpeta_biblioteca(nombre):
    limpio = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', str(nombre or ''))[:60].strip('. ')
    if re.fullmatch(r'(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\..*)?', limpio, re.I):
        limpio = '_' + limpio
    raiz = (carpeta_descargas() / 'Grabo' / 'Biblioteca').resolve()
    destino = (raiz / (limpio or 'General')).resolve()
    if raiz not in destino.parents:
        raise ValueError('carpeta no válida')
    return destino


def revelar(archivo):
    ruta = Path(archivo).resolve()
    if (carpeta_descargas() / 'Grabo').resolve() not in ruta.parents or not ruta.is_file():
        raise ValueError('el archivo ya no está disponible en Descargas/Grabo')
    if sys.platform == 'win32':
        os.startfile(str(ruta.parent))


@functools.lru_cache(maxsize=1)
def modelo_voz():
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise ValueError('falta el motor de transcripción: vuelve a ejecutar motor\\instalar.bat') from None
    return WhisperModel('base', device='cpu', compute_type='int8')


def transcribir(archivo, cancelado):
    import numpy as np
    programa = ffmpeg()
    if not programa:
        raise ValueError('falta ffmpeg para leer el audio')
    # Entrega PCM a Whisper para usar el mismo decodificador que la conversión MP3.
    audio = subprocess.run(
        [programa, '-nostdin', '-v', 'error', '-i', archivo, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'],
        stdin=subprocess.DEVNULL, capture_output=True,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    )
    if audio.returncode or not audio.stdout:
        raise ValueError('no se pudo leer la pista de audio')
    segmentos, _ = modelo_voz().transcribe(np.frombuffer(audio.stdout, dtype='<f4'), beam_size=1, vad_filter=True)
    lineas = []
    for segmento in segmentos:
        if cancelado.is_set():
            raise DownloadCancelled('cancelada')
        lineas.append(segmento.text.strip())
    if not any(lineas):
        raise ValueError('no se detectó voz en el audio')
    texto = Path(archivo).with_suffix('.txt')
    texto.write_text('\n'.join(lineas) + '\n', encoding='utf-8')
    return texto


def es_web(url):
    return isinstance(url, str) and len(url) <= 8192 and re.match(r'https?://[^\s/]', url) is not None


@functools.cache
def conocido(url):
    """yt-dlp tiene un lector propio para esta página (no el genérico)."""
    return any(ie.suitable(url) for ie in yt_dlp.extractor.gen_extractor_classes() if ie.IE_NAME != 'generic')


def maestro(ydl, urls, cabeceras):
    """De las listas que pidió el reproductor, la última que reúne todas las calidades (el anuncio suele ir antes)."""
    for url in reversed(urls):
        if '.mpd' in url:
            return url
        try:
            with ydl.urlopen(Request(url, headers=cabeceras)) as r:
                if b'#EXT-X-STREAM-INF' in r.read(1 << 20):
                    return url
        except Exception:
            continue
    return urls[0] if urls else None


def opciones_lectura(url, pagina):
    opciones = {'logger': Mudo(), 'color': 'never', 'cachedir': False, 'noplaylist': True, 'socket_timeout': 30,
                'js_runtimes': {'deno': {}, 'node': {}}}
    if es_web(pagina) and pagina != url:  # también para reproductores incrustados que solo abren desde su web
        opciones['http_headers'] = {'Referer': pagina}
    return opciones


def preparar(pedido):
    """Lee de antemano la página del vídeo abierto: al pulsar Descargar solo queda bajar los trozos."""
    url, pagina = pedido.get('url'), pedido.get('pagina')
    if not es_web(url) or not conocido(url):
        return
    ahora = time.monotonic()
    for clave, (momento, _) in list(PREPARADOS.items()):
        if ahora - momento > VIGENCIA:
            PREPARADOS.pop(clave, None)
    if (url, pagina) in PREPARADOS or len(PREPARADOS) >= 20:
        return
    futuro = Future()
    PREPARADOS[(url, pagina)] = (ahora, futuro)

    def leer():
        try:
            with yt_dlp.YoutubeDL(opciones_lectura(url, pagina)) as ydl:
                futuro.set_result(ydl.extract_info(url, download=False, process=False))
        except Exception as e:
            futuro.set_exception(e)
    threading.Thread(target=leer, daemon=True).start()


def preparado(url, pagina):
    """La página leída de antemano, si sigue vigente; si falló o caducó, None (se lee de nuevo)."""
    momento, futuro = PREPARADOS.pop((url, pagina), (0, None))
    if not futuro or time.monotonic() - momento > VIGENCIA:
        return None
    try:
        return futuro.result(timeout=60)
    except Exception:
        return None


def guardar(origen, carpeta):
    """Mueve el archivo terminado sin pisar otro con el mismo nombre."""
    origen, n = Path(origen), 0
    while True:
        destino = carpeta / f'{origen.stem}{f" ({n})" if n else ""}{origen.suffix}'
        try:
            destino.touch(exist_ok=False)
        except FileExistsError:
            n += 1
            continue
        os.replace(origen, destino)
        return str(destino)


def explicar(error):
    t = re.sub(r'\x1b\[[\d;]*m', '', str(error))
    for patron, texto in (
        (r'DRM', 'el vídeo está protegido con DRM'),
        (r'emisión en directo', 'es una emisión en directo'),
        (r'log ?in|sign in|account|cookies|private|HTTP Error 401', 'el sitio pide iniciar sesión o el vídeo es privado'),
        (r'geo|your country|your location', 'el vídeo no está disponible en tu país'),
        (r'Unsupported URL|No video formats|no video|unknown_video', 'no hay ningún vídeo que se pueda bajar en esa página'),
        (r'ffmpeg', 'falta ffmpeg para unir vídeo y audio: abre motor\\instalar.bat'),
        (r'HTTP Error (\d+)', None),
        (r'getaddrinfo|timed? ?out|Connection|SSL', 'se cortó la conexión con el sitio'),
    ):
        if m := re.search(patron, t, re.I):
            return texto or f'el sitio respondió con error {m[1]}'
    return re.sub(r'^ERROR:\s*(\[[^\]]+\]\s*)?', '', t).splitlines()[0][:160] if t.strip() else 'error desconocido'


def bajar(pedido, avisar, cancelado):
    """Baja un pedido y devuelve las rutas finales."""
    url, titulo, pagina = pedido.get('url'), pedido.get('titulo'), pedido.get('pagina')
    listas = [u for u in (pedido.get('manifiestos') or [])[-12:] if es_web(u)]
    if cancelado.is_set():
        raise DownloadCancelled('cancelada')
    if not es_web(url):
        raise DownloadError('enlace no válido')
    calidad = str(pedido.get('calidad'))
    modo = pedido.get('modo')
    destino = carpeta_biblioteca(pedido['carpeta']) if 'carpeta' in pedido else carpeta_sitio(pedido.get('sitio'))
    if modo == 'audio' and not ffmpeg():
        raise DownloadError('falta ffmpeg para convertir a MP3: abre motor\\instalar.bat')
    destino.mkdir(parents=True, exist_ok=True)
    hechos, cuenta = [], {'total': 0, 'bytes': {}, 'aviso': 0.0}

    def filtro(info, *, incomplete=False):
        if info.get('is_live'):
            raise DownloadError('es una emisión en directo')
        if not incomplete:
            cuenta['total'] += sum(f.get('filesize') or f.get('filesize_approx') or 0 for f in info.get('requested_formats') or [info])

    def progreso(d):
        if cancelado.is_set():
            raise DownloadCancelled('cancelada')
        cuenta['bytes'][d['filename']] = d.get('downloaded_bytes') or 0
        if time.monotonic() - cuenta['aviso'] < .2:
            return
        cuenta['aviso'] = time.monotonic()
        bajado = sum(cuenta['bytes'].values())
        total = cuenta['total'] or d.get('total_bytes') or d.get('total_bytes_estimate') or 0
        avisar({'estado': 'progreso', 'bytes': bajado, 'total': max(int(total), bajado) if total else 0, 'fase': 'bajando'})

    def uniendo(d):
        if cancelado.is_set():
            raise DownloadCancelled('cancelada')
        if d['status'] == 'started' and d['postprocessor'] != 'MoveFiles':
            avisar({'estado': 'progreso', 'bytes': 1, 'total': 1, 'fase': 'uniendo'})

    with tempfile.TemporaryDirectory(prefix='.parcial-', dir=destino, ignore_cleanup_errors=True) as temporal:
        def intentar(enlace, propio):
            titulo_salida = titulo
            if modo == 'transcribir' and not propio:
                archivo = Path(unquote(urlsplit(enlace or url).path)).name
                if not pedido.get('titulo_publicacion') and re.search(
                        r'\.(mp4|webm|mov|m4v|mkv|mp3|m4a|wav|ogg|opus|flac|aac|aiff)$', archivo, re.I):
                    titulo_salida = Path(archivo).stem
                else:
                    titulo_salida = pedido.get('titulo_publicacion') or titulo_salida
            # La página decide el título: se limpia y va como texto, sin que se lea como plantilla.
            nombre = '%(title).80B' if propio or not titulo_salida else sanitize_filename(str(titulo_salida)).replace('%', '%%')[:80]
            sufijo = '' if modo == 'transcribir' else '%(height& {}p|)s' + (' [%(id).30B]' if propio else '')
            opciones = {
                **opciones_lectura(enlace, pagina), 'noprogress': True, 'windowsfilenames': True,
                'outtmpl': f'{nombre}{sufijo}.%(ext)s', 'paths': {'home': temporal},
                'playlist_items': '1:20' if pedido.get('varios') else '1',
                # La mayor resolución manda; a igual resolución, lo que reproduce cualquier equipo.
                'format_sort': [f'res:{calidad}' if calidad in CALIDADES else 'res', 'fps', 'vcodec:h264', 'acodec:aac'],
                'merge_output_format': 'mp4', 'ffmpeg_location': ffmpeg(),
                'concurrent_fragment_downloads': PARTES, 'skip_unavailable_fragments': False,
                'retry_sleep_functions': {'fragment': lambda n: min(2 ** n / 2, 8), 'http': lambda n: min(2 ** n / 2, 8)},
                'match_filter': filtro, 'progress_hooks': [progreso], 'postprocessor_hooks': [uniendo], 'post_hooks': [hechos.append],
            }
            if modo in ('audio', 'transcribir'):
                opciones['format'] = 'bestaudio/best'
            if modo == 'audio':
                opciones['postprocessors'] = [{'key': 'FFmpegExtractAudio', 'preferredcodec': 'mp3', 'preferredquality': '192'}]
            with yt_dlp.YoutubeDL(opciones) as ydl:
                if enlace is None:
                    enlace = maestro(ydl, listas, opciones.get('http_headers', {}))
                info = preparado(enlace, pagina) if propio else None
                ydl.process_ie_result(info, download=True) if info else ydl.extract_info(enlace)
            if not hechos:
                raise DownloadError('no video')
            if any(h.endswith('.unknown_video') for h in hechos):
                raise DownloadError('unknown_video')

        # Sitio conocido: su página da el mejor resultado. En el resto, primero lo que ya pidió su reproductor.
        propio = conocido(url)
        intentos = [(url, propio)] + ([(None, False)] if listas else [])
        if not propio:
            intentos.reverse()
        fallo = None
        for enlace, con_lector in intentos:
            try:
                hechos.clear()
                cuenta.update(total=0, bytes={})
                intentar(enlace, con_lector)
                break
            except Exception as e:
                if cancelado.is_set():
                    raise DownloadCancelled('cancelada') from None
                fallo = fallo or e
        else:
            raise fallo
        if modo == 'transcribir':
            avisar({'estado': 'progreso', 'fase': 'transcribiendo'})
            hechos = [transcribir(h, cancelado) for h in hechos]
        return [guardar(h, destino) for h in hechos]


def servir(entrada, salida):
    """Atiende a la extensión hasta que cierra la conexión; lo que esté a medias se termina."""
    cerrojo, trabajos = threading.Lock(), {}

    def enviar(mensaje):
        cuerpo = json.dumps(mensaje).encode()
        with cerrojo:
            try:
                salida.write(struct.pack('<I', len(cuerpo)) + cuerpo)
                salida.flush()
            except OSError:
                pass  # el panel se cerró: la descarga sigue

    def trabajo(pedido):
        ident = pedido['id']
        try:
            if 'revelar' in pedido:
                revelar(pedido['revelar'])
                archivos = []
            else:
                archivos = bajar(pedido, lambda m: enviar({'id': ident, **m}), trabajos[ident])
                if pedido.get('abrir') and archivos:
                    try:
                        revelar(archivos[0])
                    except (OSError, ValueError):
                        pass
            enviar({'id': ident, 'estado': 'listo', 'archivos': archivos})
        except Exception as e:
            enviar({'id': ident, 'estado': 'error', 'error': 'cancelada' if trabajos[ident].is_set() else explicar(e)})
        finally:
            trabajos.pop(ident, None)

    def leer(n):
        datos = b''
        while len(datos) < n and (trozo := entrada.read(n - len(datos))):
            datos += trozo
        return datos if len(datos) == n else None

    with ThreadPoolExecutor(A_LA_VEZ) as grupo:
        while cabecera := leer(4):
            if (cuerpo := leer(struct.unpack('<I', cabecera)[0])) is None:
                break
            mensaje = json.loads(cuerpo)
            if mensaje.get('capacidad') is True:
                enviar({'id': mensaje.get('id'), 'estado': 'listo', 'version': 2})
            elif 'preparar' in mensaje:
                preparar(mensaje['preparar'])
            elif 'cancelar' in mensaje:
                if corte := trabajos.get(mensaje['cancelar']):
                    corte.set()
            elif 'revelar' in mensaje and 'id' not in mensaje:
                try:
                    revelar(mensaje['revelar'])
                except (OSError, ValueError):
                    pass
            elif isinstance(mensaje.get('id'), int):
                trabajos[mensaje['id']] = threading.Event()
                grupo.submit(trabajo, mensaje)


if __name__ == '__main__':
    # stdin y stdout son del navegador: nadie más (yt-dlp, ffmpeg, un print) puede leer ni escribir ahí.
    entrada, salida = os.fdopen(os.dup(0), 'rb'), os.fdopen(os.dup(1), 'wb')
    nulo = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(nulo, fd)
    sys.stdout = sys.stderr = open(os.devnull, 'w')
    servir(entrada, salida)
