using System.Diagnostics;
using System.IO;
using F=System.Windows.Forms;

namespace NniCde;

internal static class Workflows {
    public static void Sync(Session s) {
        var files=s.Listing().files?.Where(f=>new[]{".rvt",".ifc",".pdf",".dwg"}
            .Contains(Path.GetExtension(f.name!),StringComparer.OrdinalIgnoreCase)).OrderBy(f=>f.name).ToArray();
        if(files==null || files.Length==0)throw new InvalidDataException("Chưa có tệp để cập nhật. Dùng Xuất mô hình hoặc Xuất bản vẽ trước.");
        using var form=new Dialog("Đồng bộ phiên bản",s.Destination,"So sánh tệp",367);
        var remote=form.Choice(files,20,105,650);
        form.Label("So sánh tệp đã lưu trên máy với phiên bản hiện tại trên CDE. Chỉ tải lên khi nội dung thay đổi. Không ghi đè mô hình đang mở hoặc đồng bộ với Central.",20,164,650,85);
        var details=form.Label("",20,240,650,62);
        void ShowVersion() {
            var f=(Item)remote.SelectedItem!;
            details.Text=$"V{f.currentVersion}   ·   {f.latest?.revisionCode}   ·   {f.latest?.suitabilityCode}\nSHA-256   {f.latest?.sha256}";
        }
        ShowVersion();
        remote.SelectedIndexChanged+=(_,_)=>ShowVersion();
        form.Ask();
        var selected=(Item)remote.SelectedItem!;
        var ext=Path.GetExtension(selected.name!);
        var name=Plan.Name(Path.GetFileNameWithoutExtension(selected.name!),ext.TrimStart('.').ToLowerInvariant());
        if(name!=selected.name)throw new InvalidDataException("Tên tệp trên CDE không khớp mã hồ sơ.");
        using var picker=new F.OpenFileDialog{Title="Chọn tệp đã lưu đúng tên "+name,Filter="Hồ sơ|*"+ext,FileName=name,CheckFileExists=true};
        if(picker.ShowDialog()!=F.DialogResult.OK)throw new OperationCanceledException();
        if(!string.Equals(Path.GetFileName(picker.FileName),name,StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Tệp trên máy phải có cùng tên với hồ sơ đã chọn.");
        var hash=Dialog.Wait("So sánh nội dung",ct=>Task.Run(()=>SavedFile.Digest(picker.FileName),ct));
        if(string.Equals(hash,selected.latest!.sha256,StringComparison.OrdinalIgnoreCase)) {
            Dialog.Tell($"Nội dung trùng V{selected.currentVersion}. Không tạo phiên bản mới.");
            return;
        }
        using var change=new Dialog($"Cập nhật V{selected.currentVersion} → V{selected.currentVersion+1}",
            "Nội dung khác với CDE. Kiểm tra chiều cập nhật và mã sửa đổi. Tệp nguồn: "+picker.FileName,"Kiểm tra",273);
        var status=change.Field("Mục đích sử dụng",selected.latest.suitabilityCode??s.Status,20,114,300);
        var rev=change.Field("Lần sửa đổi",selected.latest.revisionCode??s.Revision,340,114,330);
        change.Ask();
        Publish.Run(s,null,[new Output(name,local:picker.FileName)],new Codes(status.Text,rev.Text),false,selected);
    }

    public static void Submit(Session s) {
        var files=s.Listing().files??[];
        if(files.Length==0)throw new InvalidDataException("Không có tệp trong thư mục đang chọn.");
        var flows=s.Api<Item[]>("/workflow-templates?kind=review");
        if(flows.Length==0)throw new InvalidDataException("Dự án chưa có quy trình xét duyệt.");
        using var form=new Dialog("Gửi xét duyệt",s.Destination,"Xem trước phiếu",620);
        form.Label("Quy trình",20,94,650);
        var flow=form.Choice(flows,20,120,650);
        var title=form.Field("Tên phiếu","",20,160,650);
        var list=form.Add(new F.CheckedListBox{CheckOnClick=true,HorizontalScrollbar=true},20,228,650,220);
        list.Items.AddRange(files);
        var target=form.Add(new F.CheckBox{Text="Chọn thư mục nhận sau khi duyệt"},20,472,330,32);
        var status=form.Field("Mục đích sử dụng ở đích","",367,462,303);
        status.Enabled=false;
        target.CheckedChanged+=(_,_)=>status.Enabled=target.Checked;
        form.Ask();
        var chosen=list.CheckedItems.Cast<Item>().ToArray();
        if(chosen.Length is 0 or >500 || string.IsNullOrWhiteSpace(title.Text))
            throw new ArgumentException("Điền tên phiếu và chọn 1–500 tệp.");
        var body=new Review {name=title.Text.Trim(),templateId=((Item)flow.SelectedItem!).Id,
            versionIds=chosen.Select(f=>f.latest!.Id).ToArray()};
        if(target.Checked) {
            body.targetFolderId=s.Browse(s.Project).item.Id;
            if(!string.IsNullOrWhiteSpace(status.Text))body.targetSuitability=status.Text.Trim().ToUpperInvariant();
        }
        var preview=s.Api<Item>("/reviews/preview",body);
        if(!preview.ok)throw new InvalidDataException("Không thể tạo phiếu.\n"+string.Join("\n",preview.problems??[]));
        using var confirm=new Dialog("Xác nhận gửi xét duyệt",s.Destination,"Gửi xét duyệt",495);
        confirm.Label($"{flow.SelectedItem} · {body.name}\nĐích: {preview.targetFolderPath??"Theo quy trình"}  {body.targetSuitability}",20,103,650,72);
        confirm.Add(new F.ListBox{HorizontalScrollbar=true},20,180,650,240).Items.AddRange(chosen);
        confirm.Ask();
        try {
            var review=s.Api<Item>("/reviews",body);
            Dialog.Tell("Đã tạo phiếu: "+(review.name??review.Id));
        } catch(Exception ex) when(ex is not InvalidDataException) {
            throw new InvalidDataException("Chưa xác nhận được kết quả. Kiểm tra danh sách phiếu trước khi gửi lại.");
        }
    }

    public static void Assistant(Session s) {
        using var form=new Dialog("Trợ lý hồ sơ",s.Project.name+" · Mở NNI-CDE trong trình duyệt. Đăng nhập bằng tài khoản của bạn. Không tự động gửi mô hình hoặc khóa API.","Mở trợ lý",246);
        var choice=form.Choice(new[]{"Codex CLI · ChatGPT","Claude Code · Claude","Ollama · Trên máy","Từ khóa"},20,105,650);
        form.Ask();
        var provider=new[]{"codex","claude","ollama","keyword"}[choice.SelectedIndex];
        var url=new Uri(s.Origin,$"/projects/{s.Project.Id}/today?assistant={provider}#nni-question");
        Process.Start(new ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
    }
}
