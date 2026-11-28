# ECONORIA T9／T10 真實雲端驗收（本機 http://localhost:8765，連線正式專案 econoria；只用測試帳號與合成驗收題）
$ErrorActionPreference = 'Continue'
$proj = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $proj
if (-not (Test-Path -LiteralPath (Join-Path $proj 'node_modules\.bin\vite.cmd'))) { Write-Host '找不到開發套件，請先執行 tools\windows-validation\執行全部驗證.bat 一次。' -ForegroundColor Red; exit 1 }
Write-Host 'ECONORIA 雲端驗收版（本機）' -ForegroundColor Yellow
Write-Host '連線：正式 Firebase 專案 econoria（安全規則已部署）。請只用測試帳號、只建立「【測試】合成驗收班」。'
Write-Host '學生頁只會出現合成驗收題（SYN-…），不是教學內容。'
Write-Host ''
Write-Host '==== 1/3 建置教師測試版（Vite） ====' -ForegroundColor Cyan
cmd /c "npm run build:teacher" | Out-Host
if ($LASTEXITCODE -ne 0) { Write-Host '建置失敗，請告訴 Claude「驗收版建置失敗」。' -ForegroundColor Red; exit 1 }
Write-Host '==== 2/3 套用雲端驗收設定 ====' -ForegroundColor Cyan
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'acceptance-cloud.json') -Destination (Join-Path $proj 'dist\data\config\cloud.json') -Force
Write-Host '已啟用雲端（只在這份本機 dist；原始碼與公開版仍是關閉）。'
Write-Host '==== 3/3 啟動本機伺服器 ====' -ForegroundColor Cyan
$server = Start-Process -FilePath 'node' -ArgumentList @('scripts/serve-dist.mjs', 'dist', '--port', '8765') -PassThru -NoNewWindow
Start-Sleep -Seconds 2
Start-Process 'http://localhost:8765/econoria/teacher.html'
Start-Process 'http://localhost:8765/econoria/?synthetic=1'
Write-Host ''
Write-Host '已開啟兩個分頁：' -ForegroundColor Green
Write-Host '  教師管理中心  http://localhost:8765/econoria/teacher.html'
Write-Host '  學生遊戲      http://localhost:8765/econoria/?synthetic=1'
Write-Host ''
Write-Host '測試完畢後，在這個視窗按任意鍵即可關閉伺服器。'
$null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
