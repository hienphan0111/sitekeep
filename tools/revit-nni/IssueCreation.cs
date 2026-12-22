using System.Diagnostics;
using System.IO;
using F=System.Windows.Forms;

namespace NniCde;

internal static class IssueCreation {
    public static void Run(Session s,string name,CapturedView capture,System.Drawing.Image picture) {
        var members=s.Api<IssueMember[]>("/members");
        var models=s.Folder==null ? Array.Empty<Item>() :
            (s.Listing().files??[]).Where(f=>f.name?.EndsWith(".ifc",StringComparison.OrdinalIgnoreCase)==true &&
                f.latest?.id!=null).OrderBy(f=>f.name).ToArray();
        var project=s.Origin.Authority+"  /  "+s.Project.name;
        var info=$"{name}   ·   {capture.Count} cấu kiện";
        if(capture.revitInstances!=null) {
            int links=capture.revitInstances.Select(p=>p.instanceId).Where(x=>x!="host").Distinct().Count();
            if(links>0)info+=$"   ·   {links} liên kết";
        }
        using var form=new NewIssueDialog(project,info,members,models);
        while(form.ShowDialog()==F.DialogResult.OK) {
            var draft=form.Draft(capture);
            var deadline=form.Deadline?.ToString("dd/MM/yyyy")??"Chưa đặt hạn";
            var summary=$"Ưu tiên {form.Priority.Text.ToLowerInvariant()}   ·   {form.Assignee.Text}   ·   {deadline}\n{info}\n{form.ModelSummary}";
            using var preview=new IssuePreviewDialog(project,draft.title,summary,draft.description,picture);
            if(preview.ShowDialog()!=F.DialogResult.OK)continue;
            Issue created;
            string path;
            try {
                created=s.Api<Issue>("/issues",draft);
                path=created.Path(s.Project.Id);
                if(!draft.Matches(created))
                    throw new InvalidDataException("Phản hồi của CDE chưa khớp với thông tin đã gửi.");
            } catch(Exception ex) {
                var reason=ex is InvalidDataException ? ex.Message : "Chưa xác nhận được kết quả tạo vấn đề.";
                throw new InvalidDataException(reason+"\nKiểm tra danh sách Vấn đề BCF trước khi gửi lại.");
            }
            using var done=new Dialog("Đã tạo vấn đề",created.Title,"Mở trên web");
            ((F.Button)done.CancelButton!).Text="Đóng";
            done.ActiveControl=(F.Control)done.CancelButton;
            if(done.ShowDialog()==F.DialogResult.OK) {
                var link=new Uri(s.Origin,"/projects/"+s.Project.Id+path);
                Process.Start(new ProcessStartInfo(link.AbsoluteUri){UseShellExecute=true});
            }
            return;
        }
    }
}
