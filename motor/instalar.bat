@echo off
where python >nul 2>nul || (echo Falta Python: instalalo desde https://www.python.org/downloads/ marcando "Add python.exe to PATH" y repite.& pause & exit /b 1)
python "%~dp0instalar.py" || echo Algo fallo: copia el texto de arriba.
pause
