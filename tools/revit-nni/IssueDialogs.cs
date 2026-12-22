using F=System.Windows.Forms;

namespace NniCde;

internal sealed class IssueListDialog : Dialog {
    public readonly F.ComboBox Filter;
    public readonly F.TextBox Query;
    private readonly F.ListBox rows;
    private readonly F.Label info;
    private readonly F.Button mine;
    private Issue[] issues=[];
    public Issue? Selected=>rows.SelectedItem as Issue;
    public IssueListDialog(string project):base("Vấn đề IFC / BCF",project,"Xem chi tiết") {
        ((F.Button)CancelButton!).Text="Đóng";
        Filter=Choice(new[]{"Tất cả trạng thái"}.Concat(Issue.Labels).ToArray(),"Trạng thái");
        Query=Field("Tìm theo số hoặc tiêu đề","");
        rows=ListArea(new F.ListBox(),"Danh sách vấn đề",7);
        info=Label("");
        var actions=Actions("Giao cho tôi","Làm mới");
        mine=actions[0];
        mine.DialogResult=F.DialogResult.Yes;
        actions[1].DialogResult=F.DialogResult.Retry;
        Filter.SelectedIndexChanged+=(_,_)=>Apply();
        Query.TextChanged+=(_,_)=>Apply();
        rows.SelectedIndexChanged+=(_,_)=>Describe();
        rows.DoubleClick+=(_,_)=>{if(Selected!=null)DialogResult=F.DialogResult.OK;};
        Describe();
    }

    public void LoadRows(Issue[] data,bool assigned) {
        issues=data;
        mine.Text=assigned?"Xem toàn dự án":"Chỉ xem việc của tôi";
        Apply();
    }
    private void Apply() {
        var keep=Selected?.id;
        var result=issues.Where(i=>i.Matches(Query.Text,Filter.SelectedIndex)).ToArray();
        rows.BeginUpdate();
        try {
            rows.Items.Clear();
            rows.Items.AddRange(result);
            if(result.Length>0)rows.SelectedIndex=Math.Max(0,Array.FindIndex(result,i=>i.id==keep));
        } finally { rows.EndUpdate(); }
        Describe();
    }
    private void Describe() {
        var issue=Selected;
        Next.Enabled=issue!=null;
        info.Text=issue==null?"Không có vấn đề phù hợp.":$"Ưu tiên   ·   {issue.Priority}       Hạn   ·   {issue.Due}\nNgười xử lý   ·   {issue.assigneeName??"—"}";
    }
}

internal sealed class IssueDetailDialog : Dialog {
    public IssueDetailDialog(string project,Issue issue,IssueComment[] comments,int count)
        :base("Chi tiết vấn đề",project+"\n"+issue.Title,"Định vị trong Revit") {
        ((F.Button)CancelButton!).Text="Quay lại";
        Label($"{issue.State}   ·   Ưu tiên {issue.Priority.ToLowerInvariant()}   ·   Hạn {issue.Due}\nNgười xử lý   ·   {issue.assigneeName??"—"}");
        if(!string.IsNullOrWhiteSpace(issue.description))TextArea("Mô tả",issue.description!,3,true);
        if(comments.Length>0)
            TextArea($"Trao đổi · {comments.Length} phản hồi, mới nhất ở trên",string.Join("\r\n\r\n",Enumerable.Reverse(comments).Select(c=>c.ToString())),5,true);
        else Label("Chưa có phản hồi.");
        ActiveControl=(F.Control)CancelButton!;
        var actions=Actions("Phản hồi","Đổi trạng thái","Mở trên web");
        actions[0].DialogResult=F.DialogResult.Yes;
        actions[1].DialogResult=F.DialogResult.No;
        actions[1].Enabled=issue.StateIndex>=0;
        actions[2].DialogResult=F.DialogResult.Ignore;
        Next.Enabled=count>0;
        Label(count==0?"Không có mã IFC hợp lệ để định vị. Xem góc nhìn trên web.":
            $"Có {count} mã IFC từ điểm ghim và các góc nhìn. Chỉ tìm trong mô hình đang mở.");
    }
}

internal sealed class ReplyDialog : Dialog {
    public readonly F.TextBox Body;
    public ReplyDialog(Issue issue):base("Phản hồi vấn đề",issue.Title,"Gửi phản hồi") {
        Body=TextArea("Nội dung phản hồi","",6,false);
        Body.MaxLength=10000;
        Next.Enabled=false;
        Body.TextChanged+=(_,_)=>Next.Enabled=!string.IsNullOrWhiteSpace(Body.Text);
        Label("Phản hồi được lưu trên CDE. Những người theo dõi có thể nhận thông báo.");
    }
}

internal sealed class ChangeDialog : Dialog {
    public readonly F.ComboBox State;
    public ChangeDialog(Issue issue):base("Đổi trạng thái",issue.Title,"Xác nhận thay đổi") {
        Label("Trạng thái hiện tại   ·   "+issue.State);
        State=Choice(Issue.Labels,"Trạng thái mới");
        State.SelectedIndex=issue.StateIndex;
        Next.Enabled=false;
        State.SelectedIndexChanged+=(_,_)=>Next.Enabled=State.SelectedIndex>=0 && State.SelectedIndex!=issue.StateIndex;
        Label("Thay đổi sẽ được ghi vào lịch sử vấn đề trên CDE.");
    }
}
