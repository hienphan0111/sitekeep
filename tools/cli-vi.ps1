# Resolve native executables without invoking npm shell wrappers.
$bins = @{}
foreach ($name in "codex","claude") {
    $key = "NNI_$($name.ToUpperInvariant())_EXE"
    $shim = Get-Command "$name.cmd" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($shim) {
        $modules = Join-Path (Split-Path -Parent $shim.Source) "node_modules"
        $pattern = if ($name -eq "codex") {
            "@openai/codex/node_modules/@openai/codex-win32-*/vendor/*/bin/codex.exe"
        } else { "@anthropic-ai/claude-code/bin/claude.exe" }
        $bin = Get-Item -Path (Join-Path $modules $pattern) -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($bin) { $bins[$key] = $bin.FullName; continue }
    }
    $native = Get-Command "$name.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($native) { $bins[$key] = $native.Source }
}
return $bins
