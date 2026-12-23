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
$keyFile = Join-Path $PSScriptRoot 'key-backup.ps1'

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

function Read-BackupDays($Value) {
    # Missing in older settings.json. Never coerce a boolean, decimal or string to a deletion policy.
    if ($null -eq $Value) { return $null }
    if (($Value -isnot [int] -and $Value -isnot [long]) -or $Value -lt 1 -or $Value -gt 3650) {
        throw 'Thời hạn phải là số nguyên từ 1 đến 3650 ngày.'
    }
    return [int]$Value
}

function Save-BackupDestination([string]$Path, $RetentionDays) {
    $destination = Resolve-BackupDestination $Path
    $retention = Read-BackupDays $RetentionDays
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
        $json = @{folder = $destination; retentionDays = $retention} | ConvertTo-Json -Compress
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
        $summary = "Thành công lúc $time"
        if ($Record.id) { $summary += " · Bản sao $($Record.id)" }
        if ($null -ne $Record.retention) {
            $summary += " · Đã xóa $($Record.retention.removed) bản hết hạn."
            if ($Record.retention.failed) { $summary += ' Chưa dọn xong. Hãy kiểm tra thư mục và quyền xóa.' }
        }
        return $summary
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

function New-BackupRow {
    $row = [FlowLayoutPanel]::new()
    $row.Dock = 'Fill'
    $row.AutoSize = $true
    $row.WrapContents = $true
    $row.Margin = [Padding]::new(0)
    return $row
}

function Show-BackupKeyDialog([ValidateSet('Export', 'Verify')][string]$Mode) {
    if ($SelfTest) { throw 'Không mở hộp thoại khóa khi chạy thử.' }
    $dialog = if ($Mode -eq 'Export') { [SaveFileDialog]::new() } else { [OpenFileDialog]::new() }
    try {
        $dialog.Filter = 'Khóa dự phòng NNI-CDE (*.age)|*.age'
        $dialog.DefaultExt = 'age'
        $dialog.RestoreDirectory = $true
        $dialog.CheckPathExists = $true
        if ($Mode -eq 'Export') {
            $dialog.Title = 'Lưu khóa dự phòng ở nơi tách biệt với bản sao'
            $dialog.FileName = 'NNI-CDE-khoa-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.age'
            $dialog.InitialDirectory = [Environment]::GetFolderPath('MyDocuments')
            $dialog.AddExtension = $true
            $dialog.OverwritePrompt = $false
        } else {
            $dialog.Title = 'Chọn khóa dự phòng cần kiểm tra'
            $dialog.CheckFileExists = $true
            $dialog.Multiselect = $false
        }
        if ($dialog.ShowDialog($form) -ne 'OK') { return }
        $chosen = $dialog.FileName
        if ([Path]::GetExtension($chosen) -ine '.age') {
            [void][MessageBox]::Show($form, 'Hãy chọn tệp có đuôi .age.', 'NNI-CDE', 'OK', 'Warning')
            return
        }
        if ($Mode -eq 'Export' -and ([File]::Exists($chosen) -or [Directory]::Exists($chosen))) {
            [void][MessageBox]::Show($form, 'Tên này đã tồn tại. Hãy chọn tên khác để giữ nguyên tệp cũ.', 'NNI-CDE', 'OK', 'Warning')
            return
        }
        # The child script owns its password prompt and exclusively creates new output files.
        & $keyFile -Mode $Mode -Path $chosen -Owner $form
    } catch {
        [void][MessageBox]::Show($form, 'Không thể mở công cụ khóa. Hãy kiểm tra cài đặt NNI-CDE Backup.', 'NNI-CDE', 'OK', 'Error')
    } finally { $dialog.Dispose() }
}

$form = [Form]::new()
$form.Text = 'NNI-CDE  ·  Sao lưu'
$form.StartPosition = 'CenterScreen'
$form.Font = [Font]::new('Segoe UI', 10)
$form.AutoScaleMode = 'Dpi'
$form.AutoScaleDimensions = [SizeF]::new(96, 96)
$form.ClientSize = [Size]::new(720, 650)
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
$panel.Controls.Add((New-BackupLabel 'Sao lưu trên Windows' 15 Bold))
$status = New-BackupLabel 'Chưa có kết quả đồng bộ.'
$status.AccessibleName = 'Kết quả đồng bộ gần nhất'
$panel.Controls.Add($status)
$panel.Controls.Add((New-BackupLabel 'Thư mục nhận bản sao' 11 Bold))
$folder = [TextBox]::new()
$folder.AccessibleName = 'Thư mục nhận bản sao NNI-CDE'
$folder.Dock = 'Fill'
$folder.Margin = [Padding]::new(3, 8, 3, 8)
$panel.Controls.Add($folder)
$actions = New-BackupRow
$browse = New-BackupButton '&Chọn thư mục…'
$open = New-BackupButton '&Mở thư mục'
$actions.Controls.AddRange(@($browse, $open))
$panel.Controls.Add($actions)
$panel.Controls.Add((New-BackupLabel 'Chọn thư mục trên máy hoặc NAS. Khi đổi thư mục, các bản sao cũ vẫn ở vị trí ban đầu.'))

$panel.Controls.Add((New-BackupLabel 'Thời hạn lưu trên máy này' 11 Bold))
$policy = New-BackupRow
$expire = [CheckBox]::new()
$expire.Text = '&Tự động xóa bản sao sau'
$expire.AutoSize = $true
$expire.Margin = [Padding]::new(3, 6, 6, 3)
$days = [TextBox]::new()
$days.AccessibleName = 'Thời hạn lưu bản sao, từ 1 đến 3650 ngày'
$days.Text = '90'
$days.Width = 70
$days.TextAlign = 'Center'
$days.Enabled = $false
$policy.Controls.AddRange(@($expire, $days, (New-BackupLabel 'ngày (1–3650)')))
$panel.Controls.Add($policy)
$panel.Controls.Add((New-BackupLabel 'Chỉ xóa bản sao hết hạn trong thư mục đã chọn sau khi đồng bộ thành công. Luôn giữ ít nhất 3 bản sao mới nhất đã kiểm tra.'))
$confirm = [CheckBox]::new()
$confirm.Text = 'Tôi đồng ý xóa các bản sao hết hạ&n.'
$confirm.AutoSize = $true
$confirm.Visible = $false
$panel.Controls.Add($confirm)

$panel.Controls.Add((New-BackupLabel 'Khóa dự phòng' 11 Bold))
$panel.Controls.Add((New-BackupLabel 'Lưu khóa .age tách khỏi thư mục sao lưu. Chỉ nhập mật khẩu trên máy này và cất mật khẩu riêng với tệp khóa.'))
$keyActions = New-BackupRow
$exportKey = New-BackupButton '&Xuất khóa dự phòng'
$verifyKey = New-BackupButton '&Kiểm tra khóa'
$keyActions.Controls.AddRange(@($exportKey, $verifyKey))
$panel.Controls.Add($keyActions)

$note = New-BackupLabel ''
$panel.Controls.Add($note)
$footer = New-BackupRow
$footer.Margin = [Padding]::new(0, 8, 0, 0)
$save = New-BackupButton '&Lưu thay đổi'
$sync = New-BackupButton 'Đồng &bộ ngay'
$close = New-BackupButton 'Đón&g'
$footer.Controls.AddRange(@($save, $sync, $close))
$panel.Controls.Add($footer)
$form.Controls.Add($panel)
$form.CancelButton = $close
$close.DialogResult = 'Cancel'
$timer = [Timer]::new()
$timer.Interval = 2500
$state = @{ saved = ''; savedDays = $null; invalid = $false; process = $null; lastWrite = $null }

function Get-SelectedDays {
    if (-not $expire.Checked) { return $null }
    $value = $days.Text.Trim()
    if ($value -notmatch '^[1-9][0-9]{0,3}$') { throw 'Nhập số nguyên từ 1 đến 3650 ngày.' }
    return Read-BackupDays ([int]$value)
}

function Update-BackupActions([switch]$ShowHint) {
    $idle = $null -eq $state.process
    $newFolder = $folder.Text -cne $state.saved
    $valid = $true
    try { $selected = Get-SelectedDays }
    catch { $valid = $false; $selected = $null }
    $changed = $newFolder -or $state.invalid -or $selected -ne $state.savedDays
    $needsConsent = $null -ne $selected -and ($newFolder -or $null -eq $state.savedDays -or $selected -lt $state.savedDays)
    $folder.ReadOnly = -not $idle
    $browse.Enabled = $idle
    $expire.Enabled = $idle
    $days.Enabled = $idle -and $expire.Checked
    $confirm.Visible = $needsConsent
    $open.Enabled = -not $newFolder -and $state.saved.Length -gt 0
    $save.Enabled = $idle -and $valid -and $changed -and $folder.Text.Trim().Length -gt 0 -and
        (-not $needsConsent -or $confirm.Checked)
    $sync.Enabled = $idle -and $valid -and -not $changed -and $open.Enabled
    if ($ShowHint) {
        if (-not $valid) { $note.Text = 'Nhập số nguyên từ 1 đến 3650 ngày.' }
        elseif ($needsConsent -and -not $confirm.Checked) { $note.Text = 'Hãy xác nhận việc xóa bản sao hết hạn trước khi lưu.' }
        elseif ($changed) { $note.Text = 'Lưu thay đổi trước khi đồng bộ.' }
        else { $note.Text = '' }
    }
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
    if (-not $SelfTest -and [File]::Exists($settingsFile)) {
        try {
            $config = [File]::ReadAllText($settingsFile) | ConvertFrom-Json
            $state.saved = Resolve-BackupDestination $config.folder
            $state.savedDays = Read-BackupDays $config.retentionDays
        } catch {
            $state.invalid = $true
            $note.Text = 'Chưa đọc được cấu hình. Hãy kiểm tra thư mục và thời hạn trước khi lưu lại.'
        }
    }
    $folder.Text = $state.saved
    if ($null -ne $state.savedDays) {
        $days.Text = [string]$state.savedDays
        $expire.Checked = $true
    }
    # Consent applies only to the displayed folder and retention period.
    $selectionChanged = {
        $confirm.Checked = $false
        Update-BackupActions -ShowHint
    }
    $folder.Add_TextChanged($selectionChanged)
    $days.Add_TextChanged($selectionChanged)
    $expire.Add_CheckedChanged($selectionChanged)
    $confirm.Add_CheckedChanged({ Update-BackupActions -ShowHint })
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
        $record.retention = @{removed = 2; failed = $false}
        if ((Format-BackupResult $record) -notmatch '2 bản') { throw 'Không hiện số bản đã xóa.' }
        $record.retention.failed = $true
        if ((Format-BackupResult $record) -notmatch 'Chưa dọn') { throw 'Không hiện cảnh báo dọn dẹp.' }
        $record.ok = $false
        $record.error = 'Lỗi thử'
        if ((Format-BackupResult $record) -notmatch 'Lỗi thử') { throw 'Không hiện lỗi.' }
        $state.saved = $folder.Text = 'D:\Dự án'
        Update-BackupActions
        if (-not $sync.Enabled -or $save.Enabled) { throw 'Sai trạng thái khi đã lưu.' }
        $folder.Text = 'Z:\Khác'
        Update-BackupActions
        if ($sync.Enabled -or -not $save.Enabled) { throw 'Sai trạng thái khi chưa lưu.' }
        $folder.Text = $state.saved
        foreach ($value in @('0', '-1', '1.5', '3651', '10000', 'x', '')) {
            $expire.Checked = $true
            $days.Text = $value
            Update-BackupActions
            if ($save.Enabled -or $sync.Enabled) { throw 'Chấp nhận số ngày không hợp lệ.' }
        }
        foreach ($value in @('1', '90', '3650')) {
            $days.Text = $value
            Update-BackupActions
            if ($save.Enabled) { throw 'Chưa xác nhận bật xóa.' }
            $confirm.Checked = $true
            Update-BackupActions
            if (-not $save.Enabled) { throw 'Không thể lưu số ngày hợp lệ.' }
        }
        $state.savedDays = 90
        $days.Text = '30'
        if ($save.Enabled -or $confirm.Checked) { throw 'Chưa xác nhận rút ngắn thời hạn.' }
        $days.Text = '365'
        if (-not $save.Enabled) { throw 'Không thể tăng thời hạn.' }
        $days.Text = '90'
        if ($save.Enabled -or -not $sync.Enabled) { throw 'So sánh thời hạn bị lỗi.' }
        $folder.Text = 'Z:\Khác'
        if ($save.Enabled) { throw 'Thư mục mới cần xác nhận lại.' }
        $expire.Checked = $false
        if (-not $save.Enabled -or $days.Enabled) { throw 'Không thể tắt tự xóa.' }
        $expire.Checked = $true
        if ($confirm.Checked) { throw 'Phải xác nhận lại sau khi đổi lựa chọn.' }
        foreach ($bad in @($true, '90', 1.5, 0, 3651)) {
            $rejected = $false
            try { [void](Read-BackupDays $bad) } catch { $rejected = $true }
            if (-not $rejected) { throw 'Cấu hình xóa không hợp lệ.' }
        }
        if ($null -ne (Read-BackupDays $null) -or (Read-BackupDays 90) -ne 90) { throw 'Lỗi đọc cấu hình.' }
        foreach ($width in @(450, 654, 960)) {
            $form.ClientSize = [Size]::new($width, 400)
            $form.PerformLayout()
            $panel.PerformLayout()
            foreach ($button in @($browse, $save, $open, $sync, $close, $exportKey, $verifyKey, $expire, $confirm)) {
                if ($button.Width -lt $button.PreferredSize.Width -or $button.Right -gt $button.Parent.ClientSize.Width) {
                    throw "Nút không vừa cửa sổ $($button.Text)"
                }
            }
        }
        if ($form.Visible -or $timer.Enabled) { throw 'Chạy thử phải ẩn cửa sổ và không chạy đồng bộ.' }
        Write-Output 'NNI-CDE backup settings self-test passed.'
        return
    }
    $exportKey.Add_Click({ Show-BackupKeyDialog Export })
    $verifyKey.Add_Click({ Show-BackupKeyDialog Verify })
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
            Update-BackupActions
            if (-not $save.Enabled) { return }
            $selected = Get-SelectedDays
            $state.saved = Save-BackupDestination $folder.Text $selected
            $state.savedDays = $selected
            $state.invalid = $false
            $confirm.Checked = $false
            $folder.Text = $state.saved
            $note.Text = 'Đã kiểm tra quyền ghi và lưu cài đặt.'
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
            if (-not $sync.Enabled) { return }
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
