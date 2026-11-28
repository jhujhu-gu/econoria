# ECONORIA：檢查家用電腦是否已具備 T1 驗證所需軟體（只讀取，不安裝、不修改任何東西）
$ErrorActionPreference = 'SilentlyContinue'
$proj = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$logDir = Join-Path $proj 'validation-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$out = New-Object System.Collections.Generic.List[string]
$out.Add("ECONORIA 環境檢查  $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
$out.Add("電腦：$env:COMPUTERNAME　Windows：$([Environment]::OSVersion.VersionString)　64 位元：$([Environment]::Is64BitOperatingSystem)")
$out.Add("專案位置：$proj")
$ok = $true

# Node.js（需要 22.18 以上）
$node = (cmd /c 'node -v' 2>$null)
if ($node) {
  $v = $node.Trim().TrimStart('v').Split('.')
  $good = ([int]$v[0] -gt 22) -or ([int]$v[0] -eq 22 -and [int]$v[1] -ge 18)
  $out.Add("Node.js：$node　$(if ($good) {'✓ 符合'} else {'✗ 版本太舊，需要 22.18 以上'})")
  if (-not $good) { $ok = $false }
  $out.Add("npm：$((cmd /c 'npm -v' 2>$null))")
  $out.Add("node 位置：$((Get-Command node).Source)")
} else { $out.Add('Node.js：✗ 未安裝'); $ok = $false }

# Java（Firebase Emulator 需要；建議 Temurin 21）
$java = (cmd /c 'java -version 2>&1' | Select-Object -First 3) -join ' / '
if ($java -and $java -notmatch 'not recognized|不是內部') {
  $m = [regex]::Match($java, 'version "(\d+)'); $jv = if ($m.Success) { [int]$m.Groups[1].Value } else { 0 }
  $out.Add("Java：$java　$(if ($jv -ge 21) {'✓ 符合'} elseif ($jv -ge 11) {'△ 可用（建議改用 21）'} else {'✗ 版本太舊'})")
  if ($jv -lt 11) { $ok = $false }
  $out.Add("java 位置：$((Get-Command java).Source)　JAVA_HOME：$env:JAVA_HOME")
} else { $out.Add('Java：✗ 未安裝（或未加入 PATH）'); $ok = $false }
$adopt = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -ErrorAction SilentlyContinue | ForEach-Object Name
if ($adopt) { $out.Add("已安裝的 Temurin：$($adopt -join '、')") }

# Google Chrome（瀏覽器 E2E 測試用；沒有也能做規則測試）
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if ($chrome) { $out.Add("Google Chrome：✓ $((Get-Item -LiteralPath $chrome).VersionInfo.ProductVersion)　$chrome") } else { $out.Add('Google Chrome：✗ 找不到（可略過瀏覽器測試）') }

# 磁碟空間（套件＋模擬器約需 1 GB）
$drv = (Get-Item -LiteralPath $proj).PSDrive
$out.Add(("{0}: 可用空間：{1:N1} GB" -f $drv.Name, ($drv.Free / 1GB)))
# 驗證工具設定的 Firebase 專案（必須是 demo-econoria 模擬專案）
$rc = Get-Content -LiteralPath (Join-Path $proj '.firebaserc') -Raw
$out.Add("Firebase 專案設定：$(($rc -replace '\s+', ' ').Trim())　$(if ($rc -match '"demo-econoria"' -and $rc -notmatch '"econoria"') {'✓ 只用模擬專案'} else {'✗ 不是模擬專案，請勿執行'})")
$out.Add('')
$out.Add($(if ($ok) { '結論：✓ 可以執行「執行全部驗證.bat」' } else { '結論：✗ 請先依 Claude 的說明安裝缺少的軟體' }))
$file = Join-Path $logDir 'env-check.txt'
$out | Out-File -LiteralPath $file -Encoding utf8
$out | ForEach-Object { Write-Host $_ }
Write-Host ''
Write-Host "已存檔：$file" -ForegroundColor Yellow
Write-Host '請回到 Claude 對話說「環境檢查好了」，Claude 會直接讀取結果。'
