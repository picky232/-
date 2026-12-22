$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$out = "$PWD/out"; New-Item -ItemType Directory -Force $out | Out-Null
$script:fail = 0
function Note($title, $text) { "::notice title=$title::" + (("$text" -replace '%','%25') -replace "`r?`n", '%0A') }
$results = @()
function Check($name, [bool]$ok) { $script:results += "$(if($ok){'PASS'}else{'FAIL'}) $name"; if (-not $ok) { $script:fail++ } }
function Shot($name) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = [Drawing.Bitmap]::new($b.Width, $b.Height)
  [Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save("$out/$name.png")
}
function Status { try { Invoke-RestMethod http://127.0.0.1:3001/api/status -TimeoutSec 5 } catch { $null } }
function WaitFor($sec, $block) { for ($n = 0; $n -lt $sec; $n++) { if (& $block) { return $true }; Start-Sleep 1 }; $false }
function RunBat($bat, $log) { cmd /c "`"$bat`" < nul > `"$log`" 2>&1"; Get-Content -Raw -Encoding utf8 $log }

# 사용자가 하는 것과 똑같이 ZIP 을 받아 한글과 빈칸이 든 폴더에 푼다
$dir = 'C:\분경 테스트 (1)'
Invoke-WebRequest https://github.com/picky232/LifeFivePhoto/archive/refs/heads/claude/dashboard-app.zip -OutFile r.zip
Expand-Archive r.zip $dir
$root = (Get-ChildItem $dir)[0].FullName
# 더블클릭과 같게: PowerShell 7 이 물려주는 모듈 경로를 윈도우 기본값으로 되돌린다
$env:PSModulePath = [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
# Node.js 가 없는 노트북처럼
$env:Path = ($env:Path -split ';' | Where-Object { $_ -notmatch 'node|npm' }) -join ';'
Check 'Node 없는 상태로 시작' (-not (Get-Command node -ErrorAction SilentlyContinue))

$t = Get-Date; $log = RunBat "$root\1_서버-세팅\서버-세팅.bat" "$out\setup.txt"
Note "setup $([int]((Get-Date)-$t).TotalSeconds)s" $log
Check '세팅이 끝까지 감' ($log -match '세팅이 끝났습니다')
Check 'Node 자동 설치' (Test-Path "$env:LOCALAPPDATA\LifeFivePhoto\runtime\node-*\node.exe")
Check 'rootCA.pem 생성' (Test-Path "$root\3_아이패드로-옮길-파일\rootCA.pem")
Check '비밀 키는 옮길 폴더에 없음' (-not (Test-Path "$root\3_아이패드로-옮길-파일\*key*"))
$rule = Get-NetFirewallRule -DisplayName '분경5컷 부스' -ErrorAction SilentlyContinue
Check '방화벽 규칙' ([bool]$rule)
if ($rule) { Note 'firewall' (($rule | Get-NetFirewallAddressFilter).RemoteAddress -join ', ') }
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) '분경5컷 서버 시작.lnk'
$target = if (Test-Path $lnk) { (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath }
Check "바로가기가 서버-시작.bat 을 가리킴" ($target -and (Test-Path -LiteralPath $target))
$ca = (Get-FileHash "$root\3_아이패드로-옮길-파일\rootCA.pem").Hash
$log = RunBat "$root\1_서버-세팅\서버-세팅.bat" "$out\setup2.txt"
Check '다시 세팅해도 인증서 유지' (($log -match '그대로 씁니다') -and $ca -eq (Get-FileHash "$root\3_아이패드로-옮길-파일\rootCA.pem").Hash)

Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process cmd -ArgumentList "/c `"`"$root\2_서버-시작\서버-시작.bat`" < nul > `"$out\start.txt`" 2>&1`"" -WindowStyle Minimized
Check '서버와 대시보드 켜짐' (WaitFor 60 { (Status).booth })
Check 'HTTPS' ([bool](Status).secure)
$edge = { Get-CimInstance Win32_Process -Filter "name='msedge.exe'" | Where-Object { $_.CommandLine -match '--app=http://127.0.0.1:3001' } }
Check '대시보드가 Edge 앱 창으로 열림' (WaitFor 20 { & $edge })
[IO.File]::WriteAllBytes("$out\p.png", [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='))
Copy-Item "$root\3_아이패드로-옮길-파일\rootCA.pem" "$out\ca.pem"
$up = curl.exe -sS --ssl-no-revoke --cacert "$out\ca.pem" https://127.0.0.1:3000/upload -F "phone=01000001234" -F "photo=@$out\p.png;type=image/png" 2>&1 | Out-String
Note 'upload' $up
Check '인증서가 rootCA 로 검증됨 + 업로드' ($up -match 'success"\s*:\s*true')
$days = Invoke-RestMethod http://127.0.0.1:3001/api/days
Check '대시보드에 사진이 보임' (@($days)[0].photos -ge 1)
Note 'output' (Status).outputDir
Start-Sleep 6; Shot 'app'
$title = (Get-Process msedge -ErrorAction SilentlyContinue | Where-Object MainWindowTitle).MainWindowTitle
Note 'window title' ($title -join ' | ')
Check '창 제목이 대시보드' (($title -join '') -match '분경5컷 대시보드')
$log = RunBat "$root\2_서버-시작\서버-시작.bat" "$out\again.txt"
Check '이미 켜져 있으면 창만 다시 엶' ($log -match '이미 켜져')

$log = RunBat "$root\2_서버-시작\서버-종료.bat" "$out\stop.txt"; Note 'stop' $log
Note 'start' (Get-Content -Raw -Encoding utf8 "$out\start.txt")
Check '서버 종료' (-not (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue))

Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process cmd -ArgumentList "/c `"`"$root\2_서버-시작\대시보드-열기.bat`" < nul > `"$out\open.txt`" 2>&1`"" -WindowStyle Minimized
Check '부스 없이 대시보드만 열림' (WaitFor 40 { $s = Status; $s -and -not $s.booth })
Check '대시보드 창 다시 열림' (WaitFor 20 { & $edge })
Start-Sleep 2; Note 'open' (Get-Content -Raw -Encoding utf8 "$out\open.txt")
Note "RESULT fail=$fail" ($results -join "`n")
if ($fail) { exit 1 }
exit 0
