<#
  노트북 처음 세팅. 여러 번 돌려도 된다.

  Node.js 와 의존성, 인증서, 방화벽, 바탕화면 바로가기를 준비하고 핫스팟이 켜지는지 본다.
  앞의 셋은 없으면 부스가 안 돌아가므로 실패하면 멈추고, 나머지는 알려주고 넘어간다.
#>

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
$serverDir = Join-Path $rootDir 'server'
$todo = @()

. (Join-Path $scriptDir 'prepare.ps1')

function Write-Step([string]$Text) {
  Write-Host ""
  Write-Host "── $Text"
}

Write-Host ""
Write-Host "==============================================="
Write-Host "  분경5컷 노트북 세팅"
Write-Host "==============================================="

try {
  Write-Step "1/5 프로그램 준비"
  Initialize-Node
  Initialize-Dependencies $serverDir
  Write-Host "완료"

  Write-Step "2/5 인증서 만들기"
  $isNewCa = -not (Test-Path (Join-Path $serverDir 'certs\ca\rootCA-key.pem'))
  New-ServerCertificate $serverDir
  $ipadDir = Copy-IpadCertificate $serverDir
  if ($isNewCa) {
    Write-Host "새로 만들었습니다."
  } else {
    Write-Host "쓰던 인증서를 그대로 씁니다. 이미 설치한 아이패드는 다시 할 필요가 없습니다."
  }
} catch {
  Write-Host ""
  Write-Host $_.Exception.Message
  Write-Host "세팅을 마치지 못했습니다. 해결한 뒤 이 파일을 다시 실행하세요."
  exit 1
}

Write-Step "3/5 방화벽 열기"
if (Get-NetFirewallRule -DisplayName '분경5컷 부스' -ErrorAction SilentlyContinue) {
  Write-Host "이미 열려 있습니다."
} else {
  Write-Host "'이 앱이 디바이스를 변경하도록 허용하시겠어요?' 창이 뜨면 [예] 를 누르세요."
  $opened = $false
  try {
    $script = Join-Path $scriptDir 'allow-firewall.ps1'
    $process = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden `
      -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
    $opened = ($process.ExitCode -eq 0)
  } catch {
    # [아니요] 를 누르면 여기로 온다
  }
  if ($opened) {
    Write-Host "완료"
  } else {
    Write-Host "열지 못했습니다."
    $todo += "서버를 처음 켤 때 방화벽 창이 뜨면 [개인 네트워크] 를 체크하고 허용하세요."
  }
}

Write-Step "4/5 바탕화면 바로가기"
try {
  # WScript.Shell 은 한국어가 아닌 윈도우에서 한글 경로를 못 쓴다.
  # 빈 바로가기만 만들게 하고, 한글 경로는 Shell.Application 으로 넣는다.
  $tempDir = [IO.Path]::GetTempPath()
  $tempLink = Join-Path $tempDir 'lifefivephoto.lnk'
  $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($tempLink)
  $shortcut.TargetPath = $env:ComSpec
  $shortcut.Save()

  $link = (New-Object -ComObject Shell.Application).Namespace($tempDir).ParseName('lifefivephoto.lnk').GetLink
  $link.Path = Join-Path $rootDir '2_서버-시작\서버-시작.bat'
  $link.WorkingDirectory = $rootDir
  $link.Save()

  $desktop = [Environment]::GetFolderPath('Desktop')
  Move-Item -Force -LiteralPath $tempLink -Destination (Join-Path $desktop '분경5컷 서버 시작.lnk')
  Write-Host "완료"
} catch {
  Write-Host "만들지 못했습니다. 2_서버-시작 폴더의 서버-시작.bat 을 바로 쓰면 됩니다."
}

Write-Step "5/5 핫스팟 확인"
$global:LASTEXITCODE = 0
try {
  & (Join-Path $scriptDir 'hotspot.ps1') on
  $hotspotOk = ($LASTEXITCODE -eq 0)
} catch {
  Write-Host "핫스팟을 켜지 못했습니다: $($_.Exception.Message)"
  $hotspotOk = $false
}
if (-not $hotspotOk) {
  $todo += "설정 > 네트워크 및 인터넷 > 모바일 핫스팟 에서 핫스팟이 켜지는지 확인하세요."
}

$todo += "3_아이패드로-옮길-파일 폴더의 rootCA.pem 을 아이패드에 설치하세요. (4_설명서 의 2번)"
$todo += "2_서버-시작 폴더의 서버-시작.bat 을 실행해 촬영까지 한 번 해보세요."

Write-Host ""
Write-Host "==============================================="
Write-Host "  노트북 세팅이 끝났습니다. 남은 일:"
Write-Host "==============================================="
for ($i = 0; $i -lt $todo.Count; $i++) {
  Write-Host "  $($i + 1). $($todo[$i])"
}
Write-Host ""

Start-Process explorer.exe -ArgumentList "`"$ipadDir`""
