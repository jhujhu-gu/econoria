# ECONORIA MVP-05.0.1 Windows 驗證腳本（只在本機執行；不部署、不連正式 Firebase、不上傳任何東西）
# 由「執行全部驗證.bat」呼叫。所有輸出寫到 <專案>\validation-logs\<時間>\，最後產生 SUMMARY.txt。
param([switch]$SkipE2E)
$ErrorActionPreference = 'Continue'
$proj = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $proj
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$logDir = Join-Path $proj "validation-logs\$stamp"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$summary = New-Object System.Collections.Generic.List[string]
Write-Host 'ECONORIA MVP-05.0.1 Windows 驗證：只在本機執行，不會部署、不會連線正式 Firebase。第一次需要下載套件與模擬器（約 10～20 分鐘）。' -ForegroundColor Yellow
$summary.Add("ECONORIA MVP-05.0.1 Windows 驗證  $stamp")
$summary.Add("專案位置：$proj")
$summary.Add("電腦：$env:COMPUTERNAME  Windows：$([Environment]::OSVersion.VersionString)")
$summary.Add('')

function Step([string]$name, [string]$file, [string]$cmd) {
  Write-Host ''
  Write-Host "==== $name ====" -ForegroundColor Cyan
  $log = Join-Path $logDir $file
  $start = Get-Date
  cmd /c "$cmd > `"$log`" 2>&1"
  $code = $LASTEXITCODE
  $sec = [int]((Get-Date) - $start).TotalSeconds
  Get-Content -LiteralPath $log -Tail 15 -Encoding UTF8 | ForEach-Object { Write-Host "  $_" }
  $res = if ($code -eq 0) { '通過' } else { "失敗（代碼 $code）" }
  Write-Host "  → $res（$sec 秒）" -ForegroundColor ($(if ($code -eq 0) { 'Green' } else { 'Red' }))
  $script:summary.Add(("{0,-28} {1}  （{2} 秒，紀錄：{3}）" -f $name, $res, $sec, $file))
  return $code
}

# ---- 0. 安全檢查：只允許 Emulator 模擬專案 demo-econoria ----
$rc = Get-Content -LiteralPath (Join-Path $proj '.firebaserc') -Raw
$pk = Get-Content -LiteralPath (Join-Path $proj 'package.json') -Raw
if ($rc -notmatch '"demo-econoria"' -or $rc -match '"econoria"' -or ($pk -match 'firebase deploy')) {
  Write-Host '安全檢查失敗：驗證工具只能使用 demo-econoria 模擬專案。已停止，沒有執行任何測試。' -ForegroundColor Red
  $summary.Add('✗ 安全檢查失敗（Firebase 專案不是 demo-econoria），已停止'); $summary | Out-File -LiteralPath (Join-Path $logDir 'SUMMARY.txt') -Encoding utf8; exit 1
}
$summary.Add('安全檢查：✓ 只使用 Firebase Emulator 模擬專案 demo-econoria（不連線正式 Firebase）')

# ---- 1. 環境 ----
$node = (cmd /c 'node -v' 2>$null); $npm = (cmd /c 'npm -v' 2>$null)
$java = (cmd /c 'java -version 2>&1' | Select-Object -First 1)
$summary.Add("Node.js：$node（需要 22.18 以上）")
$summary.Add("npm：$npm")
$summary.Add("Java：$java（Firebase Emulator 需要；建議 21）")
$summary.Add('')
if (-not $node) { $summary.Add('✗ 找不到 Node.js，停止。請先安裝 Node.js 22 LTS。'); $summary | Out-File -LiteralPath (Join-Path $logDir 'SUMMARY.txt') -Encoding utf8; Write-Host '找不到 Node.js' -ForegroundColor Red; exit 1 }
$v = $node.TrimStart('v').Split('.'); if ([int]$v[0] -lt 22 -or ([int]$v[0] -eq 22 -and [int]$v[1] -lt 18)) { $summary.Add('⚠ Node.js 版本太舊（需要 22.18 以上），TypeScript 測試可能無法執行。') }

# ---- 2. 安裝套件（第一次會產生 package-lock.json，請保留） ----
if (Test-Path -LiteralPath (Join-Path $proj 'package-lock.json')) { $null = Step '安裝套件（npm ci）' '01-npm-install.log' 'npm ci --no-audit --no-fund' }
else { $null = Step '安裝套件（npm install）' '01-npm-install.log' 'npm install --no-audit --no-fund' }

# ---- 3. 型別、資料、單元測試 ----
$null = Step 'TypeScript 型別檢查' '02-typecheck.log' 'npm run typecheck'
$null = Step '資料驗證 validate-data' '03-validate-data.log' 'npm run validate:data'
$null = Step '單元測試' '04-unit.log' 'npm test'

# ---- 4. 真正的 Vite 建置 ----
$null = Step 'Vite 教師測試版建置' '05-vite-build-teacher.log' 'npm run build:teacher'
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $SkipE2E -and $chrome) {
  $env:CHROME_PATH = $chrome
  $null = Step 'E2E 遊戲流程（Windows Chrome）' '06-e2e-game.log' 'node tests/e2e/run.mjs'
  $null = Step 'E2E 模擬雲端流程（Windows）' '07-e2e-cloud-mock.log' 'node tests/e2e/cloud.mjs'
} elseif (-not $chrome) { $summary.Add('E2E                          略過：找不到 Google Chrome') }
$null = Step 'Vite 公開學生版建置＋公開檢查' '08-vite-build-public.log' 'npm run build'
if (-not $SkipE2E -and $chrome) { $env:DIST = 'dist'; $null = Step 'E2E 公開版隔離（Windows）' '09-e2e-public.log' 'node tests/e2e/public-cloud.mjs'; Remove-Item Env:DIST }
if (Test-Path -LiteralPath (Join-Path $proj 'dist')) {
  $files = Get-ChildItem -LiteralPath (Join-Path $proj 'dist') -Recurse -File
  $summary.Add(("公開版 dist：{0} 個檔案，{1:N1} MB；teacher.html：{2}" -f $files.Count, (($files | Measure-Object Length -Sum).Sum / 1MB), (Test-Path -LiteralPath (Join-Path $proj 'dist\teacher.html'))))
  Get-ChildItem -LiteralPath (Join-Path $proj 'dist') -Recurse -File | ForEach-Object { $_.FullName.Substring($proj.Length) } | Out-File -LiteralPath (Join-Path $logDir '10-dist-files.txt') -Encoding utf8
}

# ---- 5. Firebase Emulator（第一次會自動下載模擬器，約 100 MB；只在本機執行，專案 demo-econoria） ----
if ($java) {
  $null = Step 'Firestore 安全規則測試（32 項）' '11-rules-test.log' 'npm run test:rules'
  $null = Step 'Emulator 整合測試（Auth＋Firestore）' '12-emulator-integration.log' 'npm run test:emulator'
} else { $summary.Add('Firebase Emulator             略過：找不到 Java（請安裝 Java 21）') }

$summary.Add('')
$summary.Add('package-lock.json：' + $(if (Test-Path -LiteralPath (Join-Path $proj 'package-lock.json')) { '已產生（請保留）' } else { '沒有' }))
$summary | Out-File -LiteralPath (Join-Path $logDir 'SUMMARY.txt') -Encoding utf8
Write-Host ''
Write-Host '================ 驗證結果 ================' -ForegroundColor Yellow
$summary | ForEach-Object { Write-Host $_ }
Write-Host ''
Write-Host "紀錄資料夾：$logDir" -ForegroundColor Yellow
Write-Host '請回到 Claude 對話說「驗證跑完了」，Claude 會直接讀取這個資料夾。'
