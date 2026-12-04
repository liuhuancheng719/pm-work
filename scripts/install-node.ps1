param(
  [string]$Version = "v22.23.5",
  [Parameter(Mandatory = $true)]
  [string]$Dest
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64" -or $env:PROCESSOR_ARCHITEW6432 -eq "ARM64") {
  "arm64"
} else {
  "x64"
}

$pkg = "node-$Version-win-$arch"
$zip = "$pkg.zip"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("pm-node-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null
$zipPath = Join-Path $tmp $zip

$urls = @(
  "https://npmmirror.com/mirrors/node/$Version/$zip",
  "https://nodejs.org/dist/$Version/$zip"
)

$downloaded = $false
try {
  foreach ($url in $urls) {
    Write-Host "尝试下载源：$url"
    try {
      Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing
      $downloaded = $true
      break
    } catch {
      Write-Host "当前下载源不可用，自动切换备用源..."
    }
  }

  if (-not $downloaded) {
    exit 1
  }

  Write-Host "正在解压免安装版 Node.js..."
  Expand-Archive -Path $zipPath -DestinationPath $tmp -Force

  if (Test-Path $Dest) {
    Remove-Item -Recurse -Force $Dest
  }
  Move-Item -Path (Join-Path $tmp $pkg) -Destination $Dest
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
