<#
.SYNOPSIS
  Builds an MSIX package of the frostSnip desktop app for the Microsoft Store.

.DESCRIPTION
  For a Store upload, pass the three values shown in Partner Center under
  Product management > Product identity. The Store signs the package itself.

  -TestSign signs with a self-signed certificate so the package can be
  installed on this PC for testing. Do not upload a test-signed package.

.EXAMPLE
  .\scripts\build-msix.ps1 -IdentityName "12345Contoso.frostSnip" `
    -Publisher "CN=00000000-0000-0000-0000-000000000000" `
    -PublisherDisplayName "Contoso"
#>
param(
  [string]$IdentityName = "frostSnip.LocalTest",
  [string]$Publisher = "CN=frostSnip Local Test",
  [string]$PublisherDisplayName = "frostSnip Local Test",
  [switch]$SkipBuild,
  [switch]$TestSign
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$desktop = Join-Path $root "apps\desktop"
$tauriDir = Join-Path $desktop "src-tauri"
$conf = Get-Content (Join-Path $tauriDir "tauri.conf.json") -Raw | ConvertFrom-Json
$version = "$($conf.version).0"
$exe = Join-Path $tauriDir "target\release\frostsnip.exe"

function Find-SdkTool([string]$name) {
  $kits = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
  $tool = Get-ChildItem $kits -Recurse -Filter $name -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match "\\x64\\" } |
    Sort-Object FullName -Descending |
    Select-Object -First 1
  if (-not $tool) { throw "$name not found. Install the Windows 10/11 SDK." }
  return $tool.FullName
}

function Invoke-Tool([string]$tool, [string[]]$arguments) {
  & $tool @arguments
  if ($LASTEXITCODE -ne 0) { throw "$(Split-Path -Leaf $tool) failed with exit code $LASTEXITCODE" }
}

$makeappx = Find-SdkTool "makeappx.exe"
$makepri = Find-SdkTool "makepri.exe"

if (-not $SkipBuild) {
  Push-Location $desktop
  try {
    pnpm tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
  } finally {
    Pop-Location
  }
}
if (-not (Test-Path $exe)) { throw "Missing $exe. Run without -SkipBuild." }

$out = Join-Path $tauriDir "target\msix"
$stage = Join-Path $out "stage"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $stage "Assets") | Out-Null

Copy-Item $exe $stage
foreach ($icon in "StoreLogo.png", "Square44x44Logo.png", "Square71x71Logo.png", "Square150x150Logo.png") {
  Copy-Item (Join-Path $tauriDir "icons\$icon") (Join-Path $stage "Assets")
}

$escape = { param($value) [System.Security.SecurityElement]::Escape($value) }
$manifest = Get-Content (Join-Path $desktop "msix\AppxManifest.xml") -Raw
$manifest = $manifest.Replace("{{IDENTITY_NAME}}", (& $escape $IdentityName))
$manifest = $manifest.Replace("{{PUBLISHER}}", (& $escape $Publisher))
$manifest = $manifest.Replace("{{PUBLISHER_DISPLAY_NAME}}", (& $escape $PublisherDisplayName))
$manifest = $manifest.Replace("{{VERSION}}", $version)
[System.IO.File]::WriteAllText((Join-Path $stage "AppxManifest.xml"), $manifest, (New-Object System.Text.UTF8Encoding $false))

$priConfig = Join-Path $out "priconfig.xml"
Invoke-Tool $makepri @("createconfig", "/cf", $priConfig, "/dq", "en-US", "/pv", "10.0.0", "/o")
Invoke-Tool $makepri @("new", "/pr", $stage, "/cf", $priConfig, "/of", (Join-Path $stage "resources.pri"), "/o")

$msix = Join-Path $out "frostSnip_$($conf.version)_x64.msix"
Invoke-Tool $makeappx @("pack", "/d", $stage, "/p", $msix, "/o")

if ($TestSign) {
  $signtool = Find-SdkTool "signtool.exe"
  $cert = Get-ChildItem Cert:\CurrentUser\My |
    Where-Object { $_.Subject -eq $Publisher -and $_.HasPrivateKey } |
    Select-Object -First 1
  if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type Custom -Subject $Publisher `
      -KeyUsage DigitalSignature -FriendlyName "frostSnip MSIX test" `
      -CertStoreLocation Cert:\CurrentUser\My `
      -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")
  }
  $cer = Join-Path $out "frostSnip-test.cer"
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Invoke-Tool $signtool @("sign", "/fd", "SHA256", "/sha1", $cert.Thumbprint, $msix)
  Write-Host "Test certificate: $cer"
}

Write-Host "MSIX: $msix"
