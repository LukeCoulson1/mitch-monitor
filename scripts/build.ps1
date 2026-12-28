# Builds the Mitch Monitor installer on Windows.
#   pwsh -File scripts/build.ps1
# Needs: .NET 10 SDK, Rust (MSVC), Node 20+. Downloads PresentMon + PawnIO (pinned, hash-checked).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$res = Join-Path $root 'app/src-tauri/resources'
New-Item -ItemType Directory -Force $res | Out-Null

$deps = @(
  @{ Name = 'PresentMon.exe';   Url = 'https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe'; Sha = '809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a' },
  @{ Name = 'PawnIO_setup.exe'; Url = 'https://github.com/namazso/PawnIO.Setup/releases/download/2.2.0/PawnIO_setup.exe';   Sha = '1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032' }
)
foreach ($d in $deps) {
  $out = Join-Path $res $d.Name
  if (-not (Test-Path $out) -or (Get-FileHash $out -Algorithm SHA256).Hash.ToLower() -ne $d.Sha) {
    Write-Host "Downloading $($d.Name)"
    Invoke-WebRequest $d.Url -OutFile $out -UseBasicParsing
  }
  $h = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
  if ($h -ne $d.Sha) { throw "$($d.Name) hash mismatch: $h" }
}

Write-Host 'Publishing sensor service'
dotnet publish (Join-Path $root 'sensor-service') -c Release -o (Join-Path $root 'sensor-service/publish') --nologo
if ($LASTEXITCODE) { throw 'dotnet publish failed' }
Copy-Item (Join-Path $root 'sensor-service/publish/MitchMonitor.SensorService.exe') $res -Force

Push-Location (Join-Path $root 'app')
try {
  npm ci
  if ($LASTEXITCODE) { throw 'npm ci failed' }
  npm run check
  if ($LASTEXITCODE) { throw 'svelte-check failed' }
  if ($env:TAURI_SIGNING_PRIVATE_KEY) {
    # release build: also produce the signed update package the app's updater verifies
    npx tauri build --config src-tauri/tauri.release.conf.json
  } else {
    npx tauri build
  }
  if ($LASTEXITCODE) { throw 'tauri build failed' }
} finally { Pop-Location }

Get-ChildItem (Join-Path $root 'app/src-tauri/target/release/bundle/nsis') -Filter *.exe | ForEach-Object { Write-Host "Installer: $($_.FullName)" }
