# ECONORIA T8：部署 Firestore 安全規則到正式專案 econoria（需老師輸入確認）
$ErrorActionPreference = 'Continue'
$proj = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $proj
$logDir = Join-Path $proj 'deploy-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (-not (Test-Path -LiteralPath (Join-Path $proj 'node_modules\.bin\firebase.cmd'))) { Write-Host '找不到 firebase 工具，請先執行 tools\windows-validation\執行全部驗證.bat 一次。' -ForegroundColor Red; exit 1 }
# 互動式指令（登入、部署可能會詢問問題）：直接在視窗執行，不轉存
function Run([string]$title, [string]$cmd) {
  Write-Host ''
  Write-Host "==== $title ====" -ForegroundColor Cyan
  # 輸出直接顯示在視窗（Out-Host），函式只回傳結束代碼
  cmd /c $cmd | Out-Host
  return [int]$LASTEXITCODE
}
# 查詢指令：輸出存成紀錄檔（UTF-8），供 Claude 讀取
function Log([string]$title, [string]$cmd, [string]$file) {
  Write-Host ''
  Write-Host "==== $title ====" -ForegroundColor Cyan
  $out = (cmd /c "$cmd 2>&1") -join "`r`n"
  Write-Host $out
  $out | Out-File -LiteralPath (Join-Path $logDir $file) -Encoding utf8
}

Write-Host 'T8：部署 Firestore 安全規則到正式專案 econoria' -ForegroundColor Yellow
Write-Host '這會取代目前「全部禁止讀寫」的規則，改為 ECONORIA 的安全規則（已在 T1 通過 32 項測試）。'
Write-Host '目前資料庫是空的，不會影響任何既有資料。之後可在主控台「規則」分頁的歷史紀錄還原。'
Write-Host '網站雲端功能仍是關閉的，學生端不會有任何變化。'
Write-Host ''
$ans = Read-Host '確定要部署嗎？請輸入「部署」兩個字後按 Enter（輸入其他內容會取消）'
if ($ans.Trim() -ne '部署') { Write-Host '已取消，沒有做任何變更。' ; exit 0 }
Log '確認登入帳號' 'npx firebase login:list' "T8-$stamp-account.log"
$code = Run '部署安全規則' 'npx firebase deploy --only firestore:rules --project econoria'
"exit code: $code" | Out-File -LiteralPath (Join-Path $logDir "T8-$stamp-deploy-exit.log") -Encoding utf8
Write-Host ''
if ($code -eq 0) { Write-Host '✓ 安全規則已部署。請回到 Claude 說「T8 完成」。' -ForegroundColor Green } else { Write-Host "✗ 部署失敗（代碼 $code），請回到 Claude 說「T8 失敗」。" -ForegroundColor Red }
Write-Host "紀錄位置：$logDir"
