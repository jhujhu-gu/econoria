# ECONORIA T7：部署 Firestore 索引到正式專案 econoria（只新增索引，不改權限、不改資料）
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

Write-Host 'T7：部署 Firestore 索引到正式專案 econoria' -ForegroundColor Yellow
Write-Host '會做的事：1) 用瀏覽器登入 Firebase（請選 zygu@clvsc.tyc.edu.tw）  2) 讀取資料庫位置  3) 新增 7 個索引'
Write-Host '不會做的事：不改安全規則、不改資料、不升級方案、不發布網站。'
Write-Host ''
$null = Run '登入 Firebase（會開啟瀏覽器；若詢問是否提供使用資料給 Google，輸入 n 即可）' 'npx firebase login'
Log '確認登入帳號' 'npx firebase login:list' "T7-$stamp-account.log"
Log '確認資料庫位置' 'npx firebase firestore:databases:get "(default)" --project econoria' "T7-$stamp-database.log"
Write-Host ''
Write-Host '如果接下來詢問「是否刪除不在檔案中的索引（delete these indexes）」，請輸入 N 再按 Enter。' -ForegroundColor Yellow
$code = Run '部署索引' 'npx firebase deploy --only firestore:indexes --project econoria'
"exit code: $code" | Out-File -LiteralPath (Join-Path $logDir "T7-$stamp-deploy-exit.log") -Encoding utf8
Log '目前的索引清單' 'npx firebase firestore:indexes --project econoria' "T7-$stamp-indexes-list.log"
Write-Host ''
if ($code -eq 0) { Write-Host '✓ 索引部署指令完成。索引需要幾分鐘建立，請回到 Claude 說「T7 完成」。' -ForegroundColor Green } else { Write-Host "✗ 部署失敗（代碼 $code），請回到 Claude 說「T7 失敗」，Claude 會讀取紀錄。" -ForegroundColor Red }
Write-Host "紀錄位置：$logDir"
