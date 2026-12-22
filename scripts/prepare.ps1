<#
  저장소를 내려받기만 한 노트북에서도 바로 돌아가게 준비한다.
  setup.ps1, start-booth.ps1, open-dashboard.ps1 이 불러다 쓴다.
#>

# 노트북에 Node.js 가 없을 때 받을 판. 올릴 때는 해시도 같이 바꾼다.
# 해시 출처: https://nodejs.org/dist/v26.15.1/SHASUMS256.txt
$NodeVersion = 'v26.15.1'
$NodeHashes = @{
  'x64'   = 'd2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e'
  'arm64' = '41319cc1ed09ff2ec785fcc23343867d03e9479c5ebed3546a7fa50fb220729a'
}
$MinNodeMajor = 20

function Test-InstalledNode {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
  if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { return $false }

  $version = (& node -v) -replace '^v', ''
  return ([int]($version -split '\.')[0] -ge $MinNodeMajor)
}

# Node.js 가 없거나 너무 옛날 것이면 공식 압축본을 받아 이 프로그램만 쓴다.
# 관리자 권한이 필요 없고, 노트북에 깔린 다른 프로그램에 영향을 주지 않는다.
# 저장소 안에 풀면 npm 폴더가 깊어 윈도우 경로 길이 제한에 걸릴 수 있어 AppData 에 둔다.
function Initialize-Node {
  if (Test-InstalledNode) { return }

  $arch = 'x64'
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { $arch = 'arm64' }

  $name = "node-$NodeVersion-win-$arch"
  $runtimeDir = Join-Path $env:LOCALAPPDATA 'LifeFivePhoto\runtime'
  $nodeDir = Join-Path $runtimeDir $name

  if (-not (Test-Path (Join-Path $nodeDir 'node.exe'))) {
    Write-Host "Node.js 를 받는 중입니다. 처음 한 번만 하며 몇 분 걸릴 수 있습니다..."

    $work = Join-Path $runtimeDir ([Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $work | Out-Null

    try {
      $zip = Join-Path $work 'node.zip'
      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
      $ProgressPreference = 'SilentlyContinue' # 진행 막대가 다운로드를 크게 늦춘다
      Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$NodeVersion/$name.zip" -OutFile $zip

      if ((Get-FileHash -Algorithm SHA256 -Path $zip).Hash -ne $NodeHashes[$arch]) {
        throw "받은 Node.js 파일이 공식 파일과 다릅니다."
      }

      # 다 풀린 뒤에 제자리로 옮긴다. 중간에 창을 닫아도 반쪽짜리가 남지 않는다.
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [IO.Compression.ZipFile]::ExtractToDirectory($zip, $work)
      Move-Item -Path (Join-Path $work $name) -Destination $nodeDir
    } catch {
      throw "Node.js 를 준비하지 못했습니다. 인터넷 연결을 확인하고 다시 실행하세요. ($($_.Exception.Message))"
    } finally {
      Remove-Item -Recurse -Force -Path $work -ErrorAction SilentlyContinue
    }

    Write-Host "Node.js 준비 완료"
    Write-Host ""
  }

  $env:Path = "$nodeDir;$env:Path"
}

function Initialize-Dependencies([string]$ServerDir) {
  # npm 이 끝까지 마쳤을 때만 생기는 파일로 판단한다.
  # 폴더만 보면 중간에 끊긴 설치도 다 된 것으로 여기게 된다.
  if (Test-Path (Join-Path $ServerDir 'node_modules\.package-lock.json')) { return }

  Write-Host "필요한 파일을 설치하는 중입니다. 처음 한 번만 합니다..."
  Push-Location $ServerDir
  try {
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
      throw "설치하지 못했습니다. 인터넷 연결을 확인하고 다시 실행하세요."
    }
  } finally {
    Pop-Location
  }
  Write-Host ""
}

# 서버 인증서를 만든다. CA 가 이미 있으면 그대로 쓰므로 다시 돌려도
# 아이패드에 설치해 둔 인증서는 계속 통한다.
function New-ServerCertificate([string]$ServerDir) {
  Push-Location $ServerDir
  try {
    & node generate-cert.js | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "인증서를 만들지 못했습니다. 위 내용을 확인하세요." }
  } finally {
    Pop-Location
  }
}

# 아이패드에 설치할 공개 인증서만 꺼내 놓는다.
# 같은 폴더의 rootCA-key.pem 은 비밀 키라서 절대 함께 복사하지 않는다.
function Copy-IpadCertificate([string]$ServerDir) {
  $target = Join-Path (Split-Path -Parent $ServerDir) '3_아이패드로-옮길-파일'
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Copy-Item -Force -Path (Join-Path $ServerDir 'certs\ca\rootCA.pem') -Destination (Join-Path $target 'rootCA.pem')
  return $target
}

# 우리 대시보드가 이미 떠 있는지 확인한다
function Test-Dashboard {
  try {
    $status = Invoke-RestMethod -UseBasicParsing -TimeoutSec 5 -Uri 'http://127.0.0.1:3001/api/status'
    return ($status.app -eq 'lifefivephoto-dashboard')
  } catch {
    return $false
  }
}

function Open-DashboardWindow([string]$ServerDir) {
  Push-Location $ServerDir
  try {
    & node -e "require('./open-app').openApp('http://127.0.0.1:3001/')"
  } finally {
    Pop-Location
  }
}
