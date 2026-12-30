@echo off
setlocal
cd /d "%~dp0"
set "OLLAMA_HOST=http://127.0.0.1:11434"
where ollama >nul 2>nul || (echo Install Ollama and start it before running this launcher. & pause & exit /b 1)
set "PY=python"
where py >nul 2>nul && set "PY=py"
%PY% continuity.py --home "%~dp0memory" --build --chat
if errorlevel 1 pause
