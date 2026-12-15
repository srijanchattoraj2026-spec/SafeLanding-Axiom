@echo off
title SafeLanding - FastAPI AI Backend
cd /d "%~dp0"

set "PY_EXE=C:\Users\LENOVO\AppData\Local\Python\pythoncore-3.14-64\python.exe"
if not exist "%PY_EXE%" set "PY_EXE=python"

powershell -NoProfile -Command "Start-Process -FilePath '%PY_EXE%' -ArgumentList '-m','http.server','5500','--directory','%~dp0frontend' -WindowStyle Hidden"

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 20;$i++){ try { $null = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/docs' -UseBasicParsing -TimeoutSec 1; break } catch { Start-Sleep -Milliseconds 400 } }; Start-Process 'http://127.0.0.1:5500/html/index.html'"

cd /d "%~dp0backend"
"%PY_EXE%" -m uvicorn main:app --reload --host 0.0.0.0 --port 8000
