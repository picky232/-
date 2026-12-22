<#
  대시보드 창만 연다. 핫스팟과 부스 서버는 건드리지 않는다.

  창을 실수로 닫았을 때, 또는 행사가 끝난 뒤 사진을 확인하고 지울 때 쓴다.
  부스가 꺼져 있으면 대시보드 서버만 숨겨서 띄우고, 창을 닫으면 5분 뒤 저절로 꺼진다.
#>

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverDir = Join-Path (Split-Path -Parent $scriptDir) 'server'

. (Join-Path $scriptDir 'prepare.ps1')

try {
  Initialize-Node
  Initialize-Dependencies $serverDir

  if (Test-Dashboard) {
    Open-DashboardWindow $serverDir
    exit 0
  }

  Write-Host "대시보드를 여는 중..."
  $nodeExe = (Get-Command node).Source
  Start-Process -FilePath $nodeExe -ArgumentList 'dashboard.js' -WorkingDirectory $serverDir -WindowStyle Hidden

  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Dashboard) { exit 0 }
  }

  throw "대시보드가 열리지 않았습니다. 3001번 포트를 다른 프로그램이 쓰고 있는지 확인하세요."
} catch {
  Write-Host ""
  Write-Host $_.Exception.Message
  exit 1
}
