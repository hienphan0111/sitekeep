[CmdletBinding()]
param(
    [Parameter(Position = 0)][string]$JobPath,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
if (-not $JobPath -or $JobPath -notmatch '\.json$' -or $JobPath -match '^[\\/]{2}') {
    Write-Host 'Chon mot tep .json da xuat tu NNI-CDE.'
    exit 1
}

$priorCodex = $env:NNI_CODEX_EXE
$priorClaude = $env:NNI_CLAUDE_EXE
$code = 1
try {
    $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $root = Join-Path $PSScriptRoot '..\..'
    if (-not (Test-Path -LiteralPath (Join-Path $root 'packages\shared\dist\documents\bim-suggestions.js')) -or
        -not (Test-Path -LiteralPath (Join-Path $root 'apps\server\dist\cde\bim-cli.js'))) {
        Write-Host 'Can dung NNI-CDE truoc. Chay npm run build trong thu muc ma nguon.'
        exit 1
    }
    $options = @()
    if ($DryRun) {
        $options += '--dry-run'
    } else {
        # Never accept an executable path from the job or forward npm shell shims.
        $bins = & (Join-Path $PSScriptRoot '..\cli-vi.ps1')
        $env:NNI_CODEX_EXE = $bins['NNI_CODEX_EXE']
        $env:NNI_CLAUDE_EXE = $bins['NNI_CLAUDE_EXE']
    }
    & $node (Join-Path $PSScriptRoot 'bep-ai.mjs') @options $JobPath
    $code = $LASTEXITCODE
} catch {
    Write-Host 'Khong the khoi dong. Kiem tra Node.js 22 tro len va ban dung NNI-CDE.'
} finally {
    $env:NNI_CODEX_EXE = $priorCodex
    $env:NNI_CLAUDE_EXE = $priorClaude
}
exit $code
