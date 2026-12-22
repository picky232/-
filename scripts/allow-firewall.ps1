<#
  핫스팟에 붙은 기기가 3000번 포트로 들어올 수 있게 방화벽을 연다.
  관리자 권한이 필요해 setup.ps1 이 따로 띄운다.

  핫스팟이 쓰는 주소에서 오는 것만 허용한다. 학교 Wi-Fi 같은 바깥 네트워크는 열지 않는다.
#>

$ErrorActionPreference = 'Stop'

try {
  New-NetFirewallRule -DisplayName '분경5컷 부스' -Direction Inbound -Action Allow -Protocol TCP `
    -LocalPort 3000 -RemoteAddress '192.168.137.0/24', '192.168.138.0/24' -Profile Any | Out-Null
} catch {
  exit 1
}
