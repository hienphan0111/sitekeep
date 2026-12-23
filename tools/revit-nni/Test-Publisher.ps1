# Windows only. Rebuild from source in an isolated workspace. Never register the add-in.
[CmdletBinding()]
param([switch]$HarnessOnly, [switch]$KeepArtifacts)

$ErrorActionPreference = 'Stop'
$years = 2022, 2024, 2025, 2026, 2027
$parent = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path
$name = 'nni-publisher-' + [Guid]::NewGuid().ToString('N')
$stage = (New-Item -Path (Join-Path $parent $name) -ItemType Directory).FullName
$settings = @{
    DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    DOTNET_NOLOGO = '1'
    NuGetAudit = 'false'
    RestoreConfigFile = Join-Path $stage 'NuGet.Config'
}
$old = @{}
try {
    foreach ($key in $settings.Keys) {
        $old[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
    }
    # Restore from installed targeting packs and the local NuGet cache only.
    Set-Content -LiteralPath $settings.RestoreConfigFile -Encoding UTF8 -Value '<configuration><packageSources><clear /></packageSources></configuration>'
    foreach ($part in '.', 'tests', 'tests\ui') {
        $dir = Join-Path $stage $part
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        foreach ($file in Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot $part) -File) {
            if ($file.Extension -in '.cs', '.csproj' -or $file.Name -eq 'Install.ps1') {
                Copy-Item -LiteralPath $file.FullName -Destination $dir
            }
        }
    }

    $checks = @()
    if (!$HarnessOnly) {
        foreach ($year in $years) {
            $api = Join-Path $env:ProgramFiles "Autodesk\Revit $year\RevitAPI.dll"
            if (!(Test-Path -LiteralPath $api)) {
                if ($year -ne 2025) { throw "Missing Revit $year API. Use -HarnessOnly for UI and protocol checks." }
                Write-Output 'Revit 2025 uses cached API references only.'
            }
        }
        & (Join-Path $stage 'Install.ps1') -Years $years -PrepareOnly
        $checks = @('--', '--artifacts')
    }
    dotnet run -c Release --project (Join-Path $stage 'tests\Contract.csproj') @checks
    if ($LASTEXITCODE -ne 0) { throw 'Publisher contract checks failed.' }
    dotnet run -c Release --project (Join-Path $stage 'tests\ui\Layout.csproj')
    if ($LASTEXITCODE -ne 0) { throw 'Publisher layout checks failed.' }
    Write-Output 'Offline Publisher checks passed. Revit host integration still requires manual acceptance.'
} finally {
    foreach ($key in $old.Keys) {
        [Environment]::SetEnvironmentVariable($key, $old[$key], 'Process')
    }
    if ($KeepArtifacts) {
        Write-Output "Publisher workspace: $stage"
    } else {
        $target = Get-Item -LiteralPath $stage -Force
        if ($target.FullName -ne (Join-Path $parent $name) -or ($target.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Unexpected workspace location. Cleanup skipped.'
        }
        Remove-Item -LiteralPath $target.FullName -Recurse -Force
    }
}
