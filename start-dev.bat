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

echo.
echo 正在启动服务器，浏览器会自动打开...
echo 关闭此窗口或按 Ctrl+C 即可停止。
echo.
call pnpm dev --open
pause
