# Run the optional portable model service in this console. Ctrl+C stops it.
[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
$runtime = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "NNI-CDE-local"
$exe = Join-Path $runtime "ollama.exe"
if (!(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath "$runtime/models/manifests/registry.ollama.ai/library/qwen3/0.6b")) {
    throw "Missing portable Ollama or qwen3:0.6b. See README.vi.md."
}
if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne '78B3535503C3A79D6B8CD6EB1AE5819497B31B4CE73EAC458A7C0BB1BE1130FF') {
    throw "Unexpected Ollama binary. Verify the local installation."
}
$settings = @{
    OLLAMA_HOST = "127.0.0.1:11434"
    OLLAMA_MODELS = "$runtime/models"
    OLLAMA_NO_CLOUD = "1"
    USERPROFILE = $runtime
}
$saved = @{}
try {
    foreach ($k in $settings.Keys) {
        $saved[$k] = [Environment]::GetEnvironmentVariable($k, "Process")
        [Environment]::SetEnvironmentVariable($k, $settings[$k], "Process")
    }
    & $exe serve
} finally {
    foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], "Process") }
}
