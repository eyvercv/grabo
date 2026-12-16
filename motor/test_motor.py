"""python motor/test_motor.py — sin internet: un servidor local con y sin descarga por partes."""
import io
import json
import os
import struct
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import motor

DATOS = os.urandom(9 * motor.TROZO // 2) * 2  # 36 MB: varios trozos y el último incompleto
trozos = []


class Web(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/pista.json3'):
            cuerpo = json.dumps({'events': [
                {'tStartMs': 1200, 'dDurationMs': 1800, 'segs': [{'utf8': 'Hola'}]},
                {'tStartMs': 1450, 'dDurationMs': 1600, 'aAppend': 1, 'segs': [{'utf8': ' mundo'}]},
            ]}).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(cuerpo)))
            self.end_headers()
            self.wfile.write(cuerpo)
            return
        if self.path == '/clip.mp4':
            cuerpo = (Path(__file__).resolve().parents[1] / 'test' / 'clip.mp4').read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'video/mp4')
            self.send_header('Content-Length', str(len(cuerpo)))
            self.end_headers()
            self.wfile.write(cuerpo)
            return
        if self.path.startswith('/falta'):
            return self.send_error(404)
        rango = self.headers.get('Range')
        ini, fin = 0, len(DATOS)
        if rango and 'entero' not in self.path:
            a, b = rango.removeprefix('bytes=').split('-')
            ini, fin = int(a), min(int(b) + 1 if b else len(DATOS), len(DATOS))
            trozos.append((ini, fin))
            self.send_response(206)
            self.send_header('Content-Range', f'bytes {ini}-{fin - 1}/{len(DATOS)}')
        else:
            self.send_response(200)
        self.send_header('Content-Type', 'video/mp4')
        self.send_header('Content-Length', str(fin - ini))
        self.end_headers()
        try:
            self.wfile.write(DATOS[ini:fin])
        except OSError:
            pass

    do_HEAD = do_GET
    def log_message(self, *_): pass


def hablar(*mensajes):
    """Una conversación completa por la misma vía que usa el navegador."""
    entrada = b''.join(struct.pack('<I', len(c)) + c for c in (json.dumps(m).encode() for m in mensajes))
    salida = io.BytesIO()
    motor.servir(io.BytesIO(entrada), salida)
    salida.seek(0)
    finales = {}
    while cabecera := salida.read(4):
        m = json.loads(salida.read(struct.unpack('<I', cabecera)[0]))
        if m['estado'] != 'progreso':
            finales[m['id']] = m
    return finales


with tempfile.TemporaryDirectory() as tmp:
    motor.carpeta_descargas = lambda: Path(tmp)
    srv = ThreadingHTTPServer(('127.0.0.1', 0), Web)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    web = f'http://127.0.0.1:{srv.server_port}'
    base = {'sitio': '../../fuera', 'calidad': 'max', 'titulo': 'cien % (a/b)'}
    r = hablar({'id': 1, 'url': f'{web}/a.mp4', **base}, {'id': 2, 'url': f'{web}/entero.mp4', **base},
               {'id': 3, 'url': f'{web}/falta.mp4', **base}, {'id': 4, 'url': 'file:///c:/windows/win.ini', **base})
    for n in (1, 2):
        archivo = Path(r[n]['archivos'][0])
        assert archivo.read_bytes() == DATOS, 'el archivo unido es idéntico al original'
        assert Path(tmp) in archivo.parents, 'la página no puede escribir fuera de Descargas'
    assert r[1]['archivos'] != r[2]['archivos'], 'dos vídeos con el mismo título no se pisan'
    assert len([t for t in trozos if t[1] - t[0] > 1]) >= 9, 'bajó por trozos'
    assert '404' in r[3]['error'] and r[4]['error'] == 'enlace no válido', r
    for nombre in ('b.mp4', 'entero-b.mp4'):
        corte = threading.Event()
        try:
            motor.bajar({'url': f'{web}/{nombre}', **base}, lambda _: corte.set(), corte)
            raise AssertionError('debía cancelarse')
        except motor.DownloadCancelled:
            pass
    assert not [p for p in Path(tmp).rglob('.parcial-*')], 'sin restos'
    assert motor.conocido('https://www.youtube.com/watch?v=aqz-KE-bpKQ') and not motor.conocido('https://example.com/')
    assert hablar({'id': 0, 'capacidad': True})[0]['version'] == 4
    carpeta = motor.carpeta_biblioteca('Notas de prueba')
    assert carpeta == Path(tmp) / 'Grabo' / 'Biblioteca' / 'Notas de prueba'
    assert motor.carpeta_biblioteca('../../fuera').parent == carpeta.parent
    assert motor.youtube_url('https://youtu.be/arj7oStGLkU?t=80') == 'https://www.youtube.com/watch?v=arj7oStGLkU'
    motor.pistas_youtube = lambda _: ('Entrevista', {
        'es': {'codigo': 'es', 'nombre': 'Español', 'tipo': 'creador', 'idioma': 'es', 'url': f'{web}/pista.json3'},
    })
    peticion = {'url': 'https://www.youtube.com/watch?v=arj7oStGLkU', 'carpeta': 'General'}
    r = hablar({'id': 1, 'modo': 'listar-subtitulos', **peticion},
               {'id': 2, 'modo': 'subtitulos', 'idioma': 'es', 'formato': 'srt', **peticion},
               {'id': 3, 'modo': 'subtitulos', 'idioma': 'es', 'formato': 'txt', **peticion})
    assert r[1]['pistas'] == [{'codigo': 'es', 'nombre': 'Español', 'tipo': 'creador', 'idioma': 'es'}], r
    srt, = map(Path, r[2]['archivos'])
    txt, = map(Path, r[3]['archivos'])
    assert srt.name == 'Entrevista [es].srt'
    assert srt.read_text(encoding='utf-8') == '1\n00:00:01,200 --> 00:00:03,050\nHola mundo\n'
    assert txt.read_text(encoding='utf-8') == 'Hola mundo\n'
    assert r[2]['extractos'] == ['1\n00:00:01,200 --> 00:00:03,050\nHola mundo']
    if motor.ffmpeg():
        vista = hablar({'id': 1, 'modo': 'vista-video', 'url': f'{web}/clip.mp4'})[1]
        assert vista['estado'] == 'listo', vista
        assert vista['preview'].startswith('data:video/mp4;base64,')
    srv.shutdown()
print('Motor OK')
