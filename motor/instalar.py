"""Instala el motor para el usuario actual: yt-dlp y el registro que deja a la extensión arrancarlo. Se puede repetir."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

NOMBRE = 'com.eyvercv.media_downloader'
EXTENSION = 'bgmalnjilgmdmkkdhghdkcdmdpigclbb'  # sale de "key" en manifest.json: es la misma en cualquier equipo
NAVEGADORES = (r'Google\Chrome', r'Microsoft\Edge', r'BraveSoftware\Brave-Browser', 'Chromium')
AQUI = Path(__file__).resolve().parent


def registrar():
    import winreg
    arranque = AQUI / 'arrancar.bat'
    # cmd lee los .bat en la página de códigos OEM: una ruta con tildes en UTF-8 no arrancaría.
    arranque.write_text(f'@echo off\n"{sys.executable}" "%~dp0motor.py"\n'.replace('%~dp0', '\0').replace('%', '%%').replace('\0', '%~dp0'), encoding='oem')
    manifiesto = AQUI / f'{NOMBRE}.json'
    manifiesto.write_text(json.dumps({
        'name': NOMBRE, 'description': 'Motor de Grabo', 'path': str(arranque),
        'type': 'stdio', 'allowed_origins': [f'chrome-extension://{EXTENSION}/'],
    }, indent=2), encoding='utf-8')
    for navegador in NAVEGADORES:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf'Software\{navegador}\NativeMessagingHosts\{NOMBRE}') as clave:
            winreg.SetValueEx(clave, '', 0, winreg.REG_SZ, str(manifiesto))


if __name__ == '__main__':
    if '--solo-registro' not in sys.argv:
        subprocess.run([sys.executable, '-m', 'pip', 'install', '--user', '--upgrade', '--quiet', 'yt-dlp[default]'], check=True)
        subprocess.run([sys.executable, '-m', 'pip', 'install', '--user', '--quiet', 'faster-whisper'], check=True)
    from motor import ffmpeg
    if not ffmpeg():
        subprocess.run(['winget', 'install', '--id', 'Gyan.FFmpeg', '-e'])
    if not (shutil.which('node') or shutil.which('deno')):  # YouTube lo exige para dar todas las calidades
        subprocess.run(['winget', 'install', '--id', 'DenoLand.Deno', '-e'])
    registrar()
    print('Motor instalado. Vuelve a cargar la extension en chrome://extensions y listo: no hay que abrir nada mas.'
          if ffmpeg() else 'Falta ffmpeg: instalalo con  winget install Gyan.FFmpeg  y repite.')
