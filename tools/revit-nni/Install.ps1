# Build and register for this Windows user. The release archive can be installed without an SDK.
[CmdletBinding()]
param(
    [int[]]$Years = @(),
    [switch]$PrepareOnly,
    [switch]$FromPackage,
    [switch]$Uninstall
)
$ErrorActionPreference = "Stop"
$guid = "576825D2-8FFD-4247-8C52-9ADDB541BCE3"
$supported = 2022,2024,2025,2026,2027
if (!$Years.Count) {
    $Years = @($supported | Where-Object {
        Test-Path -LiteralPath "$env:ProgramFiles\Autodesk\Revit $_\RevitAPI.dll"
    })
}
if (!$Years.Count) { throw "No supported Revit installation was found." }
if (!$PrepareOnly -and (Get-Process -Name Revit -ErrorAction SilentlyContinue)) {
    throw "Close Revit before changing add-in registrations."
}
foreach ($year in $Years) {
    if ($year -notin $supported) { throw "Unsupported Revit year: $year" }
    $hostDir = "$env:ProgramFiles\Autodesk\Revit $year"
    $addinDir = "$env:APPDATA\Autodesk\Revit\Addins\$year"
    $manifest = Join-Path $addinDir "NNI-CDE.addin"
    if (!$PrepareOnly -and (Test-Path -LiteralPath $manifest)) {
        $old = ([xml](Get-Content -LiteralPath $manifest -Raw)).RevitAddIns.AddIn
        if ($old.AddInId -ne $guid -or $old.FullClassName -notin "NniCde.Publish","NniCde.Publisher") {
            throw "A different add-in owns $manifest."
        }
    }
    if ($Uninstall) {
        if ($PrepareOnly) { throw "Use -Uninstall on its own." }
        if (Test-Path -LiteralPath $manifest) { Remove-Item -LiteralPath $manifest }
        continue
    }
    $installed = Test-Path -LiteralPath "$hostDir\RevitAPI.dll"
    if (!$installed -and !($PrepareOnly -and $year -eq 2025)) { throw "Revit $year not found." }
    $tfm = "net48"
    if ($year -ge 2025) {
        $runtime = "net8.0"
        if ($installed) {
            $runtime = (Get-Content -LiteralPath "$hostDir\RevitAPI.runtimeconfig.json" -Raw | ConvertFrom-Json).runtimeOptions.tfm
        }
        if ($runtime -notin "net8.0","net10.0") { throw "Unsupported runtime: $runtime" }
        $tfm = "$runtime-windows"
    }
    $build = Join-Path $PSScriptRoot "bin\Release\$year\$tfm"
    if (!$FromPackage) {
        dotnet build "$PSScriptRoot\NniCde.csproj" -c Release "-p:RevitYear=$year" "-p:TargetFramework=$tfm" "-p:RevitHome=$hostDir"
        if ($LASTEXITCODE -ne 0) { throw "Build failed for $year." }
    }
    $assembly = (Resolve-Path -LiteralPath "$build\NniCde.dll").Path
    if ($PrepareOnly) {
        $manifest = Join-Path $build "NNI-CDE.addin"
    } else {
        $hash = (Get-FileHash -LiteralPath $assembly -Algorithm SHA256).Hash
        $dest = Join-Path $env:LOCALAPPDATA "NNI-CDE\Publisher\$year\$tfm\$hash"
        New-Item -ItemType Directory -Path $dest,$addinDir -Force | Out-Null
        $installedDll = Join-Path $dest "NniCde.dll"
        if (!(Test-Path -LiteralPath $installedDll)) { Copy-Item -LiteralPath $assembly -Destination $installedDll }
        if ((Get-FileHash -LiteralPath $installedDll -Algorithm SHA256).Hash -ne $hash) { throw "DLL verification failed." }
        $assembly = $installedDll
    }
    $xml = @"
<?xml version="1.0" encoding="utf-8"?>
<RevitAddIns>
  <AddIn Type="Application">
    <Name>NNI-CDE Publisher</Name>
    <Assembly>$([Security.SecurityElement]::Escape($assembly))</Assembly>
    <AddInId>$guid</AddInId>
    <FullClassName>NniCde.Publisher</FullClassName>
    <VendorId>NNIC</VendorId>
    <VendorDescription>Nhat Nam Infotech</VendorDescription>
  </AddIn>
</RevitAddIns>
"@
    [IO.File]::WriteAllText($manifest,$xml,[Text.UTF8Encoding]::new($false))
    $entry = ([xml](Get-Content -LiteralPath $manifest -Raw)).RevitAddIns.AddIn
    if (!(Test-Path -LiteralPath $entry.Assembly) -or $entry.FullClassName -ne "NniCde.Publisher") { throw "Invalid manifest." }
    Write-Output $manifest
}
