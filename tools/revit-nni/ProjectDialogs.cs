using F=System.Windows.Forms;

namespace NniCde;

internal sealed class ConnectionDialog : Dialog {
    public readonly F.TextBox Host, Token;
    public readonly F.Button Probe, Account;
    public readonly F.Button? Logout;
    public ConnectionDialog(string server,string? current)
        :base("Kết nối dự án","Tạo khóa API trong Tài khoản trên đúng máy chủ. Chọn quyền đọc và viết để gửi hồ sơ. Khóa chỉ dùng trong phiên Revit này.",
              current==null ? "Chọn dự án" : "Kết nối mới") {
        var presets=Actions("NNI trực tuyến","Máy cục bộ");
        Host=Field("Địa chỉ gốc · dùng HTTPS hoặc HTTP trên máy cục bộ",server);
        presets[0].Click+=(_,_)=>Host.Text=Transfer.OnlineServer;
        presets[1].Click+=(_,_)=>Host.Text=Transfer.LocalServer;
        var tools=Actions("Kiểm tra máy chủ","Mở tài khoản");
        Probe=tools[0];
        Account=tools[1];
        Token=Field("Khóa API cá nhân · đổi địa chỉ sẽ xóa khóa vừa nhập","");
        Token.UseSystemPasswordChar=true;
        F.Button? changeFolder=null;
        if(current!=null) {
            Label("Đang kết nối · "+current);
            var actions=Actions("Ngắt kết nối","Đổi thư mục");
            Logout=actions[0];
            changeFolder=actions[1];
            changeFolder.DialogResult=F.DialogResult.Retry;
        }
        var previous=Transfer.Server(server);
        void RefreshServer() {
            Uri? origin;
            try { origin=Transfer.Server(Host.Text); }
            catch(ArgumentException) { origin=null; }
            Probe.Enabled=Account.Enabled=origin!=null;
            if(changeFolder!=null) changeFolder.Enabled=origin==previous;
            Next.Enabled=origin!=null && !string.IsNullOrWhiteSpace(Token.Text);
        }
        Host.TextChanged+=(_,_)=>{
            Token.Clear();
            Token.ClearUndo();
            RefreshServer();
        };
        Token.TextChanged+=(_,_)=>Next.Enabled=Probe.Enabled && !string.IsNullOrWhiteSpace(Token.Text);
        RefreshServer();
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
