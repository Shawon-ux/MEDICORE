@echo off
REM Builds the frontend (first run) and starts MediCore on http://localhost:8000
cd /d %~dp0
if not exist frontend\node_modules (cd frontend && call npm install && cd ..)
if not exist frontend\dist (cd frontend && call npm run build && cd ..)
if not exist backend\.venv (python -m venv backend\.venv && backend\.venv\Scripts\pip install -r backend\requirements.txt)
cd backend
.venv\Scripts\python -m uvicorn app.main:app --port 8000
