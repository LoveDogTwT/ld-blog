#requires -version 5.1
param(
	[switch]$NoBrowser
)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$url = "http://127.0.0.1:4400/"
$healthUrl = "${url}api/session"
$host.UI.RawUI.WindowTitle = "AIGO Studio · 博客发布控制台"
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Write-Brand {
	Clear-Host
	Write-Host ""
	Write-Host "  AIGO Studio" -ForegroundColor Cyan
	Write-Host "  本地博客发布控制台" -ForegroundColor DarkGray
	Write-Host "  ----------------------------------------" -ForegroundColor DarkCyan
	Write-Host ""
}

function Test-Admin {
	try {
		$response = Invoke-WebRequest -UseBasicParsing -Uri $healthUrl -TimeoutSec 1
		return $response.StatusCode -eq 200
	} catch {
		return $false
	}
}

Write-Brand

if (Test-Admin) {
	Write-Host "  管理台已经在运行。" -ForegroundColor Green
	if (-not $NoBrowser) {
		Write-Host "  正在打开浏览器..." -ForegroundColor DarkGray
		Start-Process $url
	}
	Start-Sleep -Milliseconds 800
	exit 0
}

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
	Write-Host "  没有找到 Node.js。" -ForegroundColor Red
	Write-Host "  请先安装 Node.js，或在项目目录执行 pnpm install。" -ForegroundColor DarkGray
	Write-Host ""
	exit 1
}

$openWhenReady = Join-Path $PSScriptRoot "launcher-open.ps1"
$waiter = $null
if (-not $NoBrowser) {
	$waiter = Start-Process -FilePath "powershell.exe" `
		-ArgumentList @(
			"-NoProfile",
			"-ExecutionPolicy", "Bypass",
			"-File", "`"$openWhenReady`"",
			"-Url", $url,
			"-HealthUrl", $healthUrl
		) `
		-WindowStyle Hidden `
		-PassThru
}

Write-Host "  正在启动本地管理台..." -ForegroundColor Yellow
Write-Host "  服务就绪后会自动打开浏览器。" -ForegroundColor DarkGray
Write-Host "  关闭这个窗口即可停止服务。" -ForegroundColor DarkGray
Write-Host ""
Write-Host "  ----------------------------------------" -ForegroundColor DarkCyan
Write-Host ""

try {
	& $node.Source "admin/server.mjs"
	$exitCode = $LASTEXITCODE
} catch {
	$exitCode = 1
	Write-Host ""
	Write-Host "  管理台启动失败。" -ForegroundColor Red
	Write-Host "  $($_.Exception.Message)" -ForegroundColor DarkGray
} finally {
	if ($waiter -and -not $waiter.HasExited) {
		Stop-Process -Id $waiter.Id -Force -ErrorAction SilentlyContinue
	}
}

if ($exitCode -ne 0) {
	Write-Host ""
	Write-Host "  如果没有看到具体错误，请确认依赖已安装：" -ForegroundColor DarkGray
	Write-Host "  pnpm install" -ForegroundColor White
	Write-Host ""
}

exit $exitCode
