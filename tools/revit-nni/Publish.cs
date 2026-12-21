using System.IO;
using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Forms = System.Windows.Forms;

namespace NniCde;

[Transaction(TransactionMode.Manual)]
public sealed class Publish : IExternalCommand
{
    public Result Execute(ExternalCommandData commandData, ref string message, ElementSet elements)
    {
        var doc = commandData.Application.ActiveUIDocument?.Document;
        if (doc == null || doc.IsFamilyDocument || doc.IsReadOnly) {
            message = "Cần mở một dự án Revit có quyền chỉnh sửa.";
            return Result.Failed;
        }
        using var dialog = new Forms.Form {
            Text = "NNI-CDE · Xuất IFC4", Width = 590, Height = 338, StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false,
            AutoScaleMode = AutoScaleMode.Dpi
        };
        Forms.TextBox Field(string label, int top, string text = "") {
            dialog.Controls.Add(new Forms.Label { Text = label, Left = 18, Top = top, Width = 525 });
            var box = new Forms.TextBox { Left = 18, Width = 530, Top = top + 23, Text = text };
            dialog.Controls.Add(box);
            return box;
        }
        var folder = Field("Liên kết thư mục WIP của NNI-CDE", 16);
        var code = Field("Mã hồ sơ không gồm đuôi .ifc", 78, Path.GetFileNameWithoutExtension(doc.Title));
        var key = Field("Khóa API có quyền ghi (chỉ dùng lần này)", 140);
        key.UseSystemPasswordChar = true;
        var publish = new Forms.Button { Text = "Tiếp tục", DialogResult = DialogResult.OK, Left = 419, Top = 220, Width = 130, Height = 34 };
        dialog.Controls.Add(publish);
        dialog.AcceptButton = publish;
        if (dialog.ShowDialog() != DialogResult.OK) return Result.Cancelled;
        string? tempFile = null;
        DirectoryInfo? dir = null;
        try {
            var endpoint = Transfer.Endpoint(folder.Text);
            var id = code.Text.Trim();
            if (string.IsNullOrWhiteSpace(key.Text) || !System.Text.RegularExpressions.Regex.IsMatch(id, @"^[A-Za-z0-9_-]{1,150}$"))
                throw new ArgumentException("Nhập khóa và mã hồ sơ chỉ gồm chữ Latin, số, dấu gạch ngang hoặc gạch dưới.");
            var file = id + ".ifc";
            var confirm = $"Gửi toàn bộ mô hình IFC4 dưới tên {file} tới {endpoint.GetLeftPart(UriPartial.Authority)}?\n\n{endpoint.AbsolutePath}\n\nTệp trùng tên sẽ tạo phiên bản mới. Chỉ tiếp tục nếu đây là máy chủ của bạn.";
            if (Forms.MessageBox.Show(confirm, "NNI-CDE", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                return Result.Cancelled;
            dir = Directory.CreateTempSubdirectory("NNI-CDE-");
            tempFile = Path.Combine(dir.FullName, file);
            using (var transaction = new Transaction(doc, "NNI-CDE IFC")) {
                transaction.Start();
                using var options = new IFCExportOptions { FileVersion = IFCVersion.IFC4 };
                if (!doc.Export(dir.FullName, file, options)) throw new InvalidOperationException("Revit không xuất được IFC.");
                transaction.RollBack();
            }
            using var model = File.OpenRead(tempFile);
            using var client = Transfer.Client();
            using var cancel = new CancellationTokenSource();
            using var progress = new Forms.Form { Text = "NNI-CDE · Đang tải IFC lên…", Width = 420, Height = 105, StartPosition = FormStartPosition.CenterScreen };
            progress.Controls.Add(new ProgressBar { Dock = DockStyle.Fill, Style = ProgressBarStyle.Marquee });
            int? version = null;
            Exception? failure = null;
            bool finished = false;
            progress.FormClosing += (_, e) => { if (!finished) { e.Cancel = true; cancel.Cancel(); } };
            progress.Shown += async (_, _) => {
                try { version = await Transfer.Send(client, endpoint, key.Text, file, model, cancel.Token); }
                catch (Exception error) { failure = error; }
                finally { finished = true; progress.Close(); }
            };
            progress.ShowDialog();
            if (failure is OperationCanceledException) {
                Autodesk.Revit.UI.TaskDialog.Show("NNI-CDE", "Đã ngắt kết nối. Kiểm tra phiên bản trên CDE trước khi gửi lại.");
                return Result.Cancelled;
            }
            if (failure != null) throw failure;
            if (version == null) return Result.Cancelled;
            Autodesk.Revit.UI.TaskDialog.Show("NNI-CDE", $"Đã tải {file} · V{version}");
            return Result.Succeeded;
        } catch (Exception ex) {
            message = ex is ArgumentException or InvalidDataException ? ex.Message : "Không thể xuất hoặc tải IFC. Kiểm tra mô hình, máy chủ và lịch sử phiên bản trước khi thử lại.";
            return Result.Failed;
        } finally {
            key.Clear();
            try { if (tempFile != null) File.Delete(tempFile); dir?.Delete(); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) {
                Autodesk.Revit.UI.TaskDialog.Show("NNI-CDE", $"Kiểm tra tệp tạm còn lại tại {dir?.FullName}");
            }
        }
    }
}
