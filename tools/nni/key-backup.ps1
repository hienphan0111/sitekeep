using namespace System.Windows.Forms
using namespace System.Drawing
using namespace System.IO
using namespace System.Diagnostics
using namespace System.Security.Cryptography

[CmdletBinding()]
param(
    [ValidateSet('Export','Verify')][string]$Mode,
    [string]$Path,
    $Owner,
    [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Security
[Application]::EnableVisualStyles()

function Get-KeyInputError([string]$Action, [string]$Password, [string]$Repeat) {
    if ($Password.Length -eq 0) { return 'Nhập mật khẩu của tệp khóa.' }
    if ($Password -match '[\x00\r\n]') { return 'Mật khẩu không được chứa ký tự xuống dòng hoặc ký tự rỗng.' }
    if ($Action -eq 'Export') {
        if ($Password.Trim().Length -lt 12) { return 'Dùng ít nhất 12 ký tự, không tính khoảng trắng ở hai đầu.' }
        if (-not [string]::Equals($Password, $Repeat, [StringComparison]::Ordinal)) { return 'Hai mật khẩu chưa khớp. Hãy nhập lại.' }
    }
}

function Start-KeyOperation([string]$Action, [string]$Destination, [string]$Password) {
    # Only the installed node.exe receives the required fields via a private UTF-8 pipe.
    # In particular, never forward the pairing object or the receiver's transfer token.
    $utf = [Text.UTF8Encoding]::new($false, $true)
    $node = [File]::ReadAllText("$PSScriptRoot\node.txt").Trim()
    $script = "$PSScriptRoot\key-action.mjs"
    if ($node -notmatch '^[A-Za-z]:\\(?:[^:\\]+\\)*node\.exe$' -or
        [DriveInfo]::new($node.Substring(0,3)).DriveType -ne 'Fixed' -or
        -not [File]::Exists($node) -or -not [File]::Exists($script)) { throw 'configuration' }
    $version = [FileVersionInfo]::GetVersionInfo($node)
    if ($version.ProductName -ne 'Node.js' -or $version.ProductMajorPart -lt 22) { throw 'configuration' }

    $info = [ProcessStartInfo]::new($node, ('"{0}"' -f $script))
    $info.WorkingDirectory = $PSScriptRoot
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WindowStyle = 'Hidden'
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $utf
    $info.StandardErrorEncoding = $utf
    $info.EnvironmentVariables.Clear()
    $info.EnvironmentVariables['SystemRoot'] = $env:SystemRoot
    $child = $plain = $payload = $null
    try {
        $plain = [ProtectedData]::Unprotect([File]::ReadAllBytes("$PSScriptRoot\receiver.dpapi"), $null, 'CurrentUser')
        $identity = ($utf.GetString($plain) | ConvertFrom-Json).identity
        $payload = $utf.GetBytes((@{
            mode = $Action
            path = $Destination
            identity = $identity
            passphrase = $Password
            bin = $PSScriptRoot
        } | ConvertTo-Json -Compress))
        $child = [Process]::Start($info)
        $stdout = $child.StandardOutput.ReadToEndAsync()
        $stderr = $child.StandardError.ReadToEndAsync()
        $pipe = $child.StandardInput.BaseStream
        try { $pipe.Write($payload, 0, $payload.Length) } finally { $pipe.Close() }
        return @{ child = $child; stdout = $stdout; stderr = $stderr }
    } catch {
        if ($null -ne $child) { $child.Dispose() }
        throw 'configuration'
    } finally {
        if ($null -ne $plain) { [Array]::Clear($plain, 0, $plain.Length) }
        if ($null -ne $payload) { [Array]::Clear($payload, 0, $payload.Length) }
    }
}

function Receive-KeyOperation($Pending) {
    # No raw process output or exception details in UI, logs or return values.
    try {
        $Pending.child.WaitForExit()
        $code = ($Pending.stdout.GetAwaiter().GetResult() | ConvertFrom-Json).code
        if ($Pending.child.ExitCode -eq 0 -and $code -ceq 'ok') { return 'ok' }
        if ($Pending.child.ExitCode -eq 1 -and $code -cin @('invalid','exists','mismatch','decrypt','configuration','encrypt','io')) {
            return $code
        }
        return 'io'
    } catch { return 'io' }
    finally { $Pending.child.Dispose() }
}

function Get-KeyNotice([string]$Code, [string]$Action) {
    switch ($Code) {
        'ok' {
            if ($Action -eq 'Export') { return 'Đã xuất và kiểm tra khóa dự phòng. Hãy cất mật khẩu riêng với tệp khóa.' }
            return 'Đã giải mã thành công. Khóa dự phòng khớp với khóa trên máy này.'
        }
        'exists' { return 'Tên tệp đã được dùng. Hãy đóng cửa sổ và chọn tên mới. Tệp cũ vẫn được giữ nguyên.' }
        'mismatch' { return 'Mật khẩu mở được tệp nhưng khóa không khớp với khóa trên máy này.' }
        'decrypt' { return 'Không giải mã được tệp khóa. Hãy kiểm tra mật khẩu và tính toàn vẹn của tệp.' }
        'configuration' { return 'Không đọc được khóa hoặc công cụ trên máy. Hãy kiểm tra cài đặt và tài khoản Windows.' }
        'encrypt' { return 'Không mã hóa được khóa. Hãy kiểm tra cài đặt công cụ age.' }
        'invalid' { return 'Tệp khóa hoặc dữ liệu nhập không hợp lệ. Hãy kiểm tra lại.' }
        default { return 'Không hoàn tất được thao tác. Hãy kiểm tra đường dẫn và quyền truy cập tệp.' }
    }
}

function New-KeyLabel([string]$Text) {
    $item = [Label]::new()
    $item.AutoSize = $true
    $item.Dock = 'Fill'
    $item.Margin = [Padding]::new(3, 6, 3, 4)
    $item.Text = $Text
    return $item
}

function New-KeyDialog([string]$Action) {
    $export = $Action -eq 'Export'
    $caption = if ($export) { 'Xuất khóa dự phòng' } else { 'Kiểm tra khóa' }
    $window = [Form]::new()
    $window.Text = 'NNI-CDE  ·  ' + $caption
    $window.Font = [Font]::new('Segoe UI', 10)
    $window.StartPosition = 'CenterParent'
    $window.ShowInTaskbar = $false
    $window.MaximizeBox = $false
    $window.MinimizeBox = $false
    $window.AutoScaleMode = 'Dpi'
    $window.AutoScaleDimensions = [SizeF]::new(96,96)
    $window.ClientSize = [Size]::new(560, $(if ($export) { 380 } else { 305 }))
    $window.MinimumSize = [Size]::new(380,260)
    $window.AutoScroll = $true
    $window.BackColor = [SystemColors]::Window
    $window.ForeColor = [SystemColors]::WindowText
    $grid = [TableLayoutPanel]::new()
    $grid.ColumnCount = 1
    $grid.AutoSize = $true
    $grid.AutoSizeMode = 'GrowAndShrink'
    $grid.Dock = 'Top'
    $grid.Padding = [Padding]::new(18,12,18,12)
    [void]$grid.ColumnStyles.Add([ColumnStyle]::new([SizeType]::Percent, 100))
    $title = New-KeyLabel $caption
    $title.Font = [Font]::new('Segoe UI', 14, [FontStyle]::Bold)
    $grid.Controls.Add($title)
    $guide = if ($export) {
        'Tạo mật khẩu riêng từ 12 ký tự để mã hóa tệp .age trên máy này. Cất mật khẩu và tệp khóa ở hai nơi khác nhau.'
    } else {
        'Nhập mật khẩu của tệp .age. NNI-CDE sẽ giải mã trên máy này để đối chiếu, giữ nguyên khóa đang dùng.'
    }
    $grid.Controls.Add((New-KeyLabel $guide))
    $fields = @()
    foreach ($label in @('&Mật khẩu', '&Nhập lại mật khẩu')) {
        $grid.Controls.Add((New-KeyLabel $label))
        $field = [TextBox]::new()
        $field.UseSystemPasswordChar = $true
        $field.AccessibleName = $label.Replace('&','')
        $field.Dock = 'Fill'
        $grid.Controls.Add($field)
        $fields += $field
        if (-not $export) { break }
    }
    $notice = New-KeyLabel ''
    $notice.UseMnemonic = $false
    $grid.Controls.Add($notice)
    $row = [FlowLayoutPanel]::new()
    $row.AutoSize = $true
    $row.Dock = 'Fill'
    $submit = [Button]::new()
    $submit.Text = if ($export) { '&Xuất khóa' } else { '&Kiểm tra' }
    $cancel = [Button]::new()
    $cancel.Text = '&Hủy'
    $cancel.DialogResult = 'Cancel'
    foreach ($button in @($submit,$cancel)) {
        $button.AutoSize = $true
        $button.AutoSizeMode = 'GrowAndShrink'
        $button.Padding = [Padding]::new(9,4,9,4)
        $button.UseVisualStyleBackColor = $true
        $row.Controls.Add($button)
    }
    $grid.Controls.Add($row)
    $window.Controls.Add($grid)
    $window.AcceptButton = $submit
    $window.CancelButton = $cancel
    $window.ActiveControl = $fields[0]
    return @{ window = $window; fields = $fields; submit = $submit; cancel = $cancel; notice = $notice; pending = $null }
}

if ($SelfTest) {
    # Never read the receiver credentials, start a process or display a window.
    $testValue = 'Mật khẩu thử'
    if ((Get-KeyInputError Export $testValue $testValue) -or
        -not (Get-KeyInputError Export '   12345678901 ' '   12345678901 ') -or
        -not (Get-KeyInputError Export $testValue $testValue.ToUpperInvariant()) -or
        -not (Get-KeyInputError Verify '' '') -or (Get-KeyInputError Verify 'x' '')) { throw 'Validation failed' }
    foreach ($action in @('Export','Verify')) {
        $testUI = New-KeyDialog $action
        try {
            if ($testUI.window.Visible -or $testUI.fields.Count -ne $(if ($action -eq 'Export') { 2 } else { 1 })) { throw 'Wrong dialog' }
            foreach ($field in $testUI.fields) {
                if (-not $field.UseSystemPasswordChar -or -not $field.AccessibleName) { throw 'Invalid password input' }
            }
            foreach ($width in @(380,560,820)) {
                $testUI.window.ClientSize = [Size]::new($width,360)
                $testUI.window.PerformLayout()
                foreach ($button in @($testUI.submit,$testUI.cancel)) {
                    if ($button.Right -gt $button.Parent.ClientSize.Width -or $button.Width -lt $button.PreferredSize.Width) { throw 'Button clipped' }
                }
            }
        } finally { $testUI.window.Dispose() }
    }
    Write-Output 'NNI-CDE key dialog self-test passed.'
    return
}

if (-not $Mode -or $Path -notmatch '^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+\\).+\.age$') {
    throw 'Hãy chọn tệp khóa .age trong NNI-CDE Backup.'
}
$keyUI = New-KeyDialog $Mode
$keyPoll = [Timer]::new()
$keyPoll.Interval = 150
try {
    $keyUI.window.Add_FormClosing({ if ($null -ne $keyUI.pending) { $_.Cancel = $true } })
    $keyUI.submit.Add_Click({
        if ($null -ne $keyUI.pending) { return }
        $validation = Get-KeyInputError $Mode $keyUI.fields[0].Text $(if ($Mode -eq 'Export') { $keyUI.fields[1].Text })
        if ($validation) {
            $keyUI.notice.Text = $validation
            [void]$keyUI.fields[0].Focus()
            return
        }
        $keyUI.submit.Enabled = $keyUI.cancel.Enabled = $false
        $keyUI.notice.Text = 'Đang xử lý khóa trên máy này…'
        $keyUI.window.UseWaitCursor = $true
        foreach ($field in $keyUI.fields) { $field.Enabled = $false }
        try {
            $keyUI.pending = Start-KeyOperation $Mode $Path $keyUI.fields[0].Text
            $keyPoll.Start()
        } catch {
            $keyUI.notice.Text = Get-KeyNotice configuration $Mode
            $keyUI.window.UseWaitCursor = $false
            $keyUI.cancel.Enabled = $true
            $keyUI.cancel.Text = 'Đóng'
        } finally {
            foreach ($field in $keyUI.fields) { $field.Clear() }
        }
    })
    $keyPoll.Add_Tick({
        if (-not $keyUI.pending.child.HasExited) { return }
        $keyPoll.Stop()
        $resultCode = Receive-KeyOperation $keyUI.pending
        $keyUI.pending = $null
        $keyUI.window.UseWaitCursor = $false
        $keyUI.cancel.Enabled = $true
        $message = Get-KeyNotice $resultCode $Mode
        if ($resultCode -eq 'ok') {
            [void][MessageBox]::Show($keyUI.window, $message, 'NNI-CDE', 'OK', 'Information')
            $keyUI.window.DialogResult = 'OK'
        } else {
            $keyUI.notice.Text = $message
            $retry = $resultCode -in @('decrypt','io','encrypt')
            if ($retry) {
                $keyUI.submit.Enabled = $true
                foreach ($field in $keyUI.fields) { $field.Enabled = $true }
                [void]$keyUI.fields[0].Focus()
            } else { $keyUI.cancel.Text = 'Đóng' }
        }
    })
    [void]$keyUI.window.ShowDialog($Owner)
} finally {
    $keyPoll.Dispose()
    foreach ($field in $keyUI.fields) { $field.Clear() }
    $keyUI.window.Dispose()
}
