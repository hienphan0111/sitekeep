using System.Diagnostics;
using System.IO;
using System.Net.Http;
using F=System.Windows.Forms;

namespace NniCde;

internal static class IssueWorkflow {
    public static void Run(Session s,Action<HashSet<(string Key,string? Instance)>> locate,
        Func<HashSet<(string Key,string? Instance)>,string> check) {
        var project=s.Origin.Authority+"  /  "+s.Project.name;
        using var board=new IssueListDialog(project);
        bool mine=false;
        while(true) {
            var rows=s.Api<Issue[]>(mine?"/issues?assignedToMe=1":"/issues");
            board.LoadRows(rows,mine);
            var action=board.ShowDialog();
            if(action==F.DialogResult.Yes) {mine=!mine;continue;}
            if(action==F.DialogResult.Retry)continue;
            if(action!=F.DialogResult.OK || board.Selected==null)return;
            if(Detail(s,project,board.Selected.Path(s.Project.Id),locate,check))return;
        }
    }

    private static bool Detail(Session s,string project,string path,Action<HashSet<(string Key,string? Instance)>> locate,
        Func<HashSet<(string Key,string? Instance)>,string> check) {
        while(true) {
            var issue=s.Api<Issue>(path);
            if(issue.Path(s.Project.Id)!=path)throw new InvalidDataException("Máy chủ trả về vấn đề khác.");
            var comments=s.Api<IssueComment[]>(path+"/comments");
            if(comments.Any(c=>c.issueId!=issue.id))throw new InvalidDataException("Phản hồi không khớp vấn đề.");
            var keys=issue.Targets(issue.extraViewpointCount>0?s.Api<IssueViewpoint[]>(path+"/viewpoints"):[]);
            using var detail=new IssueDetailDialog(project,issue,comments,keys.Count);
            var action=detail.ShowDialog();
            if(action==F.DialogResult.OK && keys.Count>0) {
                locate(keys);
                return true;
            }
            if(action==F.DialogResult.Retry && issue.IsClash) {
                var local=check(issue.ClashTargets());
                string latest;
                try {latest=s.Api<ClashCheck>(path+"/ifc-check").Summary;}
                catch(OperationCanceledException) {continue;}
                catch(Exception e) when(e is InvalidDataException or HttpRequestException) {
                    latest="Chưa đọc được kết quả từ CDE. Kiểm tra kết nối, quyền truy cập và phiên bản máy chủ.";
                }
                using var result=new ClashCheckDialog(issue,local,latest);
                result.ShowDialog();
                continue;
            }
            if(action==F.DialogResult.Ignore) {
                var url=new Uri(s.Origin,"/projects/"+s.Project.Id+path);
                Process.Start(new ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
                return true;
            }
            if(action!=F.DialogResult.Yes && action!=F.DialogResult.No)return false;
            try {
                if(action==F.DialogResult.Yes) {
                    using var reply=new ReplyDialog(issue);
                    if(reply.ShowDialog()!=F.DialogResult.OK)continue;
                    var payload=new IssueReply(reply.Body.Text);
                    var saved=s.Api<IssueComment>(path+"/comments",payload);
                    if(saved.issueId!=issue.id || saved.body!=payload.body)
                        throw new InvalidDataException("Chưa xác nhận được nội dung phản hồi.");
                } else {
                    using var change=new ChangeDialog(issue);
                    if(change.ShowDialog()!=F.DialogResult.OK)continue;
                    var payload=issue.Change(Issue.States[change.State.SelectedIndex]);
                    var saved=s.Api<Issue>(path,payload,new HttpMethod("PATCH"));
                    if(saved.Path(s.Project.Id)!=path || saved.status!=payload.status)
                        throw new InvalidDataException("Chưa xác nhận được trạng thái mới.");
                }
            } catch(Exception e) when(e is OperationCanceledException or InvalidDataException) {
                var reason=e is OperationCanceledException?"Đã dừng chờ phản hồi từ máy chủ.":e.Message;
                Dialog.Error(reason+"\nHãy kiểm tra lại dữ liệu trên CDE trước khi gửi lại.");
            }
        }
    }
}
