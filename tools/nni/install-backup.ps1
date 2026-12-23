[CmdletBinding()]
param(
    [string]$Destination = 'D:\NNI-CDE-Backups',
    [string]$Origin = 'https://cde.nnibim.com',
    [switch]$EnableSchedule
)
$ErrorActionPreference = 'Stop'
if ($Origin -notmatch '^https://[a-z0-9.-]+(:[0-9]+)?$') { throw 'Invalid HTTPS origin.' }
if ($Destination -notmatch '^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+)') { throw 'Select an absolute folder.' }
Add-Type -AssemblyName System.Security
$homeDir = Join-Path $env:LOCALAPPDATA 'NNI-CDE\Backup'
[void][IO.Directory]::CreateDirectory($homeDir)
$store = Join-Path $homeDir 'receiver.dpapi'
$settings = Join-Path $homeDir 'settings.json'
$utf = [Text.UTF8Encoding]::new($false)
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if ([int](& $node -p 'parseInt(process.versions.node)') -lt 22) { throw 'Requires Node.js 22 or newer.' }
$stage = Join-Path ([IO.Path]::GetTempPath()) ('nni-age-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
try {
    $zip = Join-Path $stage 'age.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-windows-amd64.zip' -OutFile $zip
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne '127128b0b996b289f83515cf623665c720260cbfbb3546fbf5954e5f50b7b45f') {
        throw 'Invalid age 1.4.0 release digest.'
    }
    Expand-Archive -LiteralPath $zip -DestinationPath $stage
    Copy-Item -LiteralPath "$stage\age\age.exe" -Destination "$homeDir\age.exe" -Force
    Copy-Item -LiteralPath "$stage\age\age-plugin-batchpass.exe" -Destination "$homeDir\age-plugin-batchpass.exe" -Force
    if (![IO.File]::Exists($store)) {
        $gen = [Diagnostics.ProcessStartInfo]::new("$stage\age\age-keygen.exe",'-pq=false')
        $gen.CreateNoWindow = $true
        $gen.UseShellExecute = $false
        $gen.RedirectStandardOutput = $true
        $gen.RedirectStandardError = $true
        $process = [Diagnostics.Process]::Start($gen)
        $identity = $process.StandardOutput.ReadToEnd()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0 -or $identity -notmatch 'AGE-SECRET-KEY-1[0-9A-Z]+') { throw 'age-keygen failed.' }
        $process.Dispose()
        $random = [byte[]]::new(32)
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($random) } finally { $rng.Dispose() }
        $token = [BitConverter]::ToString($random).Replace('-','').ToLowerInvariant()
        $encoded = $utf.GetBytes((@{token=$token;identity=$identity;origin=$Origin} | ConvertTo-Json -Compress))
        $safe = [Security.Cryptography.ProtectedData]::Protect($encoded,$null,'CurrentUser')
        $f = [IO.File]::Open($store,'CreateNew','Write','None')
        try { $f.Write($safe,0,$safe.Length) } finally { $f.Dispose() }
    }
    $pair = $utf.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($store),$null,'CurrentUser')) | ConvertFrom-Json
    if ($Origin -cne $pair.origin) { throw 'Receiver is already paired with another origin.' }
    $recipient = $pair.identity | & "$stage\age\age-keygen.exe" -y
    if ($LASTEXITCODE -ne 0 -or $recipient -cnotmatch '^age1[a-z0-9]{58}$') { throw 'Invalid recipient.' }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash($utf.GetBytes($pair.token))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
    # Only these two non-secret values are copied to the VPS.
    [IO.File]::WriteAllText("$homeDir\pairing.env","NNI_AGE_RECIPIENT=$recipient" + [char]10 + "NNI_BACKUP_PULL_HASH=$hash" + [char]10,$utf)
} finally {
    if ([IO.Path]::GetDirectoryName($stage) -eq [IO.Path]::GetTempPath().TrimEnd('\') -and [IO.Path]::GetFileName($stage) -match '^nni-age-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
foreach ($file in 'retention.mjs','receive.mjs','sync.ps1','recover-backup.ps1','key-action.mjs','key-backup.ps1','backup-settings.ps1') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $homeDir $file) -Force
}
[IO.File]::WriteAllText("$homeDir\node.txt",$node,$utf)
if (![IO.File]::Exists($settings)) {
    [void][IO.Directory]::CreateDirectory($Destination)
    [IO.File]::WriteAllText($settings,(@{folder=$Destination} | ConvertTo-Json -Compress),$utf)
}
$ps = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$shortcutPath = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'NNI-CDE Backup.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
if ([IO.File]::Exists($shortcutPath) -and $shortcut.Arguments -notlike "*$homeDir\backup-settings.ps1*") { throw 'Desktop shortcut already exists.' }
$shortcut.TargetPath = $ps
$shortcut.Arguments = '-NoProfile -STA -WindowStyle Hidden -File "'+$homeDir+'\backup-settings.ps1"'
$shortcut.WorkingDirectory = $homeDir
$shortcut.IconLocation = "$env:WINDIR\System32\shell32.dll,46"
$shortcut.Save()
if ($EnableSchedule) {
    $taskName = 'NNI-CDE Backup'
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $action = New-ScheduledTaskAction -Execute $ps -Argument ('-NoProfile -WindowStyle Hidden -File "'+$homeDir+'\sync.ps1"')
    $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existing -and $existing.Actions[0].Arguments -ne $action.Arguments) { throw 'Scheduled task name in use.' }
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(60) -RepetitionInterval (New-TimeSpan -Hours 1)
    $logon = New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 15)
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($trigger,$logon) -Settings $options -Principal $principal -Force | Out-Null
}
Write-Output "Installed in $homeDir. Pair via pairing.env."
