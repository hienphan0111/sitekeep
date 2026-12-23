[CmdletBinding(DefaultParameterSetName='Recover')]
param(
    [Parameter(Mandatory,ParameterSetName='Recover')][string]$Archive,
    [Parameter(Mandatory,ParameterSetName='Recover')][string]$OutputTar,
    [Parameter(Mandatory,ParameterSetName='Escrow')][string]$ExportEncryptedIdentity
)
# Interactive recovery only. Always write to a new file, never to a running service.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$pair = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$PSScriptRoot\receiver.dpapi"),$null,'CurrentUser')) | ConvertFrom-Json
$OutputEncoding = [Text.UTF8Encoding]::new($false)
if ($PSCmdlet.ParameterSetName -eq 'Escrow') {
    if (Test-Path -LiteralPath $ExportEncryptedIdentity) { throw 'Destination exists.' }
    $pair.identity | & "$PSScriptRoot\age.exe" -p -o $ExportEncryptedIdentity
} else {
    if (Test-Path -LiteralPath $OutputTar) { throw 'Destination exists.' }
    if (![IO.File]::Exists($Archive)) { throw 'Archive not found.' }
    $pair.identity | & "$PSScriptRoot\age.exe" -d -i - -o $OutputTar $Archive
}
if ($LASTEXITCODE -ne 0) { throw 'age failed. Do not use incomplete output.' }
