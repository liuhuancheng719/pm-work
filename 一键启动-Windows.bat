@echo off
setlocal
chcp 65001 >nul
title PM Workflow Workbench

cd /d "%~dp0"
set "NODE_VERSION=v22.23.5"
set "LOCAL_NODE_DIR=%CD%\.node-runtime"

if exist "%LOCAL_NODE_DIR%\node.exe" (
  set "PATH=%LOCAL_NODE_DIR%;%PATH%"
)

echo ============================================
echo   PM Workflow Workbench - 一键启动 (Windows)
echo ============================================
echo.

call :check_node
if not errorlevel 1 goto :launch

echo [自动准备环境] 未检测到可用的 Node.js（需要 v18.18+）。
echo 正在自动下载免安装版 Node.js %NODE_VERSION% 到本地目录（无需管理员权限）...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-node.ps1" -Version "%NODE_VERSION%" -Dest "%LOCAL_NODE_DIR%"
if errorlevel 1 goto :node_fail

set "PATH=%LOCAL_NODE_DIR%;%PATH%"
call :check_node
if errorlevel 1 goto :node_fail

echo ✓ Node.js %NODE_VERSION% 已就绪（仅保存在当前文件夹，不改动系统环境）。
echo.

:launch
node ".\scripts\launch.mjs"
if errorlevel 1 (
  echo.
  echo 启动过程发生异常，请查看上方提示信息。
  echo.
  pause
  exit /b 1
)
pause
exit /b 0

:check_node
where node >nul 2>&1
if errorlevel 1 exit /b 1
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>18||(a===18&&b>=18)?0:1)" >nul 2>&1
exit /b %errorlevel%

:node_fail
echo.
echo [环境准备失败] 无法自动下载 Node.js，请检查网络连接，或手动安装后重试：
echo   官网下载：https://nodejs.org/
echo.
pause
exit /b 1
