@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem ============================================================
rem  生产部署启动脚本（waitress）
rem  请先设置环境变量再运行本脚本，例如：
rem    set XIANXIA_SECRET=请替换成随机长串
rem    set XIANXIA_HOST=0.0.0.0
rem    set XIANXIA_PORT=8000
rem ============================================================
if "%XIANXIA_SECRET%"=="" (
  echo [警告] 未设置 XIANXIA_SECRET，使用默认密钥仅适合测试！
)
set PY="%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
if not exist %PY% set PY=python

%PY% server.py
pause
