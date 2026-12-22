using System.IO;
using System.Net.Http;
using F = System.Windows.Forms;

namespace NniCde;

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
        var host=form.Field("Máy chủ NNI-CDE · nhập đúng giao thức và cổng",server);
        var probe=form.Actions("Kiểm tra máy chủ")[0];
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
        var token=form.Field("Khóa API cá nhân","");
        token.UseSystemPasswordChar=true;
        if(active!=null) {
            form.Label("Đang kết nối · "+active.Destination);
            var actions=form.Actions("Ngắt kết nối","Đổi thư mục");
            var logout=actions[0];
            logout.Click+=(_,_)=>{Disconnect();form.Close();};
            var change=actions[1];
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
        using var pick=new Dialog("Chọn dự án",Origin.Authority+" · Chỉ hiển thị dự án được cấp quyền.","Chọn thư mục");
        var list=pick.Choice(projects,"Dự án");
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
        using var dialog=new Dialog("Thư mục hồ sơ",project.name+" · Nhấp đúp để mở thư mục con. Chọn thư mục đang mở để tiếp tục.","Dùng thư mục này");
        var path=dialog.Label("");
        var box=dialog.ListArea(new F.ListBox(),"Thư mục con");
        var up=dialog.Actions("Lên một cấp")[0];
        var hint=dialog.Label("");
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
