@echo off
chcp 65001 >nul
cd /d "%~dp0"
title AIGO Studio
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0admin\launcher.ps1" %*
if errorlevel 1 pause
