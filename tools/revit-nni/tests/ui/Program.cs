using NniCde;
using System.Drawing.Imaging;

// Render the actual Windows Forms controls without opening Revit or a network connection.
internal static class Program {
    const string Destination="127.0.0.1:18787  /  NNI • Thử Publisher  /  01-WIP (Đang thực hiện)  /  Đơn vị thiết kế / 03-Cơ điện";
    const string Code="DA01-TK-ZZ-01-M3-A-0001";

    [STAThread]
    static void Main(string[] args) {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        var workflows=new[]{new Item{name="[RFI] Yêu cầu thông tin"}};
        var files=Enumerable.Range(1,35).Select(n=>new Item{
            name=$"DA01-TK-ZZ-01-M3-A-{n:0000}.ifc",currentVersion=n,
            latest=new Item{id=Guid.NewGuid().ToString(),version=n,suitabilityCode="S0",revisionCode="P01.01",sha256=new string('a',64)}
        }).ToArray();
        var listed=files.Select(ReviewFile.Listed).ToArray();
        var codes=new Codes("S0","P01.01");
        var batch=new[]{"M3-A-0001.ifc","M3-A-0001.rvt","DR-A-0003.pdf","DR-S-0004.dwg"}
            .Select(ext=>ReviewFile.Uploaded(new Item{name="DA01-TK-ZZ-01-"+ext,version=1,versionId=Guid.NewGuid().ToString()},codes)).ToArray();
        var versions=files.Select(f=>f.name+" · V"+f.currentVersion).ToArray();
        var path=Destination+" / "+new string('M',130);
        var address="http://127.0.0.1:18787";
        using(var connection=new ConnectionDialog(address,Destination){Opacity=0}) {
            connection.Show();
            var shortcuts=connection.Host.Parent!.Controls.OfType<Button>().ToArray();
            var online=shortcuts.Single(b=>b.Text=="NNI trực tuyến");
            var local=shortcuts.Single(b=>b.Text=="Máy cục bộ");
            var change=shortcuts.Single(b=>b.Text=="Đổi thư mục");
            if(connection.Next.Enabled || !change.Enabled || !connection.Token.UseSystemPasswordChar)
                throw new Exception("Unexpected initial connection actions");
            connection.Token.Text="sample-key";
            if(!connection.Next.Enabled)throw new Exception("Missing connect action");
            online.PerformClick();
            if(connection.Host.Text!="https://cde.nnibim.com" || connection.Token.TextLength!=0 ||
                connection.Next.Enabled || connection.Token.CanUndo || change.Enabled)
                throw new Exception("Local credentials or destination carried to NNI");
            connection.Token.Text="sample-online-key";
            local.PerformClick();
            if(connection.Host.Text!="http://127.0.0.1:8787" || connection.Token.TextLength!=0 || change.Enabled)
                throw new Exception("Online credentials or destination carried to local");
            connection.Token.Text="sample-key";
            connection.Host.Text=address;
            if(!change.Enabled || connection.Token.TextLength!=0 || connection.Next.Enabled)
                throw new Exception("Manual server change must clear the key");
            connection.Host.Text="http://cde.nnibim.com";
            connection.Token.Text="sample-key";
            if(connection.Probe.Enabled || connection.Next.Enabled || change.Enabled)
                throw new Exception("Remote plain HTTP allowed");
            Console.WriteLine("Server presets, token clearing and active folder isolation passed.");
        }
        var pending=new ReviewStatus {id=Guid.NewGuid().ToString(),number=18,name="Kiểm tra hệ thống thông gió",code="DA01-RFI-018",
            status="running",stepName="Kiểm tra nhóm",stepIndex=0,stepCount=2,myTurn=true,overdue=true,
            fileCount=2,stepDueAt="2026-12-21T10:00:00Z"};
        var completed=new ReviewStatus {id=Guid.NewGuid().ToString(),number=17,name="Kiểm tra hồ sơ thiết kế",status="completed",
            templateName="Kiểm tra nhóm",targetFolderPath="02-SHARED / Thiết kế",startedByName="Nguyễn Văn An",fileCount=2,
            files=[new Decision{fileName=Code+".ifc",version=1,finalStatus="approved",copiedVersionId=Guid.NewGuid().ToString()},
                new Decision{fileName="DA01-TK-ZZ-01-DR-A-0003.pdf",version=1,finalStatus="revise_resubmit"}]};
        const string project="127.0.0.1:8787  /  DA01 · Trung tâm kỹ thuật NNI";
        var issue=new Issue{number=23,id=Guid.NewGuid().ToString(),title="Ống gió giao với dầm tại trục A",priority="high",
            status="open",dueDate="2026-12-25",assigneeName="Nguyễn Minh An",
            description="Kiểm tra cao độ tuyến ống trước khi phát hành bản vẽ phối hợp.",
            viewpoint=new IssueView{selection=["004I8pH5LcTuYPghlCtUx$"]}};
        var fileKey=Guid.NewGuid().ToString();
        var inputs=CompareSource.List(Enumerable.Range(1,3).Select(n=>new CompareRevision{
            id=Guid.NewGuid().ToString(),fileId=fileKey,fileName=Code+".ifc",folderPath="01-WIP / Đơn vị thiết kế",
            version=n,revisionCode="P01.0"+n,suitabilityCode="S0"}).ToArray());
        CompareChange[] changes=[
            new(){kind="changed",name="Tường ngoài",ifcClass="IfcWall",storey="Tầng 02",discipline="A",
                guid="3vB2YO$MX4xv5uCqZZG0A1",ambiguous=false,placement=true,geometry=true,properties=true},
            new(){kind="added",name="Cửa sổ",ifcClass="IfcWindow",storey="Tầng 01",guid="3vB2YO$MX4xv5uCqZZG0A2",ambiguous=false},
            new(){kind="removed",name="Cửa chính",ifcClass="IfcDoor",storey="Tầng 02",guid="3vB2YO$MX4xv5uCqZZG0A3",ambiguous=false},
            new(){kind="added",name="Cửa phụ",ifcClass="IfcDoor",storey="Tầng 02",guid="3vB2YO$MX4xv5uCqZZG0A4",ambiguous=true}
        ];
        var replies=new[]{new IssueComment{authorName="Phạm Hà",body="Đề nghị nhóm cơ điện kiểm tra khoảng hở.",createdAt="2026-12-21T02:00:00Z"}};
        var member=new IssueMember{name="Nguyễn Minh An",userId=Guid.NewGuid().ToString(),email="an@example.test"};
        var invited=new IssueMember{name="Chờ xác nhận",userId=Guid.NewGuid().ToString(),pending=true};
        using var picture=ExampleView();
        using(var back=new NewIssueDialog(project,"3D",[member],[files[0]]){Opacity=0}) {
            var due=new DateTime(2027,2,3);
            bool returned=false;
            back.VisibleChanged+=(_,_)=>{
                if(!back.Visible)return;
                back.BeginInvoke(new Action(()=>{
                    if(!returned) {
                        back.Subject.Text="Kiểm tra";
                        back.Assignee.SelectedIndex=1;
                        back.Models.SetItemChecked(0,true);
                        back.Due.Value=due;
                        back.Due.Checked=true;
                    } else {
                        Console.WriteLine($"Reopened assignment {back.Assignee.SelectedIndex}, model {back.Models.CheckedItems.Count}, deadline {back.Due.Checked} {back.Due.Value:d}");
                    }
                    back.Next.PerformClick();
                }));
            };
            if(back.ShowDialog()!=DialogResult.OK)throw new Exception("Draft cancelled");
            returned=true;
            if(back.ShowDialog()!=DialogResult.OK || back.Deadline!=due || back.Due.Value.Date!=due ||
               back.Assignee.SelectedIndex!=1 || back.Models.CheckedItems.Count!=1)throw new Exception("Issue draft lost when returning from preview");
        }
        var pages=Enumerable.Range(1,201).Select(n=>new CompareChange{
            kind="added",name=n==201 ? path : "Cửa số "+n,
            guid=IfcKeys.FromGuid(Guid.NewGuid()),ambiguous=false
        }).ToArray();
        using(var paged=new CompareChangesDialog(new ComparePair(inputs[0].Versions[1],inputs[0].Versions[0]),pages){Opacity=0}) {
            paged.Show();
            var buttons=paged.Entries.Parent!.Controls.OfType<Button>().ToArray();
            var forward=buttons.Single(b=>b.Text=="Trang sau");
            var back=buttons.Single(b=>b.Text=="Trang trước");
            if(back.Enabled || !forward.Enabled || paged.Entries.Items.Count!=200)throw new Exception("IFC first page");
            paged.Entries.ClearSelected();
            if(paged.Next.Enabled || !paged.Info.Text.Contains("Chọn"))throw new Exception("IFC no selection");
            forward.PerformClick();
            if(!back.Enabled || forward.Enabled || paged.Entries.Items.Count!=1 ||
                !paged.Targets.SetEquals([(pages[200].guid!,null)]))throw new Exception("IFC last page");
            paged.Query.Text="Cửa số 199";
            if(back.Enabled || forward.Enabled || !paged.Targets.SetEquals([(pages[198].guid!,null)]))
                throw new Exception("IFC target stale after filtering on last page");
            Console.WriteLine("IFC page navigation and selection reset passed.");
        }
        int scenarios=0;
        foreach(int dpi in new[]{96,120,144,168,192}) {
            foreach(var bounds in new[]{new Rectangle(0,0,2560,1440),new Rectangle(0,0,1280,720),new Rectangle(0,0,1024,768)}) {
                void Verify(string id,Dialog form) {
                    using(form) {
                        form.Opacity=0;
                        form.Show();
                        if(form is NewIssueDialog draft) {
                            if(draft.Due.Checked)throw new Exception("Unexpected initial deadline");
                            draft.Due.Value=new DateTime(2027,2,3);
                            draft.Due.Checked=true;
                        }
                        form.Fit(bounds,dpi);
                        if(args.Length==1 && dpi==144 && bounds.Width==2560) Render(form,args[0],id);
                        if(!bounds.Contains(form.Bounds)) throw new Exception(id+" outside "+bounds);
                        Inspect(form);
                        var viewport=form.Controls.OfType<Panel>().Single(panel=>panel.AutoScroll);
                        if(viewport.HorizontalScroll.Visible) throw new Exception(id+" unexpected horizontal scroll");
                        if(viewport.Controls[0].Height>viewport.Height && !viewport.VerticalScroll.Visible)
                            throw new Exception(id+" missing scroll");
                        if(!form.Next.Visible || form.Next.Bottom>form.Next.Parent!.Height)
                            throw new Exception(id+" hidden action");
                        if(form is ServerConfirmationDialog && (!((Control)form.CancelButton!).Focused || form.Next.Focused))
                            throw new Exception("Connection must require explicit confirmation");
                        if(form is FolderDialog folder) {
                            folder.SetFolder(path,false,true,Array.Empty<Item>());
                            folder.Fit(bounds,dpi);
                            Inspect(folder);
                            if(!folder.Next.Enabled || folder.CurrentPath!=path) throw new Exception("Wrong target");
                        }
                        if(form is SyncDialog sync) {
                            sync.Files.SelectedIndex=1;
                            sync.Fit(bounds,dpi);
                            Inspect(form);
                        }
                        if(form is ReceiptDialog receipt && (receipt.Next.Enabled!=(id=="receipt") ||
                            receipt.Next.Focused || ((Button)receipt.CancelButton!).DialogResult!=DialogResult.Cancel))
                            throw new Exception("Unsafe review action");
                        if(form is NewIssueDialog create) {
                            if(!create.Next.Enabled || create.Assignee.Items.Count!=2 || create.Models.CheckedItems.Count!=2 ||
                                create.Assignee.SelectedItem!=member || !create.Models.GetItemChecked(0) || !create.Due.Checked)
                                throw new Exception("Issue draft fields changed");
                            create.Subject.Text="  ";
                            if(create.Next.Enabled)throw new Exception("Blank issue title");
                        }
                        if(form is IssueListDialog board) {
                            board.Query.Text="zzz";
                            if(board.Next.Enabled || board.Selected!=null)throw new Exception("Stale issue");
                            board.Query.Text="#23";
                            if(board.Selected!=issue)throw new Exception("Lost issue");
                            board.Filter.SelectedIndex=4;
                            if(board.Next.Enabled)throw new Exception("Wrong status");
                        }
                        if(form is IssueDetailDialog issueView && issueView.Next.Enabled!=(id=="issue-detail" || id=="qa-detail" || id=="clash-detail"))
                            throw new Exception("Wrong IFC action");
                        if(form is ReplyDialog replyForm) {
                            replyForm.Body.Text="   ";
                            if(replyForm.Next.Enabled)throw new Exception("Empty comment");
                        }
                        if(form is ChangeDialog change) {
                            if(change.Next.Enabled)throw new Exception("No status change");
                            change.State.SelectedIndex=1;
                            if(!change.Next.Enabled)throw new Exception("Cannot change status");
                        }
                        if(form is CompareSourceDialog picker) {
                            if(picker.Pair.From.version!=2 || picker.Pair.To.version!=3)throw new Exception("Default IFC pair");
                            picker.To.SelectedIndex=1;
                            if(picker.From.Items.Count!=1 || picker.Pair.From.version!=1 || picker.Pair.To.version!=2)
                                throw new Exception("Stale IFC pair");
                        }
                        if(form is CompareChangesDialog comparison) {
                            if(id=="compare-empty") {
                                if(comparison.Next.Enabled || comparison.Targets.Count!=0)throw new Exception("Empty comparison");
                            } else {
                                if(!comparison.Next.Enabled || comparison.Targets.Count!=1)throw new Exception("Missing IFC target");
                                comparison.Entries.SetSelected(1,true);
                                if(comparison.Targets.Count!=2)throw new Exception("IFC multi-selection");
                                comparison.Entries.SetSelected(2,true);
                                if(comparison.Next.Enabled || comparison.Targets.Count!=0)throw new Exception("Mixed RVT versions");
                                comparison.Filter.SelectedIndex=3;
                                if(!comparison.Next.Enabled || !comparison.Info.Text.Contains("V2") || comparison.Targets.Count!=1)
                                    throw new Exception("Removed element needs previous RVT");
                                comparison.Query.Text="zzz";
                                if(comparison.Next.Enabled || comparison.Targets.Count!=0)throw new Exception("Stale IFC target");
                                comparison.Query.Clear();
                                comparison.Filter.SelectedIndex=7;
                                if(comparison.Next.Enabled || comparison.Entries.Items.Count!=1)throw new Exception("Ambiguous IFC target");
                            }
                        }
                        if(form is TrackingDialog tracker) {
                            if(id=="track-empty") {
                                if(tracker.Next.Enabled || tracker.Selected!=null)throw new Exception("Empty list enabled");
                            } else {
                                if(tracker.Selected!=pending)throw new Exception("Missing initial selection");
                                tracker.Filter.SelectedIndex=(int)ReviewFilter.MyTurn;
                                if(tracker.Records.Items.Count!=1)throw new Exception("Incorrect turn filter");
                                tracker.Query.Text="thiết kế";
                                if(tracker.Next.Enabled || tracker.Selected!=null)throw new Exception("Stale selection");
                                tracker.Filter.SelectedIndex=0;
                                if(tracker.Selected!=completed || !tracker.Next.Enabled)throw new Exception("Search failed");
                                tracker.Query.Clear();
                                tracker.UpdateRecords([pending,completed]);
                                if(tracker.Selected!=completed)throw new Exception("Lost selection on refresh");
                                tracker.UpdateRecords([]);
                                if(tracker.Next.Enabled)throw new Exception("Stale after refresh");
                            }
                        }
                        if(form is ReviewDialog review) {
                            if(id=="batch") {
                                if(!review.Selection.SequenceEqual(batch) || !review.Next.Enabled)throw new Exception("Lost batch");
                                review.Files.SetItemChecked(1,false);
                                if(!ReviewFile.Ids(review.Selection).SequenceEqual(ReviewFile.Ids([batch[0],batch[2],batch[3]])))
                                    throw new Exception("Incorrect subset");
                                review.Subject.Clear();
                                if(review.Next.Enabled)throw new Exception("Missing subject");
                            }
                            if(review.Status.Enabled) throw new Exception("Unexpected destination");
                            review.Target.Checked=true;
                            if(!review.Status.Enabled) throw new Exception("Missing destination");
                        }
                        scenarios++;
                    }
                }
                var model=new ModelDialog(Destination,Code,"S0","P01.01",false);
                var check=new ModelDialog(path,Code,"S0","P01.01",true);
                var drawing=new DrawingDialog(Destination,"S0","P01.01");
                drawing.Sheets.Rows.Add(false,"M000 · Trang bìa",Code);
                if(!model.Ifc.Checked || model.Rvt.Checked || model.Pdf!=null || check.Pdf==null || !drawing.Pdf.Checked)
                    throw new Exception("Unexpected format defaults.");
                Verify("model",model);
                Verify("check",check);
                Verify("drawing",drawing);
                Verify("initial",new ConnectionDialog(address,null));
                Verify("connect",new ConnectionDialog(address,Destination));
                Verify("confirm",new ServerConfirmationDialog(address));
                Verify("project",new ProjectDialog("127.0.0.1:18787",new[]{new Item{name=path}}));
                var folder=new FolderDialog("DA01 · Dự án mẫu");
                folder.SetFolder("/",true,false,new[]{new Item{name="01-WIP (Đang thực hiện)"},new Item{name="02-SHARED (Đã chia sẻ)"}});
                if(folder.Next.Enabled || folder.Next.BackColor.GetBrightness()<0.7f) throw new Exception("Root folder must not be selected");
                Verify("folder",folder);
                Verify("sync",new SyncDialog(Destination,files));
                Verify("revision",new RevisionDialog(2,"D:\\DA01\\"+Code+".ifc","S0","P01.02"));
                var review=new ReviewDialog(Destination,workflows,listed);
                if(review.Selection.Length!=0)throw new Exception("Manual review preselected");
                review.Subject.Text="Xác nhận cao độ ống gió";
                review.Files.SetItemChecked(0,true);
                Verify("review",review);
                var direct=new ReviewDialog(Destination,workflows,batch,true);
                direct.Subject.Text="Xác nhận cao độ ống gió";
                Verify("batch",direct);
                Verify("review-preview",new ReviewPreviewDialog(Destination,"Xác nhận cao độ ống gió","[RFI] Yêu cầu thông tin","Theo quy trình",batch));
                var tracker=new TrackingDialog(project);
                tracker.UpdateRecords([pending,completed]);
                Verify("track",tracker);
                Verify("track-empty",new TrackingDialog(project));
                Verify("track-detail",new DecisionDialog(project,completed));
                var pickLinks=new LinkSelectionDialog("DA01 · Phối hợp 3D",2,1,[
                    "Mô hình chính   ·   Dầm bê tông 300 × 500",
                    "DA01-MEP.rvt   ·   Vị trí 01   ·   Ống gió 600 × 300",
                    "DA01-ARC.rvt   ·   Vị trí 02   ·   Trần thạch cao"]);
                if(!pickLinks.Next.Enabled)throw new Exception("Lost link selection");
                Verify("link-selection",pickLinks);
                var noLinks=new LinkSelectionDialog("DA01",0,2,[]);
                if(noLinks.Next.Enabled || noLinks.AddLinked.Enabled)throw new Exception("Invalid link selection");
                Verify("link-empty",noLinks);
                var create=new NewIssueDialog(project,"Góc nhìn 3D · 2 cấu kiện",[member,invited],[files[0],files[1]]);
                if(create.Next.Enabled || create.Due.Checked || create.Assignee.SelectedIndex!=0 || create.Models.CheckedItems.Count!=0)
                    throw new Exception("Unexpected assignment or link");
                create.Subject.Text=issue.title;
                create.Details.Text=issue.description;
                create.Assignee.SelectedIndex=1;
                create.Models.SetItemChecked(0,true);
                create.Models.SetItemChecked(1,true);
                create.Priority.SelectedIndex=2;
                Verify("new-issue",create);
                Verify("new-issue-preview",new IssuePreviewDialog(project,issue.title!,"Ưu tiên cao   ·   Nguyễn Minh An   ·   03/02/2027\n2 cấu kiện   ·   "+Code+".ifc   ·   V1",issue.description!,picture));
                var issues=new IssueListDialog(project);
                issues.LoadRows([issue],false);
                issues.Quality.Checked=true;
                if(issues.Selected!=null)throw new Exception("Incorrect quality filter");
                issues.Quality.Checked=false;
                Verify("issues",issues);
                Verify("issue-detail",new IssueDetailDialog(project,issue,replies,1));
                var quality=new Issue{number=24,status="open",priority="high",labels=["NNI-QA"],title="[BIM QA] · Thuộc tính · FireRating",
                    description="DA01-TK-ZZ-01-M3-A-0002.ifc · V1\r\nIFCWALL · #117 · 3vB2YO$MX4xv5uCqZZG0A2\r\nPset_WallCommon.FireRating"};
                Verify("qa-detail",new IssueDetailDialog(project,quality,[],1));
                var clash=new Issue{number=25,status="open",priority="high",labels=["NNI-IFC","NNI-MEP"],
                    title="[IFC] A/MEP · Vách ngăn × Ống gió",description="Bộ môn xử lý · MEP",assigneeName="Nguyễn Minh An",dueDate="2027-02-09"};
                using(var board=new IssueListDialog(project)) {
                    board.LoadRows([quality,clash],false);
                    board.Quality.Checked=true;
                    board.Clashes.Checked=true;
                    if(board.Quality.Checked || board.Selected!=clash)throw new Exception("Incorrect clash filter");
                }
                Verify("clash-detail",new IssueDetailDialog(project,clash,[],2));
                var result=new ClashCheck{state="clear",type="clearance",toleranceMm=50,models=[
                    new CheckedModel{fileName="DA01-TK-ZZ-01-M3-A-0002.ifc",version=1,globalId="3vB2YO$MX4xv5uCqZZG0A1"},
                    new CheckedModel{fileName="DA01-TK-ZZ-01-M3-M-0002.ifc",version=3,globalId="2DuctAaaaaaaaaaaaaaaB1"}]};
                Verify("clash-check",new ClashCheckDialog(clash,ClashCheck.Intersection(0),result.Summary));
                Verify("issue-empty",new IssueDetailDialog(project,new Issue{title=path,status="closed"},[],0));
                var reply=new ReplyDialog(issue);
                reply.Body.Text="Đã điều chỉnh cao độ ống gió tại trục A. Vui lòng kiểm tra lại.";
                Verify("issue-reply",reply);
                Verify("issue-status",new ChangeDialog(issue));
                var pickVersions=new CompareSourceDialog(project,inputs);
                var versionsPair=pickVersions.Pair;
                Verify("compare-source",pickVersions);
                Verify("compare-changes",new CompareChangesDialog(versionsPair,changes));
                Verify("compare-empty",new CompareChangesDialog(versionsPair,[]));
                Verify("assistant",new AssistantDialog("DA01 · Dự án mẫu"));
                Verify("publish",new PublishPreviewDialog(Destination,versions,false));
                Verify("quality",new PublishPreviewDialog(Destination,versions,false,[
                    "Mô hình chính · 5 cao độ · 12 trục · 2 cảnh báo Revit",
                    "Cảnh báo cấu kiện trùng trong Revit · 1",
                    "Gốc nội bộ theo tọa độ chia sẻ (m) · X 0 · Y 0 · Z 0",
                    "Góc hướng Bắc · 0° · Kiểm tra lại hệ trục trong IFC sau khi xuất.",
                    "Kiểm tra trùng · ID 1202, 1340",
                    "Trình duyệt IFC cần đạt 95/100 trên CDE.",
                    "ID 1428 · Kiểm tra tham số FireRating",
                    "Thiếu trục theo BEP · B"
                ]));
                Verify("verified",new PublishPreviewDialog(path,versions,true));
                Verify("notice",new NoticeDialog("Đã tạo phiếu xét duyệt.",false));
                Verify("error",new NoticeDialog("Máy chủ từ chối kết nối tại http://127.0.0.1:8787. Kiểm tra cổng 8787 và dịch vụ NNI-CDE đã chạy chưa.",true));
                Verify("multiline",new NoticeDialog(string.Join("\n",versions),true));
                Verify("receipt",new ReceiptDialog(Destination,batch));
                Verify("legacy",new ReceiptDialog(Destination,[ReviewFile.Uploaded(new Item{name=Code+".ifc",version=1},codes)]));
                Verify("progress",new ProgressDialog("Đang gửi tệp",Code+".rvt"));
                Verify("waiting",new ProgressDialog("Nạp thư mục"));
                Console.WriteLine($"{dpi} DPI / {bounds.Size} · {scenarios} checks");
            }
        }
        var many=Enumerable.Range(1,501).Select(n=>ReviewFile.Uploaded(new Item{
            name=$"Sheet-{n}.pdf",version=1,versionId=Guid.NewGuid().ToString()},codes)).ToArray();
        using var large=new ReviewDialog(Destination,workflows,many,true);
        large.Subject.Text="Thử giới hạn";
        if(large.Selection.Length!=0 || large.Next.Enabled)throw new Exception("Large batch must require a selection");
        for(int i=0;i<500;i++)large.Files.SetItemChecked(i,true);
        if(!large.Next.Enabled || ReviewFile.Ids(large.Selection).Length!=500)throw new Exception("Rejected 500 files");
        large.Files.SetItemChecked(500,true);
        if(large.Next.Enabled)throw new Exception("Accepted 501 files");
        large.Files.SetItemChecked(0,false);
        if(!large.Next.Enabled)throw new Exception("Failed to update selection");
        Console.WriteLine("Review selection limit passed.");
        TestProgress();
    }

    // Synthetic view for sizing the preview without accessing a user's model.
    static Bitmap ExampleView() {
        var image=new Bitmap(840,360);
        using var g=Graphics.FromImage(image);
        g.Clear(Color.FromArgb(242,246,250));
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        using var grid=new Pen(Color.FromArgb(212,224,235),1);
        for(int x=-1000;x<2000;x+=90) {
            g.DrawLine(grid,x,0,x+860,360);
            g.DrawLine(grid,x,0,x-860,360);
        }
        void Beam(int x,int y,int dx,int dy,int depth,Brush top,Brush side) {
            g.FillPolygon(side,new Point[]{new(x,y),new(x+dx,y+dy),new(x+dx,y+dy+depth),new(x,y+depth)});
            g.FillPolygon(top,new Point[]{new(x,y),new(x+dx,y+dy),new(x+dx-65,y+dy-28),new(x-65,y-28)});
        }
        Beam(88,290,740,-310,62,Brushes.LightSteelBlue,Brushes.SlateGray);
        Beam(85,65,760,319,42,Brushes.DeepSkyBlue,Brushes.SteelBlue);
        using var highlight=new Pen(Color.DarkOrange,5);
        g.DrawEllipse(highlight,306,112,157,135);
        return image;
    }

    static void TestProgress() {
        using var completed=new ProgressDialog("Thử hoàn tất"){Opacity=0};
        if(completed.Run(_=>Task.FromResult(42))!=42) throw new Exception("Missing result");
        using var failed=new ProgressDialog("Thử báo lỗi"){Opacity=0};
        try { failed.Run(_=>Task.FromException<int>(new IOException("sample"))); throw new Exception("Missing error"); }
        catch(IOException e) when(e.Message=="sample") {}
        using var pending=new ProgressDialog("Thử hủy"){Opacity=0};
        try {
            pending.Run(async token=>{
                pending.BeginInvoke(new Action(()=>pending.Next.PerformClick()));
                await Task.Delay(3000,token);
                return false;
            });
            throw new Exception("Cancel did not stop the operation");
        } catch(OperationCanceledException) {}
        Console.WriteLine("Progress completion, error and cancellation passed.");
    }
    static void Inspect(Control parent) {
        var children=parent.Controls.Cast<Control>().Where(c=>c.Visible).ToList();
        for(int i=0;i<children.Count;i++) {
            var c=children[i];
            if(c is not Panel && !parent.ClientRectangle.Contains(c.Bounds))
                throw new Exception($"Outside parent {c.Text} {c.Bounds} / {parent.ClientRectangle}");
            if(c is ButtonBase && c.PreferredSize.Width>c.Width)
                throw new Exception($"Clipped button {c.Text} {c.Width} / {c.PreferredSize.Width}");
            if(c is Label l && l.GetPreferredSize(new Size(l.Width,0)).Height>l.Height)
                throw new Exception("Clipped label "+l.Text);
            if(children.Skip(i+1).Any(other=>other.Bounds.IntersectsWith(c.Bounds)))
                throw new Exception($"Overlap {c.Text} {c.Bounds}");
            if(c is Panel) Inspect(c);
        }
    }
    static void Render(Dialog form,string dir,string id) {
        using var bitmap=new Bitmap(form.ClientSize.Width,form.ClientSize.Height);
        foreach(Control c in form.Controls) c.DrawToBitmap(bitmap,c.Bounds);
        bitmap.Save(Path.Combine(dir,"nni-ui-"+id+".png"),ImageFormat.Png);
    }
}
