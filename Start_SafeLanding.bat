@echo off
title SafeLanding Launcher
cd /d "%~dp0"

set "PY_EXE=C:\Users\LENOVO\AppData\Local\Python\pythoncore-3.14-64\python.exe"
if not exist "%PY_EXE%" set "PY_EXE=python"

echo Starting SafeLanding FastAPI Backend on port 8000...
start "SafeLanding - FastAPI AI Backend" cmd /k ""%PY_EXE%" -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000"

echo Starting SafeLanding Frontend Server on port 5500...
start "SafeLanding - Frontend Server" cmd /k "cd /d "%~dp0frontend" && "%PY_EXE%" -m http.server 5500"

timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:5500/html/index.html"
