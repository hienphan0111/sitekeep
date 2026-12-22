using F=System.Windows.Forms;

namespace NniCde;

internal sealed class ConnectionDialog : Dialog {
    public readonly F.TextBox Host, Token;
    public readonly F.Button Probe;
    public readonly F.Button? Logout;
    public ConnectionDialog(string server,string? current)
        :base("Kết nối dự án","Dùng khóa API cá nhân của NNI-CDE. Khóa chỉ dùng trong phiên Revit này. Cần quyền ghi để tải lên hoặc tạo phiếu.",
              current==null ? "Chọn dự án" : "Kết nối mới") {
        Host=Field("Máy chủ NNI-CDE · nhập đúng giao thức và cổng",server);
        Probe=Actions("Kiểm tra máy chủ")[0];
        Token=Field("Khóa API cá nhân","");
        Token.UseSystemPasswordChar=true;
        if(current==null) return;
        Label("Đang kết nối · "+current);
        var actions=Actions("Ngắt kết nối","Đổi thư mục");
        Logout=actions[0];
        actions[1].DialogResult=F.DialogResult.Retry;
    }
}

internal sealed class ProjectDialog : Dialog {
    public readonly F.ComboBox Projects;
    public ProjectDialog(string address,Item[] projects)
        :base("Chọn dự án",address+" · Chỉ hiển thị dự án được cấp quyền.","Chọn thư mục") {
        Projects=Choice(projects,"Dự án");
    }
}

internal sealed class FolderDialog : Dialog {
    private readonly F.Label location, hint;
    private readonly F.Button up, open;
    public readonly F.ListBox ChildrenList;
    public string CurrentPath=>location.Text;

    public FolderDialog(string project)
        :base("Thư mục hồ sơ",project+" · Mở thư mục con, sau đó xác nhận thư mục hiện tại.","Dùng thư mục này") {
        location=Label("");
        ChildrenList=ListArea(new F.ListBox(),"Thư mục con");
        var actions=Actions("Lên một cấp","Mở thư mục con");
        up=actions[0];
        up.DialogResult=F.DialogResult.Retry;
        open=actions[1];
        open.Enabled=false;
        open.DialogResult=F.DialogResult.Yes;
        ChildrenList.SelectedIndexChanged+=(_,_)=>open.Enabled=ChildrenList.SelectedIndex>=0;
        ChildrenList.DoubleClick+=(_,_)=>OpenSelected();
        ChildrenList.KeyDown+=(_,e)=>{
            if(e.KeyCode!=F.Keys.Enter) return;
            e.SuppressKeyPress=true;
            OpenSelected();
        };
        hint=Label("");
    }

    private void OpenSelected() {
        if(ChildrenList.SelectedItem!=null) DialogResult=F.DialogResult.Yes;
    }

    public void SetFolder(string path,bool root,bool writable,Item[] children) {
        location.Text=root ? "Thư mục gốc" : path;
        up.Enabled=Next.Enabled=!root;
        open.Enabled=false;
        ChildrenList.Items.Clear();
        ChildrenList.Items.AddRange(children);
        hint.Text=(children.Length==0 ? "Không có thư mục con. " : "")+
            (writable ? "Có quyền tải lên. Hệ thống sẽ kiểm tra quy tắc CDE trước khi gửi."
                      : "Chỉ xem. Chọn thư mục có quyền ghi nếu cần tải lên.");
    }
}
