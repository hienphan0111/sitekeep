using System.Drawing;
using System.IO;
using System.Net.Http;
using F = System.Windows.Forms;

namespace NniCde;

internal sealed class Dialog : F.Form {
    private static readonly Color Blue = Color.FromArgb(0,84,155);
    public readonly F.Button Next;
    public Dialog(string title, string note, string action, int height=365) {
        Text = "NNI-CDE   /   " + title;
        Font = new Font("Segoe UI", 10);
        ClientSize = new Size(690,height);
        StartPosition = F.FormStartPosition.CenterScreen;
        FormBorderStyle = F.FormBorderStyle.FixedDialog;
        ShowInTaskbar = MaximizeBox = MinimizeBox = false;
        BackColor = Color.White;
        AutoScaleDimensions = new SizeF(96,96);
        AutoScaleMode = F.AutoScaleMode.Dpi;
        var head = Add(new F.Label {Text=title,Font=new Font(Font.FontFamily,14,FontStyle.Bold),ForeColor=Blue},20,12,650,32);
        Label(note,20,48,650,46);
        Next = Button(action,466,height-55,204);
        Next.BackColor=Blue;
        Next.ForeColor=Color.White;
        Next.FlatStyle=F.FlatStyle.Flat;
        Next.DialogResult=F.DialogResult.OK;
        var cancel=Button("Hủy",346,height-55,110);
        cancel.DialogResult=F.DialogResult.Cancel;
        CancelButton=cancel;
    }
    public T Add<T>(T control,int x,int y,int w,int h) where T:F.Control {
        control.SetBounds(x,y,w,h);
        Controls.Add(control);
        return control;
    }
    public F.Label Label(string text,int x,int y,int w,int h=25) =>
        Add(new F.Label{Text=text,UseMnemonic=false},x,y,w,h);
    public F.TextBox Field(string label,string value,int x,int y,int w) {
        Label(label,x,y,w);
        return Add(new F.TextBox{Text=value},x,y+25,w,30);
    }
    public F.Button Button(string text,int x,int y,int w) =>
        Add(new F.Button{Text=text,UseVisualStyleBackColor=true},x,y,w,36);
    public F.ComboBox Choice(object[] options,int x,int y,int w) {
        var box=Add(new F.ComboBox{DropDownStyle=F.ComboBoxStyle.DropDownList},x,y,w,32);
        box.Items.AddRange(options);
        if (options.Length>0) box.SelectedIndex=0;
        return box;
    }
    public void Ask() {
        if (ShowDialog()!=F.DialogResult.OK) throw new OperationCanceledException();
    }
    public static bool Confirm(string text) => F.MessageBox.Show(text,"NNI-CDE",F.MessageBoxButtons.YesNo,
        F.MessageBoxIcon.Question,F.MessageBoxDefaultButton.Button2)==F.DialogResult.Yes;
    public static void Tell(string text) => F.MessageBox.Show(text,"NNI-CDE",F.MessageBoxButtons.OK,F.MessageBoxIcon.Information);

    // Only network and file I/O run asynchronously. All Revit API work stays in Execute.
    public static T Wait<T>(string title,Func<CancellationToken,Task<T>> fn) {
        using var progress=new F.Form {Text="NNI-CDE · "+title,ClientSize=new Size(440,62),
            StartPosition=F.FormStartPosition.CenterScreen, FormBorderStyle=F.FormBorderStyle.FixedDialog,
            MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false};
        progress.Controls.Add(new F.ProgressBar {Dock=F.DockStyle.Fill,Style=F.ProgressBarStyle.Marquee});
        using var cancel=new CancellationTokenSource();
        Exception? error=null;
        T value=default!;
        bool done=false;
        progress.FormClosing+=(_,e)=>{if(!done){e.Cancel=true;cancel.Cancel();}};
        progress.Shown+=async (_,_)=>{
            try { value=await fn(cancel.Token); }
            catch(Exception ex) { error=ex; }
            finally {done=true;progress.Close();}
        };
        progress.ShowDialog();
        if(error!=null) throw error;
        if(!done) throw new OperationCanceledException();
        return value;
    }
}

internal sealed class Session : IDisposable {
    private static Session? active;
    private static string server="http://127.0.0.1:8787";
    private readonly HttpClient http=Transfer.Client();
    private readonly string key;
    public readonly Uri Origin;
    public Item Project {get; private set;}=null!;
    public Item Folder {get; private set;}=null!;
    public string PathLabel {get; private set;}="";
    public string Prefix=>"/"+Project.Id;
    public string Destination=>Origin.Authority+"  /  "+Project.name+"  /  "+PathLabel;
    public string Status="S0", Revision="P01.01";

    private Session(Uri origin,string apiKey) { Origin=origin; key=apiKey; }
    public static void Disconnect(){active?.Dispose();active=null;}
    public void Dispose()=>http.Dispose();
    public static Session Current()=>active??Connect();
    public static Session Connect() {
        using var form=new Dialog("Kết nối dự án","Dùng khóa API cá nhân của NNI-CDE. Khóa chỉ dùng trong phiên Revit này. Cần quyền ghi để tải lên hoặc tạo phiếu.","Chọn dự án");
        var host=form.Field("Máy chủ NNI-CDE · nhập đúng giao thức và cổng",server,20,98,440);
        var probe=form.Button("Kiểm tra máy chủ",470,118,200);
        probe.Click+=(_,_)=>{
            try {
                var address=Transfer.Server(host.Text);
                using var client=Transfer.Client();
                client.Timeout=TimeSpan.FromSeconds(10);
                Dialog.Wait("Kiểm tra máy chủ",ct=>Transfer.CheckServer(client,address,ct));
                Dialog.Tell("NNI-CDE đang hoạt động tại "+address.GetLeftPart(UriPartial.Authority)+". Chưa gửi khóa API.");
            } catch(OperationCanceledException) { }
            catch(Exception e) when(e is ArgumentException or InvalidDataException) { Dialog.Tell(e.Message); }
        };
        var token=form.Field("Khóa API cá nhân","",20,164,650);
        token.UseSystemPasswordChar=true;
        if(active!=null) {
            var logout=form.Button("Ngắt kết nối",20,310,154);
            logout.Click+=(_,_)=>{Disconnect();form.Close();};
            form.Label("Đang kết nối · "+active.Destination,20,226,650,76);
            var change=form.Button("Đổi thư mục",180,310,154);
            change.Click+=(_,_)=>{form.DialogResult=F.DialogResult.Retry;};
        }
        if(active!=null) form.Next.Text="Kết nối mới";
        var result=form.ShowDialog();
        if(result==F.DialogResult.Retry && active!=null){active.SelectProject();return active;}
        if(result!=F.DialogResult.OK) throw new OperationCanceledException();
        var origin=Transfer.Server(host.Text);
        if(string.IsNullOrWhiteSpace(token.Text)) throw new ArgumentException("Chưa nhập khóa API.");
        if(!Dialog.Confirm("Dùng khóa cá nhân để kết nối tới "+origin.GetLeftPart(UriPartial.Authority)+"?"))
            throw new OperationCanceledException();
        var next=new Session(origin,token.Text.Trim());
        token.Clear();
        try {next.SelectProject();}
        catch {next.Dispose();throw;}
        Disconnect();
        server=origin.GetLeftPart(UriPartial.Authority);
        return active=next;
    }
    public T Api<T>(string path,object? body=null)=>Dialog.Wait("Trao đổi với CDE",ct=>
        Transfer.Api<T>(http,Origin,key,Prefix+path,ct,body));
    public Item Listing()=>Api<Item>("/folders/"+Folder.Id+"/contents");

    private void SelectProject() {
        var projects=Dialog.Wait("Nạp dự án",async ct=>{
            using var client=Transfer.Client();
            client.Timeout=TimeSpan.FromSeconds(15);
            await Transfer.CheckServer(client,Origin,ct).ConfigureAwait(false);
            return await Transfer.Api<Item[]>(client,Origin,key,"",ct).ConfigureAwait(false);
        });
        if(projects.Length==0) throw new InvalidDataException("Không có dự án trong phạm vi khóa.");
        using var pick=new Dialog("Chọn dự án",Origin.Authority+" · Chỉ hiển thị dự án được cấp quyền.","Chọn thư mục",230);
        var list=pick.Choice(projects,20,95,650);
        pick.Ask();
        var project=(Item)list.SelectedItem!;
        var folder=Browse(project);
        Project=project;
        Folder=folder.item;
        PathLabel=folder.path;
        Status="S0";Revision="P01.01";
    }
    public (Item item,string path) Browse(Item project) {
        var trail=new List<Item>();
        var root=Guid.Parse(project.rootFolderId!).ToString("D");
        using var dialog=new Dialog("Thư mục hồ sơ",project.name+" · Nhấp đúp để mở thư mục con. Chọn thư mục đang mở để tiếp tục.","Dùng thư mục này",520);
        var path=dialog.Label("",20,96,650,55);
        var box=dialog.Add(new F.ListBox{HorizontalScrollbar=true,IntegralHeight=false},20,154,650,250);
        var up=dialog.Button("Lên một cấp",20,465,150);
        var hint=dialog.Label("",20,415,650);
        while(true) {
            var id=trail.Count==0 ? root : trail.Last().Id;
            var data=Dialog.Wait("Nạp thư mục",ct=>Transfer.Api<Item>(http,Origin,key,"/"+project.Id+"/folders/"+id+"/contents",ct));
            var current=data.folder??throw new InvalidDataException("Không đọc được thư mục.");
            path.Text=trail.Count==0 ? "/" : string.Join(" / ",trail.Select(f=>f.name));
            hint.Text=current.canUpload ? "Có quyền tải lên · Quy tắc CDE sẽ được kiểm tra trước khi gửi." : "Chỉ xem · Chọn thư mục con nếu cần tải lên.";
            box.Items.Clear(); box.Items.AddRange(data.folders??[]);
            up.Enabled=trail.Count>0;
            up.DialogResult=F.DialogResult.Retry;
            dialog.Next.Enabled=trail.Count>0;
            void Open(object? sender,EventArgs args){if(box.SelectedItem!=null)dialog.DialogResult=F.DialogResult.Yes;}
            box.DoubleClick+=Open;
            var action=dialog.ShowDialog();
            box.DoubleClick-=Open;
            if(action==F.DialogResult.OK)return(current,path.Text);
            if(action==F.DialogResult.Retry)trail.RemoveAt(trail.Count-1);
            else if(action==F.DialogResult.Yes)trail.Add((Item)box.SelectedItem!);
            else throw new OperationCanceledException();
        }
    }

    public int Upload(string file,string name,Codes codes,string expected) {
        var url=new Uri(Origin,"/api/v1/projects"+Prefix+"/folders/"+Folder.Id+"/files");
        return Dialog.Wait("Đang gửi "+name,async ct=>{
            using var stream=File.OpenRead(file);
            return await Transfer.Send(http,url,key,name,stream,ct,codes,expected).ConfigureAwait(false);
        });
    }
}
