# Start both MARKETPILOT FastAPI backend and Vite React frontend
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting MARKETPILOT Backend on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; $env:PYTHONPATH='.'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

Write-Host "Starting MARKETPILOT Frontend on http://127.0.0.1:5173 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\frontend'; npm run dev"

Write-Host "MARKETPILOT launching! Open http://127.0.0.1:5173 in your browser." -ForegroundColor Green
