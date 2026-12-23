using System.Diagnostics;
using System.IO;
using F=System.Windows.Forms;

namespace NniCde;

internal static class Workflows {
    public static void Sync(Session s) {
        var files=s.Listing().files?.Where(f=>new[]{".rvt",".ifc",".pdf",".dwg"}
            .Contains(Path.GetExtension(f.name!),StringComparer.OrdinalIgnoreCase)).OrderBy(f=>f.name).ToArray();
        if(files==null || files.Length==0)throw new InvalidDataException("Chưa có tệp để cập nhật. Dùng Xuất mô hình hoặc Xuất bản vẽ trước.");
        using var form=new SyncDialog(s.Destination,files);
        form.Ask();
        var selected=(Item)form.Files.SelectedItem!;
        var ext=Path.GetExtension(selected.name!);
        var name=Plan.Name(Path.GetFileNameWithoutExtension(selected.name!),ext.TrimStart('.').ToLowerInvariant());
        if(name!=selected.name)throw new InvalidDataException("Tên tệp trên CDE không khớp mã hồ sơ.");
        using var picker=new F.OpenFileDialog{Title="NNI-CDE · Chọn tệp cùng tên để so sánh",AutoUpgradeEnabled=true,RestoreDirectory=true,Filter="Hồ sơ|*"+ext,FileName=name,CheckFileExists=true};
        if(picker.ShowDialog()!=F.DialogResult.OK)throw new OperationCanceledException();
        if(!string.Equals(Path.GetFileName(picker.FileName),name,StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Tệp trên máy phải có cùng tên với hồ sơ đã chọn.");
        var hash=Dialog.Wait("So sánh nội dung",ct=>Task.Run(()=>SavedFile.Digest(picker.FileName),ct));
        if(ext.Equals(".rvt",StringComparison.OrdinalIgnoreCase))Publish.RequireLocalRvt(picker.FileName);
        if(string.Equals(hash,selected.latest!.sha256,StringComparison.OrdinalIgnoreCase)) {
            Dialog.Tell($"Nội dung trùng V{selected.currentVersion}. Không tạo phiên bản mới.");
            return;
        }
        using var change=new RevisionDialog(selected.currentVersion,picker.FileName,
            selected.latest.suitabilityCode??s.Status,selected.latest.revisionCode??s.Revision);
        change.Ask();
        Publish.Run(s,null,[new Output(name,local:picker.FileName,comparedDigest:hash)],
            new Codes(change.Status.Text,change.Revision.Text),false,selected);
    }

    public static void Submit(Session s) =>
        Submit(s,(s.Listing().files??[]).Select(ReviewFile.Listed).ToArray(),false);

    public static void SubmitUploaded(Session s,ReviewFile[] batch) => Submit(s,batch,true);

    private static void Submit(Session s,ReviewFile[] files,bool fromUpload) {
        if(files.Length==0)throw new InvalidDataException("Không có tệp trong thư mục đang chọn.");
        var flows=s.Api<Item[]>("/workflow-templates?kind=review");
        if(flows.Length==0)throw new InvalidDataException("Dự án chưa có quy trình xét duyệt.");
        using var form=new ReviewDialog(s.Destination,flows,files,fromUpload);
        form.Ask();
        var chosen=form.Selection;
        if(chosen.Length is 0 or >500 || string.IsNullOrWhiteSpace(form.Subject.Text))
            throw new ArgumentException("Điền tên phiếu và chọn 1–500 tệp.");
        var body=new Review {name=form.Subject.Text.Trim(),templateId=((Item)form.Flow.SelectedItem!).Id,
            versionIds=ReviewFile.Ids(chosen)};
        if(form.Target.Checked) {
            body.targetFolderId=s.Browse(s.Project).item.Id;
            if(!string.IsNullOrWhiteSpace(form.Status.Text))body.targetSuitability=form.Status.Text.Trim().ToUpperInvariant();
        }
        var preview=s.Api<Item>("/reviews/preview",body);
        if(!preview.ok)throw new InvalidDataException("Không thể tạo phiếu.\n"+string.Join("\n",preview.problems??[]));
        if(!body.Matches(preview,preview:true))
            throw new InvalidDataException("Các phiên bản trong bản xem trước không khớp với lựa chọn. Chưa gửi phiếu.");
        using var confirm=new ReviewPreviewDialog(s.Destination,body.name,form.Flow.SelectedItem!.ToString()!,
            (preview.targetFolderPath??"Theo quy trình")+"  "+body.targetSuitability,chosen);
        confirm.Ask();
        try {
            var review=s.Api<Item>("/reviews",body);
            if(!body.Matches(review,preview:false))
                throw new InvalidDataException("Máy chủ đã phản hồi nhưng chưa đối chiếu được các phiên bản trong phiếu.");
            Dialog.Tell($"Đã tạo phiếu cho {chosen.Length} tệp · "+(review.name??review.Id));
        } catch(Exception ex) {
            var detail=ex is InvalidDataException ? ex.Message+" " : "";
            throw new InvalidDataException(detail+"Kiểm tra danh sách phiếu trước khi gửi lại.");
        }
    }

    public static void Track(Session s) {
        var project=s.Origin.Authority+"  /  "+s.Project.name;
        using var list=new TrackingDialog(project);
        list.UpdateRecords(s.Api<ReviewStatus[]>("/reviews"));
        while(true) {
            var action=list.ShowDialog();
            if(action==F.DialogResult.Retry) {
                list.UpdateRecords(s.Api<ReviewStatus[]>("/reviews"));
                continue;
            }
            if(action!=F.DialogResult.OK || list.Selected==null)return;
            var id=list.Selected.Id;
            var review=s.Api<ReviewStatus>("/reviews/"+id);
            if(review.Id!=id || review.files==null)
                throw new InvalidDataException("Máy chủ không trả đúng chi tiết phiếu đã chọn.");
            var link=review.WebLink(s.Origin,s.Project.Id);
            using var detail=new DecisionDialog(project,review);
            if(detail.ShowDialog()!=F.DialogResult.OK)continue;
            Process.Start(new ProcessStartInfo(link.AbsoluteUri){UseShellExecute=true});
            return;
        }
    }

    public static void Assistant(Session s) {
        using var form=new AssistantDialog(s.Project.name??"Dự án");
        form.Ask();
        var provider=new[]{"codex","claude","ollama","keyword"}[form.Provider.SelectedIndex];
        var url=new Uri(s.Origin,$"/projects/{s.Project.Id}/today?assistant={provider}#nni-question");
        Process.Start(new ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
    }
}
