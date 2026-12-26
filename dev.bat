@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="stop" (
    .venv\Scripts\python.exe scripts\dev_windows.py stop
    exit /b
)
uv sync --locked --all-packages || exit /b 1
if not exist apps\web\node_modules\next\dist\bin\next (
    call pnpm install --frozen-lockfile || exit /b 1
)
.venv\Scripts\python.exe scripts\dev_windows.py
exit /b %errorlevel%
