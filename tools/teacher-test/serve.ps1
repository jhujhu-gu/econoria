# ECONORIA 教師測試伺服器（Windows PowerShell 5.1 以上，免安裝）
# 只在本機 localhost 提供遊戲網頁；關閉視窗即停止。
param([string]$Mode = 'teacher', [int]$Port = 8765)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$site = [IO.Path]::GetFullPath((Join-Path $root 'site'))
$review = [IO.Path]::GetFullPath((Join-Path $root 'review'))
if (-not (Test-Path -LiteralPath (Join-Path $site 'index.html'))) { Write-Host "找不到 site\index.html：$site"; exit 1 }

$listener = $null
for ($p = $Port; $p -lt ($Port + 20); $p++) {
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    $l.Start()
    $listener = $l; $Port = $p; break
  } catch { }
}
if ($null -eq $listener) { Write-Host '無法啟動本機伺服器（8765–8784 埠都被占用）。'; exit 1 }

$query = '?teacher=1'
if ($Mode -eq 'review') { $query = '?review=1' }
$url = "http://localhost:$Port/econoria/$query"
Write-Host ''
Write-Host '  ECONORIA 教師測試版已啟動'
Write-Host "  網址：$url"
if ($Mode -eq 'review') { Write-Host '  模式：題庫審閱（含未公開的主題庫題目，僅限教師本機）' } else { Write-Host '  模式：教師內部測試（含 CH04 測試題）' }
Write-Host '  要停止時，直接關閉這個視窗。'
Write-Host ''
Start-Process $url

$mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'; '.webp' = 'image/webp'; '.png' = 'image/png'; '.ico' = 'image/x-icon' }

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
    if ($path -eq '/') { $res.Redirect("/econoria/$query") }
    elseif (-not $path.StartsWith('/econoria/')) { $res.StatusCode = 404 }
    else {
      $rel = $path.Substring(10)
      if ($rel -eq '') { $rel = 'index.html' }
      $base = $site
      $ok = $true
      if ($rel.StartsWith('data/review/')) {
        if ($Mode -ne 'review') { $ok = $false } else { $base = $review; $rel = $rel.Substring(12) }
      }
      if ($ok) {
        $full = [IO.Path]::GetFullPath((Join-Path $base ($rel -replace '/', '\')))
        if (-not $full.StartsWith($base) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) { $ok = $false }
      }
      if (-not $ok) { $res.StatusCode = 404 }
      else {
        $bytes = [IO.File]::ReadAllBytes($full)
        $ext = [IO.Path]::GetExtension($full).ToLower()
        if ($mime.ContainsKey($ext)) { $res.ContentType = $mime[$ext] } else { $res.ContentType = 'application/octet-stream' }
        $res.Headers.Add('Cache-Control', 'no-cache')
        $res.ContentLength64 = $bytes.Length
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    }
  } catch {
    try { $res.StatusCode = 500 } catch { }
  } finally {
    try { $res.Close() } catch { }
  }
}
