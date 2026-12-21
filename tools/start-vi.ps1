# Chạy bản Community trên máy cá nhân với cơ sở dữ liệu PGlite riêng.
[CmdletBinding()]
param([switch]$KhoiTao, [ValidateRange(1024,65535)][int]$Port = 8787)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$server = Join-Path $root "apps/server/dist/index.js"
$data = Join-Path $root "apps/server/data-dev-vi"
if (!(Test-Path -LiteralPath $server) -or !(Test-Path -LiteralPath (Join-Path $root "apps/web/dist/index.html"))) {
    throw "Chưa có bản dựng. Chạy npm ci và npm run build ở thư mục gốc."
}
$settings = @{
    HOST = "127.0.0.1"
    PORT = "$Port"
    CDE_DEFAULT_LANGUAGE = "vi"
    DATA_DIR = $data
    DATABASE_URL = ""
    CDE_STORAGE = "local"
    ADMIN_EMAIL = ""
    ADMIN_PASSWORD = ""
    ADMIN_MUST_CHANGE_PASSWORD = "0"
}
$backup = @{}
try {
    if ($KhoiTao -or !(Test-Path -LiteralPath (Join-Path $data "db"))) {
        $settings.ADMIN_EMAIL = (Read-Host "Email quản trị viên đầu tiên").Trim()
        if ($settings.ADMIN_EMAIL -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw "Email chưa hợp lệ." }
        $secret = Read-Host "Tự đặt mật khẩu quản trị viên (ít nhất 10 ký tự)" -AsSecureString
        $settings.ADMIN_PASSWORD = [Net.NetworkCredential]::new("", $secret).Password
        if ($settings.ADMIN_PASSWORD.Length -lt 10) { throw "Mật khẩu quá ngắn." }
    }
    foreach ($key in $settings.Keys) {
        $backup[$key] = [Environment]::GetEnvironmentVariable($key, "Process")
        [Environment]::SetEnvironmentVariable($key, $settings[$key], "Process")
    }
    Write-Host "Khi máy chủ sẵn sàng, mở http://127.0.0.1:$Port . Nhấn Ctrl+C để dừng."
    & node $server
    if ($LASTEXITCODE -ne 0) { throw "Không thể chạy SiteKeep. Nếu chưa tạo được tài khoản lần đầu, chạy lại với -KhoiTao." }
} finally {
    foreach ($key in $backup.Keys) {
        if ($null -eq $backup[$key]) { Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue }
        else { [Environment]::SetEnvironmentVariable($key, $backup[$key], "Process") }
    }
    $settings.Clear()
    if ($secret) { $secret.Dispose() }
}
