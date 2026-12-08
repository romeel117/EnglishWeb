@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   我靠修仙考上研究生 · 修仙背单词游戏
echo   启动后请访问 http://127.0.0.1:5000
echo ============================================

set PY="%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
if not exist %PY% set PY=python

%PY% app.py
pause
