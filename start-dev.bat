@echo off
chcp 65001 >nul
title LD AIGO - 本地开发服务器
cd /d "%~dp0"

echo ==========================================
echo   LD AIGO 本地开发服务器
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未找到 Node.js，请先安装 Node.js 22 或更高版本。
    pause
    exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
    echo [提示] 未找到 pnpm，尝试通过 corepack 启用...
    call corepack enable
)

where pnpm >nul 2>nul
if errorlevel 1 (
    echo [错误] 仍未找到 pnpm，请先安装 pnpm。
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [首次运行] 正在安装依赖，请稍候...
    call pnpm install
    if errorlevel 1 (
        echo [错误] 依赖安装失败，请检查网络后重试。
        pause
        exit /b 1
    )
)

set "BLOG_URL=http://localhost:3000/"

rem 如果本机博客已经在运行，直接打开浏览器，避免 Astro 单实例检查报错
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%BLOG_URL%' -TimeoutSec 2; if ($r.StatusCode -eq 200 -and $r.Content -match 'AIGO') { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
    echo 博客已经在本地运行，正在打开浏览器...
    start "" "%BLOG_URL%"
    ping -n 2 127.0.0.1 >nul
    exit /b 0
)

echo.
echo 正在启动服务器，浏览器会自动打开...
echo 关闭此窗口或按 Ctrl+C 即可停止。
echo.
rem --force：清掉可能残留的 Astro dev 实例/锁，避免“Another astro dev server is already running”
call pnpm dev --force --open
if errorlevel 1 (
    echo.
    echo [错误] 启动失败。如果仍提示 Astro dev 被占用，请先运行 pnpm exec astro dev stop 再重试。
)
pause
