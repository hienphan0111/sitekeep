using namespace System.Windows.Forms
using namespace System.Drawing
using namespace System.IO

[CmdletBinding()]
param([switch]$SelfTest)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Application]::EnableVisualStyles()
$settingsFile = Join-Path $PSScriptRoot 'settings.json'
$resultFile = Join-Path $PSScriptRoot 'result.json'
$syncFile = Join-Path $PSScriptRoot 'sync.ps1'

function Resolve-BackupDestination([string]$Path) {
    $value = $Path.Trim().Replace('/', '\')
    # Drive letters (including mapped drives) and UNC shares. Never expand
    # environment variables or evaluate input as a PowerShell expression.
    if ($value -notmatch '^(?:[A-Za-z]:\\|\\\\(?![.?]\\)[^\\]+\\[^\\]+(?:\\|$))' -or
        $value -match '[*?"<>|\x00-\x1f]' -or $value.Substring(2).Contains(':')) {
        throw 'Nhập đường dẫn đầy đủ, ví dụ D:\NNI-CDE-Backups hoặc \\NAS\DuAn\NNI-CDE.'
    }
    return [Path]::GetFullPath($value)
}

function Save-BackupDestination([string]$Path) {
    $destination = Resolve-BackupDestination $Path
    if (-not [Directory]::Exists($destination)) {
        throw 'Thư mục chưa tồn tại hoặc không truy cập được. Hãy chọn thư mục có sẵn hoặc tạo thư mục trong cửa sổ chọn.'
    }
    $probe = [Path]::Combine($destination, '.nni-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    $stream = [File]::Open($probe, [FileMode]::CreateNew, [FileAccess]::Write, [FileShare]::None)
    try {
        $stream.WriteByte(1)
        $stream.Flush($true)
    } finally {
        $stream.Dispose()
        [File]::Delete($probe)
    }
    $tempFile = $settingsFile + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    try {
        $json = @{folder = $destination} | ConvertTo-Json -Compress
        [File]::WriteAllText($tempFile, $json, [Text.UTF8Encoding]::new($false))
        # Windows PowerShell casts $null to an empty path for this overload.
        if ([File]::Exists($settingsFile)) { [File]::Replace($tempFile, $settingsFile, [NullString]::Value) }
        else { [File]::Move($tempFile, $settingsFile) }
    } finally {
        if ([File]::Exists($tempFile)) { [File]::Delete($tempFile) }
    }
    return $destination
}

function Format-BackupResult($Record) {
    if ($Record.ok -isnot [bool] -or -not $Record.at) { throw 'Thiếu trạng thái đồng bộ.' }
    $time = ([DateTimeOffset]$Record.at).ToLocalTime().ToString('HH:mm dd/MM/yyyy')
    if ($Record.ok) {
        if ($Record.id) { return "Thành công lúc $time · Bản sao $($Record.id)" }
        return "Thành công lúc $time"
    }
    if ($Record.error) { return "Thất bại lúc $time. $($Record.error)" }
    return "Thất bại lúc $time. Kiểm tra kết nối và quyền ghi thư mục."
}

function New-BackupLabel([string]$Text, [float]$Size = 10, [FontStyle]$Style = 'Regular') {
    $label = [Label]::new()
    $label.Text = $Text
    $label.Font = [Font]::new('Segoe UI', $Size, $Style)
    $label.UseMnemonic = $false
    $label.AutoSize = $true
    $label.Dock = 'Fill'
    $label.Margin = [Padding]::new(3, 6, 3, 6)
    return $label
}

function New-BackupButton([string]$Text) {
    $button = [Button]::new()
    $button.Text = $Text
    $button.AutoSize = $true
    $button.AutoSizeMode = 'GrowAndShrink'
    $button.Padding = [Padding]::new(9, 4, 9, 4)
    $button.UseVisualStyleBackColor = $true
    return $button
}

$form = [Form]::new()
$form.Text = 'NNI-CDE  ·  Sao lưu'
$form.StartPosition = 'CenterScreen'
$form.Font = [Font]::new('Segoe UI', 10)
$form.AutoScaleMode = 'Dpi'
$form.AutoScaleDimensions = [SizeF]::new(96, 96)
$form.ClientSize = [Size]::new(654, 400)
$form.MinimumSize = [Size]::new(450, 340)
$form.AutoScroll = $true
$form.BackColor = [SystemColors]::Window
$form.ForeColor = [SystemColors]::WindowText

$panel = [TableLayoutPanel]::new()
$panel.ColumnCount = 1
$panel.AutoSize = $true
$panel.AutoSizeMode = 'GrowAndShrink'
$panel.Dock = 'Top'
$panel.Padding = [Padding]::new(20, 15, 20, 15)
[void]$panel.ColumnStyles.Add([ColumnStyle]::new([SizeType]::Percent, 100))
$panel.Controls.Add((New-BackupLabel 'Thư mục sao lưu' 15 Bold))
$panel.Controls.Add((New-BackupLabel 'Chọn thư mục riêng trên máy hoặc NAS. Đổi thư mục chỉ áp dụng cho các lần đồng bộ tiếp theo. Bản sao cũ vẫn ở vị trí ban đầu.'))
$folder = [TextBox]::new()
$folder.AccessibleName = 'Thư mục nhận bản sao NNI-CDE'
$folder.Dock = 'Fill'
$folder.Margin = [Padding]::new(3, 8, 3, 8)
$panel.Controls.Add($folder)
$actions = [FlowLayoutPanel]::new()
$actions.Dock = 'Fill'
$actions.AutoSize = $true
$actions.WrapContents = $true
$actions.Margin = [Padding]::new(0)
$browse = New-BackupButton '&Chọn thư mục…'
$save = New-BackupButton '&Lưu thay đổi'
$open = New-BackupButton '&Mở thư mục'
$actions.Controls.AddRange(@($browse, $save, $open))
$panel.Controls.Add($actions)
$note = New-BackupLabel ''
$panel.Controls.Add($note)
$panel.Controls.Add((New-BackupLabel 'Lần đồng bộ gần nhất' 11 Bold))
$status = New-BackupLabel 'Chưa có kết quả đồng bộ.'
$panel.Controls.Add($status)
$footer = [FlowLayoutPanel]::new()
$footer.Dock = 'Fill'
$footer.AutoSize = $true
$footer.WrapContents = $true
$footer.Margin = [Padding]::new(0, 8, 0, 0)
$sync = New-BackupButton 'Đồng &bộ ngay'
$close = New-BackupButton 'Đón&g'
$footer.Controls.AddRange(@($sync, $close))
$panel.Controls.Add($footer)
$form.Controls.Add($panel)
$form.CancelButton = $close
$close.DialogResult = 'Cancel'
$timer = [Timer]::new()
$timer.Interval = 2500
$state = @{ saved = ''; process = $null; lastWrite = $null }

function Update-BackupActions {
    $idle = $null -eq $state.process
    $changed = $folder.Text -cne $state.saved
    $folder.ReadOnly = -not $idle
    $browse.Enabled = $idle
    $save.Enabled = $idle -and $changed -and $folder.Text.Trim().Length -gt 0
    $open.Enabled = -not $changed -and $state.saved.Length -gt 0
    $sync.Enabled = $idle -and $open.Enabled
}

function Update-BackupStatus {
    if ($null -ne $state.process) {
        if (-not $state.process.HasExited) { return }
        $state.process.Dispose()
        $state.process = $null
        Update-BackupActions
        if ($state.lastWrite -eq [File]::GetLastWriteTimeUtc($resultFile)) {
            $note.Text = 'Chưa nhận được kết quả mới. Kiểm tra chương trình đồng bộ.'
        } else { $note.Text = '' }
    }
    if (-not [File]::Exists($resultFile)) { $status.Text = 'Chưa có kết quả đồng bộ.'; return }
    try { $status.Text = Format-BackupResult ([File]::ReadAllText($resultFile) | ConvertFrom-Json) }
    catch { $status.Text = 'Chưa đọc được kết quả đồng bộ.' }
}

try {
    if ($SelfTest) {
        foreach ($valid in @('D:\Dự án\NNI-CDE', '\\NAS\DuAn\NNI-CDE', 'Z:\')) {
            if ((Resolve-BackupDestination $valid) -ne $valid) { throw "Đường dẫn sai $valid" }
        }
        foreach ($invalid in @('', '.', '..\test', 'D:test', '\test', '\\NAS', '\\.\pipe\test', '\\?\D:\x', 'C:\x:ad', 'D:\*')) {
            $rejected = $false
            try { [void](Resolve-BackupDestination $invalid) } catch { $rejected = $true }
            if (-not $rejected) { throw "Đã chấp nhận đường dẫn không hợp lệ $invalid" }
        }
        $record = @{ok = $true; at = '2026-12-23T03:30:59Z'; id = '20261223T033059Z'}
        if ((Format-BackupResult $record) -notmatch '20261223T033059Z') { throw 'Không hiện mã bản sao.' }
        $record.ok = $false
        $record.error = 'Lỗi thử'
        if ((Format-BackupResult $record) -notmatch 'Lỗi thử') { throw 'Không hiện lỗi.' }
        $state.saved = $folder.Text = 'D:\Dự án'
        Update-BackupActions
        if (-not $sync.Enabled -or $save.Enabled) { throw 'Sai trạng thái khi đã lưu.' }
        $folder.Text = 'Z:\Khác'
        Update-BackupActions
        if ($sync.Enabled -or -not $save.Enabled) { throw 'Sai trạng thái khi chưa lưu.' }
        foreach ($width in @(450, 654, 960)) {
            $form.ClientSize = [Size]::new($width, 400)
            $form.PerformLayout()
            $panel.PerformLayout()
            foreach ($button in @($browse, $save, $open, $sync, $close)) {
                if ($button.Width -lt $button.PreferredSize.Width -or $button.Right -gt $button.Parent.ClientSize.Width) {
                    throw "Nút không vừa cửa sổ $($button.Text)"
                }
            }
        }
        if ($form.Visible -or $timer.Enabled) { throw 'Chạy thử phải ẩn cửa sổ và không chạy đồng bộ.' }
        Write-Output 'NNI-CDE backup settings self-test passed.'
        return
    }
    if ([File]::Exists($settingsFile)) {
        try { $state.saved = Resolve-BackupDestination ([File]::ReadAllText($settingsFile) | ConvertFrom-Json).folder }
        catch { $note.Text = 'Chưa đọc được cấu hình. Hãy chọn lại thư mục.' }
    }
    $folder.Text = $state.saved
    $folder.Add_TextChanged({
        Update-BackupActions
        if ($folder.Text -cne $state.saved) { $note.Text = 'Lưu thay đổi trước khi đồng bộ.' }
        else { $note.Text = '' }
    })
    $browse.Add_Click({
        $dialog = [FolderBrowserDialog]::new()
        try {
            $dialog.Description = 'Chọn thư mục nhận bản sao NNI-CDE'
            if ([Directory]::Exists($folder.Text)) { $dialog.SelectedPath = $folder.Text }
            if ($dialog.ShowDialog($form) -eq 'OK') { $folder.Text = $dialog.SelectedPath }
        } finally { $dialog.Dispose() }
    })
    $save.Add_Click({
        try {
            $state.saved = Save-BackupDestination $folder.Text
            $folder.Text = $state.saved
            $note.Text = 'Đã kiểm tra quyền ghi và lưu thư mục.'
        } catch { $note.Text = 'Chưa lưu. ' + $_.Exception.Message }
        Update-BackupActions
    })
    $open.Add_Click({
        try {
            if (-not [Directory]::Exists($state.saved)) { throw 'Thư mục không khả dụng.' }
            Invoke-Item -LiteralPath $state.saved
        } catch { $note.Text = 'Không thể mở thư mục. Hãy kiểm tra đường dẫn và kết nối.' }
    })
    $sync.Add_Click({
        try {
            if (-not [File]::Exists($syncFile)) { throw 'Không tìm thấy sync.ps1.' }
            if (-not [Directory]::Exists($state.saved)) { throw 'Thư mục không khả dụng.' }
            $state.lastWrite = [File]::GetLastWriteTimeUtc($resultFile)
            $state.process = Start-Process -FilePath "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -WindowStyle Hidden -ArgumentList @('-NoProfile', '-File', ('"{0}"' -f $syncFile)) -PassThru
            $note.Text = 'Đang đồng bộ. Bạn có thể đóng cửa sổ này.'
            Update-BackupActions
        } catch { $note.Text = 'Không thể bắt đầu đồng bộ. ' + $_.Exception.Message }
    })
    Update-BackupActions
    Update-BackupStatus
    $timer.Add_Tick({ Update-BackupStatus })
    $timer.Start()
    [void]$form.ShowDialog()
} finally {
    $timer.Dispose()
    if ($null -ne $state.process) { $state.process.Dispose() }
    $form.Dispose()
}
