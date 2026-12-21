# Build the NNI command, optionally register it for this Windows user.
[CmdletBinding()]
param([switch]$PrepareOnly)
$ErrorActionPreference = "Stop"
$project = Join-Path $PSScriptRoot "NniCde.csproj"
$runtime = Get-Content -LiteralPath "$env:ProgramFiles/Autodesk/Revit 2026/RevitAPI.runtimeconfig.json" -Raw | ConvertFrom-Json
$tfm = $runtime.runtimeOptions.tfm
if ($tfm -notin @("net8.0","net10.0")) { throw "Unsupported Revit runtime: $tfm" }
dotnet build $project -c Release "-p:TargetFramework=$tfm-windows"
if ($LASTEXITCODE -ne 0) { throw "Cannot build NNI-CDE." }
$assembly = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "bin/Release/$tfm-windows/NniCde.dll")).Path
$target = Join-Path $env:APPDATA "Autodesk/Revit/Addins/2026"
if ($PrepareOnly) { $target = Split-Path -Parent $assembly }
New-Item -ItemType Directory -Path $target -Force | Out-Null
$manifest = Join-Path $target "NNI-CDE.addin"
$guid = "576825D2-8FFD-4247-8C52-9ADDB541BCE3"
if ((Test-Path -LiteralPath $manifest) -and ((Get-Content -LiteralPath $manifest -Raw) -notmatch $guid)) {
    throw "A different add-in already uses this filename."
}
$xml = @"
<?xml version="1.0" encoding="utf-8"?>
<RevitAddIns>
  <AddIn Type="Command">
    <Name>NNI-CDE</Name>
    <Assembly>$([Security.SecurityElement]::Escape($assembly))</Assembly>
    <AddInId>$guid</AddInId>
    <FullClassName>NniCde.Publish</FullClassName>
    <Text>NNI-CDE - Publish IFC4</Text>
    <VendorId>NNIC</VendorId>
    <VendorDescription>Nhat Nam Infotech</VendorDescription>
  </AddIn>
</RevitAddIns>
"@
[IO.File]::WriteAllText($manifest, $xml, [Text.UTF8Encoding]::new($false))
$entry = ([xml](Get-Content -LiteralPath $manifest -Raw)).RevitAddIns.AddIn
if (!(Test-Path -LiteralPath $entry.Assembly) -or $entry.FullClassName -ne "NniCde.Publish") { throw "Invalid manifest" }
Write-Output $manifest
