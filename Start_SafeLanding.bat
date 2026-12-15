@echo off
title SafeLanding - FastAPI AI Backend and UI Launcher
cd /d "C:\Users\LENOVO\SafeLanding"
echo Starting SafeLanding FastAPI Backend...
start "" "C:\Users\LENOVO\SafeLanding\frontend\html\index.html"
"C:\Users\LENOVO\AppData\Local\Python\pythoncore-3.14-64\python.exe" -m uvicorn main:app --app-dir backend --reload --host 0.0.0.0 --port 8000
pause
