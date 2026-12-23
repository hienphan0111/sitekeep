$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$utf = [Text.UTF8Encoding]::new($false)
try {
    $lock = [IO.File]::Open("$PSScriptRoot\sync.lock",'OpenOrCreate','ReadWrite','None')
} catch { exit 2 }
try {
    $settings = [IO.File]::ReadAllText("$PSScriptRoot\settings.json") | ConvertFrom-Json
    $pair = $utf.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$PSScriptRoot\receiver.dpapi"),$null,'CurrentUser')) | ConvertFrom-Json
    $node = [IO.File]::ReadAllText("$PSScriptRoot\node.txt")
    $payload = @{folder=$settings.folder;origin=$pair.origin;token=$pair.token;identity=$pair.identity;age="$PSScriptRoot\age.exe";controlDir=$PSScriptRoot} | ConvertTo-Json -Compress
    $OutputEncoding = $utf
    $raw = $payload | & $node "$PSScriptRoot\receive.mjs"
    $result = $raw | ConvertFrom-Json
    if (!$result.ok) {
        $message = switch -Regex ($result.error) {
            '^(ENOENT|EACCES|EPERM)$' { 'Kiểm tra thư mục đích và quyền ghi.' }
            '^(space|ENOSPC)$' { 'Không đủ chỗ trống tại đích sao lưu.' }
            '^damaged$' { 'Tệp không khớp SHA-256. Đã giữ nguyên tệp cũ.' }
            '^identity$' { 'Không giải mã được bằng khóa trên máy này.' }
            '^HTTP 401$' { 'Máy nhận chưa được ghép nối với máy chủ.' }
            '^HTTP 404$' { 'Chưa có bản sao mã hóa trên máy chủ.' }
            default { 'Kiểm tra kết nối máy chủ và thư mục đích.' }
        }
        $result=[pscustomobject]@{ok=$false;error=$message}
    }
} catch {
    $result=[pscustomobject]@{ok=$false;error='Kiểm tra cấu hình, tài khoản Windows và kết nối.'}
} finally {
    try {
        $result | Add-Member -NotePropertyName at -NotePropertyValue ([DateTimeOffset]::UtcNow.ToString('o')) -Force
        [IO.File]::WriteAllText("$PSScriptRoot\result.tmp",($result | ConvertTo-Json -Compress),$utf)
        if ([IO.File]::Exists("$PSScriptRoot\result.json")) {
            [IO.File]::Replace("$PSScriptRoot\result.tmp","$PSScriptRoot\result.json",[NullString]::Value)
        } else { [IO.File]::Move("$PSScriptRoot\result.tmp","$PSScriptRoot\result.json") }
    } finally { $lock.Dispose() }
}
if (!$result.ok) { exit 1 }
