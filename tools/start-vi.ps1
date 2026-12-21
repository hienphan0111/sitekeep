# Chạy bản Community trên máy cá nhân với cơ sở dữ liệu PGlite riêng.
[CmdletBinding()]
param([switch]$KhoiTao, [switch]$TroLy, [switch]$Cli, [string]$CliEmail, [ValidateRange(1024,65535)][int]$Port = 8787)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$server = Join-Path $root "apps/server/dist/index.js"
$data = Join-Path $root "apps/server/data-dev-vi"
if (!(Test-Path -LiteralPath $server) -or !(Test-Path -LiteralPath (Join-Path $root "apps/web/dist/index.html"))) {
    throw "Chưa có bản dựng. Chạy npm ci và npm run build ở thư mục gốc."
}
$settings = @{
    NNI_CLI_EMAIL = ""
    NNI_CODEX_EXE = ""
    NNI_CLAUDE_EXE = ""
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
if ($TroLy) {
    if ($Port -eq 11434) { throw "Cổng 11434 dành cho Ollama." }
    $models = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 4
    if ($models.models.name -notcontains "qwen3:0.6b") { throw "Thiếu mô hình qwen3:0.6b." }
    $settings.NNI_OLLAMA_MODEL = "qwen3:0.6b"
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
    if ($Cli) {
        $bins = & (Join-Path $PSScriptRoot "cli-vi.ps1")
        foreach ($key in $bins.Keys) { $settings[$key] = $bins[$key] }
        if (!$bins.Count) { Write-Warning "Không tìm thấy Codex CLI hoặc Claude Code trên máy." }
        if (!$CliEmail) { $CliEmail = $settings.ADMIN_EMAIL }
        if (!$CliEmail) { $CliEmail = Read-Host "Email tài khoản quản trị NNI-CDE cá nhân được dùng CLI" }
        $settings.NNI_CLI_EMAIL = $CliEmail.Trim()
        if ($settings.NNI_CLI_EMAIL -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw "Email chưa hợp lệ." }
        Write-Host "Chỉ bật CLI trên máy cá nhân. Câu hỏi và trích đoạn sẽ gửi ra ngoài sau khi bạn xác nhận."
    }
    foreach ($key in $settings.Keys) {
        $backup[$key] = [Environment]::GetEnvironmentVariable($key, "Process")
        [Environment]::SetEnvironmentVariable($key, $settings[$key], "Process")
    }
    Write-Host "Khi máy chủ sẵn sàng, mở http://127.0.0.1:$Port . Nhấn Ctrl+C để dừng."
    & node $server
    if ($LASTEXITCODE -ne 0) { throw "Không thể chạy NNI-CDE. Nếu chưa tạo được tài khoản lần đầu, chạy lại với -KhoiTao." }
} finally {
    foreach ($key in $backup.Keys) {
        if ($null -eq $backup[$key]) { Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue }
        else { [Environment]::SetEnvironmentVariable($key, $backup[$key], "Process") }
    }
    $settings.Clear()
    if ($secret) { $secret.Dispose() }
}
