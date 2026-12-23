using System.IO;
using System.Net.Http;
using F = System.Windows.Forms;

namespace NniCde;

internal sealed class Session : IDisposable {
    private static Session? active;
    private static string server=Transfer.OnlineServer;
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
    public static Session Connect() => Connect(null);

    public static void TrackReviews() => InProject("Xem danh sách phiếu",Workflows.Track);

    public static void InProject(string action,Action<Session> run) {
        // Reviewers need no writable folder. A standalone read session lives only
        // until the dialog closes and cannot become the active upload destination.
        using var temporary=active==null ? Connect(action) : null;
        run(active??temporary!);
    }

    public void Compare(Action<HashSet<(string Key,string? Instance)>> locate) {
        while(true) {
            var sources=CompareSource.List(Api<CompareRevision[]>("/models?all=1"));
            if(sources.Length==0) {
                Dialog.Tell("Dự án chưa có tệp IFC nào có ít nhất hai phiên bản bạn được phép đọc.");
                return;
            }
            using var picker=new CompareSourceDialog(Origin.Authority+"  /  "+Project.name,sources);
            while(true) {
                var action=picker.ShowDialog();
                if(action==F.DialogResult.Retry)break;
                if(action!=F.DialogResult.OK)return;
                var pair=picker.Pair;
                CompareChange[] rows;
                try {
                    rows=Dialog.Wait("So sánh IFC",ct=>pair.Load(http,Origin,key,Prefix,ct),
                        "Đang chờ CDE lập chỉ mục và so sánh hai phiên bản.");
                } catch(InvalidDataException error) {
                    Dialog.Error(error.Message);
                    continue;
                }
                using var result=new CompareChangesDialog(pair,rows);
                var choice=result.ShowDialog();
                if(choice==F.DialogResult.Retry)continue;
                if(choice==F.DialogResult.OK)locate(result.Targets);
                return;
            }
        }
    }

    private static Session Connect(string? projectAction) {
        using var form=new ConnectionDialog(server,active?.Destination);
        var host=form.Host;
        var token=form.Token;
        form.Account.Click+=(_,_)=>{
            try {
                var url=Transfer.Account(host.Text);
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
            } catch(ArgumentException ex) { Dialog.Error(ex.Message); }
            catch(Exception ex) when(ex is System.ComponentModel.Win32Exception or InvalidOperationException) {
                Dialog.Error("Không mở được trình duyệt. Vào mục Tài khoản trên web NNI-CDE để tạo khóa API.");
            }
        };
        form.Probe.Click+=(_,_)=>{
            try {
                var address=Transfer.Server(host.Text);
                using var client=Transfer.Client();
                client.Timeout=TimeSpan.FromSeconds(10);
                Dialog.Wait("Kiểm tra máy chủ",ct=>Transfer.CheckServer(client,address,ct));
                Dialog.Tell("NNI-CDE đang hoạt động tại "+address.GetLeftPart(UriPartial.Authority)+". Chưa gửi khóa API.");
            } catch(OperationCanceledException) { }
            catch(Exception e) when(e is ArgumentException or InvalidDataException) { Dialog.Error(e.Message); }
        };
        if(form.Logout!=null) form.Logout.Click+=(_,_)=>{Disconnect();form.Close();};
        var result=form.ShowDialog();
        if(result==F.DialogResult.Retry && active!=null){active.SelectProject();return active;}
        if(result!=F.DialogResult.OK) throw new OperationCanceledException();
        var origin=Transfer.Server(host.Text);
        if(string.IsNullOrWhiteSpace(token.Text)) throw new ArgumentException("Chưa nhập khóa API.");
        if(!Dialog.Confirm(origin.GetLeftPart(UriPartial.Authority)))
            throw new OperationCanceledException();
        var next=new Session(origin,token.Text.Trim());
        token.Clear();
        try {next.SelectProject(projectAction);}
        catch {next.Dispose();throw;}
        if(projectAction!=null)return next;
        Disconnect();
        server=origin.GetLeftPart(UriPartial.Authority);
        return active=next;
    }
    public T Api<T>(string path,object? body=null,HttpMethod? method=null)=>Dialog.Wait("Trao đổi với CDE",ct=>
        Transfer.Api<T>(http,Origin,key,Prefix+path,ct,body,method));
    public Item Listing()=>Api<Item>("/folders/"+Folder.Id+"/contents");

    private void SelectProject(string? projectAction=null) {
        var projects=Dialog.Wait("Nạp dự án",async ct=>{
            using var client=Transfer.Client();
            client.Timeout=TimeSpan.FromSeconds(15);
            await Transfer.CheckServer(client,Origin,ct).ConfigureAwait(false);
            return await Transfer.Api<Item[]>(client,Origin,key,"",ct).ConfigureAwait(false);
        });
        if(projects.Length==0) throw new InvalidDataException("Không có dự án trong phạm vi khóa.");
        using var pick=new ProjectDialog(Origin.Authority,projects);
        if(projectAction!=null)pick.Next.Text=projectAction;
        pick.Ask();
        var project=(Item)pick.Projects.SelectedItem!;
        if(projectAction!=null) { Project=project; return; }
        var folder=Browse(project);
        Project=project;
        Folder=folder.item;
        PathLabel=folder.path;
        Status="S0";Revision="P01.01";
    }
    public (Item item,string path) Browse(Item project) {
        var trail=new List<Item>();
        var root=Guid.Parse(project.rootFolderId!).ToString("D");
        using var dialog=new FolderDialog(project.name??"Dự án");
        while(true) {
            var id=trail.Count==0 ? root : trail.Last().Id;
            var data=Dialog.Wait("Nạp thư mục",ct=>Transfer.Api<Item>(http,Origin,key,"/"+project.Id+"/folders/"+id+"/contents",ct));
            var current=data.folder??throw new InvalidDataException("Không đọc được thư mục.");
            dialog.SetFolder(trail.Count==0 ? "/" : string.Join(" / ",trail.Select(f=>f.name)),
                trail.Count==0,current.canUpload,data.folders??[]);
            var action=dialog.ShowDialog();
            if(action==F.DialogResult.OK)return(current,dialog.CurrentPath);
            if(action==F.DialogResult.Retry)trail.RemoveAt(trail.Count-1);
            else if(action==F.DialogResult.Yes)trail.Add((Item)dialog.ChildrenList.SelectedItem!);
            else throw new OperationCanceledException();
        }
    }

    public ReviewFile Upload(string file,string name,Codes codes,string expected) {
        var url=new Uri(Origin,"/api/v1/projects"+Prefix+"/folders/"+Folder.Id+"/files");
        return Dialog.Wait("Đang gửi tệp",async ct=>{
            using var stream=File.OpenRead(file);
            return await Transfer.Send(http,url,key,name,stream,ct,codes,expected).ConfigureAwait(false);
        },name);
    }
}
