[CmdletBinding()]
param(
    [string]$Executable = "$PSScriptRoot/../../target/x86_64-pc-windows-msvc/release/Riftnet.exe",
    [string]$OutputDirectory = "$PSScriptRoot/../../target/release/msix",
    [string]$IdentityName = $env:STORE_IDENTITY_NAME,
    [string]$Publisher = $env:STORE_PUBLISHER,
    [string]$PublisherDisplayName = $env:STORE_PUBLISHER_DISPLAY_NAME
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$temporaryIdentity = [string]::IsNullOrWhiteSpace($IdentityName) -and
    [string]::IsNullOrWhiteSpace($Publisher) -and
    [string]::IsNullOrWhiteSpace($PublisherDisplayName)
if ($temporaryIdentity) {
    $IdentityName = 'Riftnet.Development'
    $Publisher = 'CN=Riftnet Development'
    $PublisherDisplayName = 'Riftnet Development'
} elseif ([string]::IsNullOrWhiteSpace($IdentityName) -or
    [string]::IsNullOrWhiteSpace($Publisher) -or
    [string]::IsNullOrWhiteSpace($PublisherDisplayName)) {
    throw 'Set all three STORE_IDENTITY_NAME, STORE_PUBLISHER, and STORE_PUBLISHER_DISPLAY_NAME values from Partner Center.'
}
if ($IdentityName -notmatch '^[A-Za-z0-9.-]{3,50}$') {
    throw 'Package identity must contain 3-50 ASCII letters, numbers, periods, or hyphens.'
}

$config = Get-Content "$PSScriptRoot/../../client/src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json
if ($config.version -notmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$') {
    throw 'MSIX requires a stable major.minor.patch app version.'
}
$versionParts = $config.version.Split('.') | ForEach-Object { [int]$_ }
if (($versionParts | Where-Object { $_ -gt 65535 }) -or $versionParts[0] -ge 65535) {
    throw 'MSIX version components must be at most 65535; app major must be below 65535.'
}
$version = "$($versionParts[0] + 1).$($versionParts[1]).$($versionParts[2]).0"
$Executable = (Resolve-Path $Executable).Path
$header = [System.IO.File]::ReadAllBytes($Executable)
$peOffset = [BitConverter]::ToInt32($header, 0x3c)
if ($header[0] -ne 0x4d -or $header[1] -ne 0x5a -or
    [BitConverter]::ToUInt32($header, $peOffset) -ne 0x4550 -or
    [BitConverter]::ToUInt16($header, $peOffset + 4) -ne 0x8664) {
    throw 'Expected a Windows x64 PE executable.'
}
$sdkRoot = "${env:ProgramFiles(x86)}/Windows Kits/10/bin"
$makeAppx = Get-ChildItem "$sdkRoot/*/x64/makeappx.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending |
    Select-Object -First 1
if (-not $makeAppx) {
    throw 'Install the Windows 10/11 SDK with MakeAppx.exe.'
}

$stage = Join-Path ([System.IO.Path]::GetTempPath()) "riftnet-msix-$([guid]::NewGuid())"
try {
    New-Item "$stage/Assets" -ItemType Directory -Force | Out-Null
    Copy-Item $Executable "$stage/Riftnet.exe"
    Copy-Item "$PSScriptRoot/../../LICENSE" "$stage/LICENSE.txt"
    foreach ($logo in @('StoreLogo.png', 'Square44x44Logo.png', 'Square150x150Logo.png')) {
        Copy-Item "$PSScriptRoot/../../client/src-tauri/icons/$logo" "$stage/Assets/$logo"
    }
    $nameXml = [System.Security.SecurityElement]::Escape($IdentityName)
    $publisherXml = [System.Security.SecurityElement]::Escape($Publisher)
    $displayXml = [System.Security.SecurityElement]::Escape($PublisherDisplayName)
    $manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
         xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
         xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
         IgnorableNamespaces="uap rescap">
  <Identity Name="$nameXml" Publisher="$publisherXml" Version="$version" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>Riftnet</DisplayName>
    <PublisherDisplayName>$displayXml</PublisherDisplayName>
    <Logo>Assets\StoreLogo.png</Logo>
    <Description>Chat, voice calls, and screen sharing.</Description>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.22000.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources><Resource Language="en-US" /></Resources>
  <Applications>
    <Application Id="Riftnet" Executable="Riftnet.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="Riftnet" Description="Chat, voice calls, and screen sharing."
                          BackgroundColor="transparent" Square150x150Logo="Assets\Square150x150Logo.png"
                          Square44x44Logo="Assets\Square44x44Logo.png" />
    </Application>
  </Applications>
  <Capabilities>
    <Capability Name="internetClient" />
    <rescap:Capability Name="runFullTrust" />
    <DeviceCapability Name="microphone" />
    <DeviceCapability Name="webcam" />
  </Capabilities>
</Package>
"@
    Set-Content "$stage/AppxManifest.xml" $manifest -Encoding utf8NoBOM
    New-Item $OutputDirectory -ItemType Directory -Force | Out-Null
    $packageName = "riftnet-$version-windows-x64.msix"
    $packagePath = Join-Path (Resolve-Path $OutputDirectory).Path $packageName
    & $makeAppx.FullName pack /d $stage /p $packagePath /o
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx pack failed: $LASTEXITCODE" }
    & $makeAppx.FullName unpack /p $packagePath /d "$stage/unpacked" /o
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx unpack failed: $LASTEXITCODE" }
    if ((Get-FileHash "$stage/unpacked/Riftnet.exe").Hash -ne (Get-FileHash $Executable).Hash) {
        throw 'The packaged executable does not match the build.'
    }
    Copy-Item "$stage/unpacked/AppxManifest.xml" "$OutputDirectory/AppxManifest.xml"
    $hash = (Get-FileHash $packagePath -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content "$packagePath.sha256" "$hash  $packageName" -Encoding utf8NoBOM
    $identityNote = if ($temporaryIdentity) {
        'Temporary development identity. Rebuild with Partner Center identity values before Store submission.'
    } else {
        'Uses the configured Partner Center identity. Microsoft Store certification is still required.'
    }
    $summary = @"
MSIX: $packageName
Version: $version
Identity: $IdentityName
Publisher: $Publisher
$identityNote
Unsigned package for Microsoft Store submission, not direct installation.
Requires Windows 11 with its Evergreen WebView2 Runtime. Updates are managed by the Store.
MakeAppx validated the package and its extracted executable matches the build.
Installation, launch, calls, and screen sharing still need verification on Windows.
SHA256: $hash
"@
    Set-Content "$OutputDirectory/BUILD.txt" $summary -Encoding utf8NoBOM
    Write-Output $summary
    if ($env:GITHUB_STEP_SUMMARY) { Add-Content $env:GITHUB_STEP_SUMMARY $summary }
} finally {
    if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
}
