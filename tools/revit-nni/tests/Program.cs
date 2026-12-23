using NniCde;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Net;
using System.Text;

// Explicit opt-in only. Use the same anonymous server probe as Publisher.
if(args.Length==1 && args[0]=="--probe-nni") {
    var origin=Transfer.Server(Transfer.OnlineServer);
    Check(origin.AbsoluteUri=="https://cde.nnibim.com/");
    using var http=Transfer.Client();
    using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(12));
    Check(await Transfer.CheckServer(http,origin,timeout.Token));
    Console.WriteLine($"Publisher recognized NNI-CDE at {origin.Authority} via HTTPS without credentials.");
    return;
}

// Read-only test for a disposable project. The token is never logged or passed on the command line.
if (args.Length==5 && args[0]=="--compare-check") {
    var origin=Transfer.Server(args[1]);
    Check(origin.IsLoopback);
    var root="/"+Guid.Parse(args[2]);
    using var http=Transfer.Client();
    using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(60));
    var key=Console.ReadLine()!;
    var models=CompareSource.List(await Transfer.Api<CompareRevision[]>(http,origin,key,root+"/models?all=1",timeout.Token));
    var versions=models.Single(f=>f.Versions.Any(m=>m.id==args[3])).Versions;
    var pair=new ComparePair(versions.Single(m=>m.id==args[3]),versions.Single(m=>m.id==args[4]));
    var rows=await pair.Load(http,origin,key,root,timeout.Token);
    foreach(var kind in new[]{"added","changed","removed"}) {
        var selected=rows.Where(r=>r.kind==kind).ToArray();
        Check(selected.Length>0 && CompareChange.Targets(selected).Count==selected.Length);
        Console.WriteLine($"Publisher IFC {kind} · {selected.Length} unique targets");
    }
    return;
}
var qa=Json.Read<Item>("""{"preflight":{"quality":{"minimum":85,"grids":["A","B"],"elevations":[0,3.6],"toleranceMm":5,"requirements":["IFCWALL:Pset_WallCommon.FireRating","*:BEP.Code"]}}}""").preflight!.quality!;
Check(qa.minimum==85);
var native=qa.CheckReferences(["A","1"],[0.004,3.65]).ToArray();
Check(native.Length==2 && native[0].Contains("B") && native[1].Contains("3"));
Check(!qa.CheckReferences(["A","B"],[0,3.6]).Any());
Check(qa.Fields("IfcWall").SequenceEqual(new[]{"FireRating","Code"}));
Check(qa.Fields("IfcDoor").SequenceEqual(new[]{"Code"}));
Check(!new NativeRules().CheckReferences([],[]).Any());
// Read both the initial assignment and the automatic one from a disposable two-version project.
if(args.Length==5 && args[0]=="--quality-issues") {
    var origin=Transfer.Server(args[1]);
    Check(origin.IsLoopback);
    var project=Guid.Parse(args[2]).ToString();
    var root="/"+project;
    var key=Console.ReadLine()!;
    using var http=Transfer.Client();
    using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(20));
    var rows=await Transfer.Api<Issue[]>(http,origin,key,root+"/issues?assignedToMe=1",timeout.Token);
    Check(rows.Length==8 && rows.All(row=>row.IsQuality && row.priority=="high" && row.dueDate!=null));
    foreach(var (field,version,guid) in new[]{
        ("FireRating",args[3],"3vB2YO$MX4xv5uCqZZG0A2"),
        ("Name",args[4],"3vB2YO$MX4xv5uCqZZG0A1")
    }) {
        var item=rows.Single(row=>row.Matches(field,1));
        var detail=await Transfer.Api<Issue>(http,origin,key,root+item.Path(project),timeout.Token);
        Check(detail.IsQuality && detail.id==item.id && detail.Matches(guid,1));
        Check(detail.viewpoint?.fileVersionIds?.Single()==version && detail.Targets([]).SetEquals([(guid,null)]));
    }
    Check(rows.Where(row=>row.viewpoint==null).Count(row=>row.Targets([]).Count==0)==3);
    Console.WriteLine("Publisher read 8 assigned QA issues, original V1 and automatic V2 targets and 3 unlocated issues.");
    return;
}

// Disposable loopback project only. V1 lacks a BEP property and V2 corrects it.
if(args.Length==6 && args[0]=="--quality-fixture") {
    var origin=Transfer.Server(args[1]);
    Check(origin.IsLoopback);
    var root="/"+Guid.Parse(args[2]);
    var key=Console.ReadLine()!;
    using var fixtureClient=Transfer.Client();
    var codes=new Validation {folderId=Guid.Parse(args[3]).ToString(),names=["DA01-TK-ZZ-01-M3-A-0002.ifc"],codes=new Codes("S0","P01.02")};
    var validation=await Transfer.Api<Item>(fixtureClient,origin,key,root+"/naming/validate",default,codes);
    Plan.Check(validation,codes.names);
    Check(validation.preflight!.quality!.Fields("IFCWALL").Contains("FireRating"));
    var flow=(await Transfer.Api<Item[]>(fixtureClient,origin,key,root+"/workflow-templates?kind=review",default)).First(t=>t.name!.StartsWith("[RFI]"));
    var request=new Review {name="Kiểm tra mô hình",templateId=flow.Id,versionIds=[Guid.Parse(args[4]).ToString()]};
    var old=await Transfer.Api<Item>(fixtureClient,origin,key,root+"/reviews/preview",default,request);
    Check(!old.ok && old.problems!.Any(line=>line.Contains("V1") && line.Contains("/100")));
    var corrected=new Review {name=request.name,templateId=flow.Id,versionIds=[Guid.Parse(args[5]).ToString()]};
    var next=await Transfer.Api<Item>(fixtureClient,origin,key,root+"/reviews/preview",default,corrected);
    Check(next.ok && corrected.Matches(next,preview:true));
    var saved=await Transfer.Api<Item>(fixtureClient,origin,key,root+"/reviews",default,corrected);
    Check(corrected.Matches(saved,preview:false));
    Console.WriteLine("Publisher BEP preflight, V1 refusal and V2 review verified.");
    return;
}

var path = $"/projects/{Guid.NewGuid()}/files/{Guid.NewGuid()}";
static void Check(bool ok) { if (!ok) throw new InvalidOperationException("Contract failed"); }
foreach (var invalid in new[] { "http://cde.example" + path, "file:///C:/project", "https://me@cde.example"+path, "https://cde.example/projects/x/files/x" })
{
    try { Transfer.Endpoint(invalid); throw new Exception("Invalid URL accepted"); }
    catch (ArgumentException) {}
}
// Read-only diagnostic for a local fixture. Never print the token or project details.
if (args.Length == 2 && args[0]=="--check-local") {
    var origin = Transfer.Server(args[1]);
    Check(origin.IsLoopback);
    using var http = Transfer.Client();
    try {
        var key = Console.ReadLine() ?? "";
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        Check(await Transfer.CheckServer(http, origin, timeout.Token));
        var projects = await Transfer.Api<Item[]>(http, origin, key, "", timeout.Token);
        Check(projects.Length > 0);
        var p = projects.First();
        var root = await Transfer.Api<Item>(http, origin, key,
            "/"+p.Id+"/folders/"+Guid.Parse(p.rootFolderId!)+"/contents", timeout.Token);
        Check(root.folder != null);
        Console.WriteLine($"Connected to {origin.Authority}. Project and root folder read.");
    } catch (InvalidDataException e) {
        Console.WriteLine(e.Message);
        Environment.ExitCode = 1;
    } catch (Exception e) {
        Console.WriteLine(e.GetType().Name+" / "+e.GetBaseException().GetType().Name);
        Environment.ExitCode = 1;
    }
    return;
}

var exportGuid=Guid.Parse("00112233-4455-6677-8899-aabbccddeeff");
const string ifc="004I8pH5LcTuYPghlCtUx$";
// Local integration fixture only. Keep the read token on stdin.
if (args.Length==5 && args[0]=="--clash-check") {
    var origin=Transfer.Server(args[1]);
    Check(origin.IsLoopback);
    using var http=Transfer.Client();
    using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(20));
    var root="/"+Guid.Parse(args[2])+"/issues/"+Guid.Parse(args[3]);
    var key=Console.ReadLine()!;
    var topic=await Transfer.Api<Issue>(http,origin,key,root,timeout.Token);
    Check(topic.IsClash && topic.ClashTargets().Count==2);
    var result=await Transfer.Api<ClashCheck>(http,origin,key,root+"/ifc-check",timeout.Token);
    Check(result.state==args[4] && result.type=="clearance" && result.toleranceMm==50);
    Check(result.models?.Length==2 && result.models.All(m=>m.version>=1));
    Check(result.models!.Select(m=>m.globalId).All(id=>topic.ClashTargets().Contains((id!,null))));
    Console.WriteLine("Publisher IFC check "+result.state+" · two pinned elements · "+result.toleranceMm+" mm.");
    return;
}
var clashTopic=Json.Read<Issue>("""{"labels":["NNI-IFC","NNI-MEP"],"viewpoint":{"selection":["004I8pH5LcTuYPghlCtUx$","3vB2YO$MX4xv5uCqZZG0A1"]}}""");
Check(clashTopic.IsClash && !clashTopic.IsQuality && clashTopic.ClashTargets().Count==2);
Check(clashTopic.Matches("3vB2YO$MX4xv5uCqZZG0A1",0));
clashTopic.viewpoint!.selection=[ifc,ifc];
Check(clashTopic.ClashTargets().Count==0);
Check(new ClashCheck{state="pending"}.Verdict.Contains("Chưa"));
Check(new ClashCheck{state="unknown"}.Verdict.Contains("xác minh"));
Check(new ClashCheck{state="clear"}.Verdict.Contains("Không còn"));
Check(new ClashCheck{state="unexpected"}.Verdict.Contains("xác minh"));
Check(ClashCheck.Intersection(0).Contains("Không phát hiện"));
Check(ClashCheck.Intersection(0.2).Contains("Có giao"));
Check(ClashCheck.Intersection(null).Contains("xác minh"));
Console.WriteLine("Clash identity, inconclusive data and separate native/IFC results passed.");

Check(IfcKeys.FromGuid(exportGuid)==ifc);
Check(IfcKeys.FromGuid(Guid.Parse("ffffffff-ffff-ffff-ffff-ffffffffffff"))=="3"+new string('$',21));
var keys=IfcKeys.Collect([ifc,ifc.ToLowerInvariant(),"bad","9"+new string('A',21),exportGuid.ToString(),ifc]);
Check(keys.Count==2 && keys.Contains(ifc) && keys.Contains(ifc.ToLowerInvariant()));
var unique=new ComponentMatches<int>(keys.Select(k=>(k,(string?)null)));
unique.Add(2,ifc);
unique.Add(2,ifc);
unique.Add(7,ifc.ToLowerInvariant());
Check(unique.Found.Count==2);
unique.Add(3,ifc);
Check(unique.Found.Single()==7 && unique.Ambiguous==1);
Check(IfcKeys.Collect(["123","",Guid.Empty.ToString(),new string('0',22)]).Count==0);
var issue=Json.Read<Issue>("""{"number":7,"title":"Giao cắt ống gió","status":"open","updatedAt":"2026-12-21T10:10:10.000Z","pin":{"globalId":"004I8pH5LcTuYPghlCtUx$"},"viewpoint":{"selection":["004I8pH5LcTuYPghlCtUx$"]}}""");
var qualityIssue=Json.Read<Issue>("""{"labels":["NNI-QA","property"],"number":8,"title":"BIM QA","description":"V2 · FireRating","viewpoint":{"selection":["004I8pH5LcTuYPghlCtUx$"]}}""");
Check(qualityIssue.IsQuality && !issue.IsQuality);
Check(qualityIssue.Matches("FireRating",0) && qualityIssue.Matches(ifc,0));
Check(qualityIssue.Targets([]).SetEquals([(ifc,null)]));
Check(issue.Matches("ỐNG",0) && issue.Matches("#7",1) && !issue.Matches("",2));
Check(issue.Components([]).Count==1);
var isolated=Json.Read<Issue>("""{"dueDate":"2026-12-25","viewpoint":{"visibility":{"defaultVisible":false,"exceptions":["32HeOfyn55zOiSkf6rlfHs"]}}}""");
Check(isolated.Components([]).Single()=="32HeOfyn55zOiSkf6rlfHs");
Check(isolated.Due=="25/12/2026");
isolated.viewpoint!.visibility!.defaultVisible=true;
Check(isolated.Components([]).Count==0);
isolated.viewpoint.visibility.defaultVisible=false;
isolated.pin=new IssueView{globalId=ifc};
Check(isolated.Components([]).Single()==ifc);
Check(issue.Components([new IssueViewpoint{viewpoint=new IssueView{selection=[ifc.ToLowerInvariant()]}}]).Count==2);
try {issue.Path(Guid.NewGuid().ToString());throw new Exception("Cross project");}catch(InvalidDataException){}

Check(Json.Write(issue.Change("in_review")).Contains("expectedUpdatedAt"));
foreach(var invalid in new[]{"open","approved",""}) {
    try { issue.Change(invalid);throw new Exception("Invalid status accepted"); } catch(ArgumentException){}
}
try { new IssueReply("   ");throw new Exception("Empty reply accepted"); } catch(ArgumentException){}
Check(Json.Write(new IssueReply("  Hoàn tất  "))=="""{"body":"Hoàn tất"}""");
Console.WriteLine("IFC identifier, issue search, status and reply checks passed.");

var eye=IssueCamera.Point(10,20,30);
Check(Math.Abs(eye[0]-3.048)<1e-8 && Math.Abs(eye[1]-9.144)<1e-8 && Math.Abs(eye[2]+6.096)<1e-8);
var camera=IssueCamera.Create(eye,[0,0,0],[0,1,0],1.6,false,10,0);
Check(camera.projection=="orthographic" && camera.viewToWorldScale==3.048 && camera.fov==null);
var perspective=IssueCamera.Create(eye,[0,0,0],[0,1,0],1.6,true,10,5);
Check(perspective.projection=="perspective" && Math.Abs(perspective.fov!.Value-90)<1e-8);
var owner=new IssueMember{userId=Guid.NewGuid().ToString(),name="Kỹ sư"};
var samplePng=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
var view=new CapturedView(camera,[ifc],samplePng);
const string linkA="11950e75-ae88-4939-a8ca-3a3342374e50-00090001";
const string linkB="11950e75-ae88-4939-a8ca-3a3342374e50-00090002";
var placements=new[]{new Placement(ifc,linkA),new Placement(ifc,linkB),new Placement(ifc,"host")};
var primary=CapturedView.FromInstances(camera,[new Placement(ifc,"host")],samplePng);
var onlyHost=new ComponentMatches<int>(new Issue{viewpoint=Json.Read<IssueView>(Json.Write(primary))}.Targets([]));
onlyHost.Add(1,ifc,"host");
onlyHost.Add(2,ifc,linkA);
Check(onlyHost.Found.Count==1 && onlyHost.Found.Single()==1);
var linked=CapturedView.FromInstances(camera,placements,samplePng);
Check(linked.selection.Length==1 && linked.revitInstances!.Length==3);
var modelsForLink=new[]{"A.ifc","S.ifc"}.Select(n=>new Item{name=n,latest=new Item{id=Guid.NewGuid().ToString()}}).ToArray();
var attached=linked.WithModels(modelsForLink);
Check(attached.fileVersionIds.SequenceEqual(modelsForLink.Select(m=>m.latest!.Id)) && linked.fileVersionIds.Length==0);
try {linked.WithModels([modelsForLink[0],modelsForLink[0]]);throw new Exception("Duplicate model");}catch(ArgumentException){}
var imported=Json.Read<IssueView>(Json.Write(linked));
var federated=new Issue{viewpoint=imported};
var scoped=new ComponentMatches<int>(federated.Targets([]));
scoped.Add(1,ifc,"host");
scoped.Add(2,ifc,linkA);
scoped.Add(3,ifc,linkB);
Check(scoped.Found.ToHashSet().SetEquals([1,2,3]) && scoped.Ambiguous==0);
imported.revitInstances=[placements[1]];
var absent=new ComponentMatches<int>(federated.Targets([]));
absent.Add(1,ifc,"host");
absent.Add(2,ifc,linkA);
Check(absent.Found.Count==0 && absent.Unmatched==1);
absent.Add(3,ifc,linkB);
Check(absent.Found.Single()==3);
var generic=new ComponentMatches<int>(issue.Targets([]));
generic.Add(2,ifc,linkA);
generic.Add(3,ifc,linkB);
Check(generic.Ambiguous==1 && generic.Found.Count==0);
var bounds=new ViewBounds();
bounds.Include(0,0,0,2,4,6,(x,y,z)=>(12-y,7-x+z));
Check(bounds.MinX==8 && bounds.MaxX==12 && bounds.MinY==5 && bounds.MaxY==13);
Console.WriteLine("Mixed host, repeated link, missing placement, ambiguous IFC and transformed extents passed.");
var create=IssueDraft.Make("  Kiểm tra  ","Mô tả","high",owner,new DateTime(2027,2,3),view,null);
Check(create.assigneeUserId==owner.userId && create.title=="Kiểm tra" && create.dueDate=="2027-02-03");
Check(create.viewpoint.selection.Single()==ifc && !create.viewpoint.fileVersionIds.Any());
Check(!Json.Write(IssueDraft.Make("Test","","normal",null,null,view,null)).Contains("assigneeUserId"));
foreach(var invalid in new string[][]{[],["bad"],[ifc,ifc]}) {
    try {new CapturedView(camera,invalid,samplePng); throw new Exception("Invalid selection");}catch(ArgumentException){}
}
try {new CapturedView(camera,[ifc],new byte[3000000]);throw new Exception("Oversized image");}catch(ArgumentException){}
owner.pending=true;
try {IssueDraft.Make("Test","","normal",owner,null,view,null);throw new Exception("Pending member");}catch(ArgumentException){}
Console.WriteLine("Issue selection, camera, snapshot, assignee and date passed.");

var projectId=Guid.NewGuid().ToString();
var ticketId=Guid.NewGuid().ToString();
var ticket=Json.Read<ReviewStatus>(System.Text.Json.JsonSerializer.Serialize(new {
    id=ticketId, projectId, number=17, name="Kiểm tra bản vẽ", code="NNI-017", status="running",
    myTurn=true, overdue=true, stepName="Kiểm tra nhóm", stepIndex=0, stepCount=2, stepDueAt="2026-12-01T10:00:00Z",
    files=new[]{new {fileName="DA01.pdf",version=2,finalStatus="revise_resubmit"}}
}));
Check(ticket.Matches(" nni-017 ",ReviewFilter.MyTurn) && ticket.Matches("bản vẽ",ReviewFilter.Overdue));
Check(ticket.Matches("#17",ReviewFilter.Running) && !ticket.Matches("DA02",ReviewFilter.All));
Check(ticket.Summary.Contains("1/2") && ticket.Summary.Contains("Quá hạn"));
Check(ticket.files!.Single().ToString().Contains("V2") && ticket.files!.Single().ToString().Contains("trình lại"));
Check(ticket.WebLink(new Uri("https://cde.example"),projectId).AbsoluteUri==$"https://cde.example/projects/{projectId}/reviews/{ticketId}");
foreach(var wrong in new[]{Guid.NewGuid().ToString(),"../bad"}) {
    try { ticket.WebLink(new Uri("https://cde.example"),wrong); throw new Exception("Cross project link"); }
    catch (InvalidDataException) {}
}
ticket.status="completed";
Check(!ticket.Matches("",ReviewFilter.MyTurn) && !ticket.Matches("",ReviewFilter.Overdue));
Check(ticket.Matches("",ReviewFilter.Completed) && !ticket.Summary.Contains("Quá hạn"));
ticket.status="cancelled";
Check(ticket.Matches("",ReviewFilter.Cancelled) && !ticket.Matches("",ReviewFilter.Completed));
Check(new Decision{version=1,finalStatus="approved",copyError="error"}.ToString().Contains("Lỗi sao chép"));
Console.WriteLine("Review filters, deadlines, outcomes and project links passed.");

var target = Transfer.Endpoint("https://cde.example" + path);
Check(target.AbsolutePath.StartsWith("/api/v1/projects/") && target.AbsolutePath.EndsWith("/files"));
Check(Transfer.Server("http://127.0.0.1:8787").Port == 8787);
Check(Transfer.Account(Transfer.OnlineServer).AbsoluteUri=="https://cde.nnibim.com/account");
Check(Transfer.Account(Transfer.LocalServer).AbsoluteUri=="http://127.0.0.1:8787/account");
Check(Transfer.Account("https://cde.example:9443/").AbsoluteUri=="https://cde.example:9443/account");
foreach (var bad in new[] { "https://me:pw@host", "http://example.com", "https://host/api?key=x", "https://host/path", "file:///x" }) {
    try { Transfer.Server(bad); throw new Exception("Unsafe origin accepted"); } catch (ArgumentException) {}
    try { Transfer.Account(bad); throw new Exception("Unsafe account link"); } catch (ArgumentException) {}
}
Check(Plan.Name("DA01-TK-ZZ-01-M3-A-0002","ifc") == "DA01-TK-ZZ-01-M3-A-0002.ifc");
foreach (var bad in new[] { "../model", "CON", "a\\b", "nul", "", "a.pdf" }) {
    try { Plan.Name(bad, "pdf"); throw new Exception("Unsafe name accepted"); } catch (ArgumentException) {}
}
var current = new Item {name="A.ifc", latest=new Item {id=Guid.NewGuid().ToString()}};
Check(Plan.Expected(new[]{current},"A.ifc") == current.latest.id);
Check(Plan.Expected(new[]{current},"B.ifc") == "new");
try { Plan.Expected(new[]{current},"a.ifc"); throw new Exception("Case collision"); } catch (InvalidDataException) {}
if(args.Length==1 && args[0]=="--artifacts") {
    var root=Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,"../../../../bin/Release"));
    foreach(var year in new[]{2022,2024,2025,2026,2027}) {
        var dir=Path.Combine(root,year.ToString());
        var dll=Directory.GetFiles(dir,"NniCde.dll",SearchOption.AllDirectories).Single();
        using var pe=new PEReader(File.OpenRead(dll));
        var md=pe.GetMetadataReader();
        var refs=md.AssemblyReferences.Select(md.GetAssemblyReference)
            .Where(a=>md.GetString(a.Name) is "RevitAPI" or "RevitAPIUI").ToArray();
        Check(refs.Length==2 && refs.All(a=>a.Version.Major==year-2000));
        var types=md.TypeDefinitions.Select(md.GetTypeDefinition)
            .Where(t=>md.GetString(t.Namespace)=="NniCde").ToDictionary(t=>md.GetString(t.Name));
        foreach(var name in new[]{"Publisher","Connect","Model","Drawing","Check","Sync","CompareIfc","Submit","Track","Issues","CreateIssue","Assistant"}) {
            var t=types[name];
            Check(t.Attributes.HasFlag(System.Reflection.TypeAttributes.Public));
            if(name!="Publisher") Check(md.GetString(md.GetTypeDefinition((TypeDefinitionHandle)t.BaseType).Name)=="Command");
        }
        Console.WriteLine($"Revit {year} · API {refs[0].Version} · application + eleven commands");
    }
}
await CompareTests.Run();
// Revit keeps an open write handle even when the project was saved.
var tempDir = Directory.CreateTempSubdirectory("nni-open-model-");
try {
    var modelPath = Path.Combine(tempDir.FullName, "model.rvt");
    var savedCopy = Path.Combine(tempDir.FullName, "saved.rvt");
    using var writer = new FileStream(modelPath, FileMode.CreateNew, FileAccess.Write, FileShare.ReadWrite);
    writer.Write(Encoding.UTF8.GetBytes("saved model"));
    writer.Flush();
    var compared = SavedFile.Digest(modelPath);
    SavedFile.CopyVerified(modelPath, savedCopy, compared);
    Check(File.ReadAllText(savedCopy) == "saved model");
    Check(SavedFile.Digest(modelPath) == SavedFile.Digest(savedCopy));
    // A second writer can replace bytes while the user confirms a Sync operation.
    writer.Position = 0;
    writer.WriteByte(42);
    writer.Flush();
    Check(SavedFile.Digest(modelPath) != SavedFile.Digest(savedCopy));
    var changed = Path.Combine(tempDir.FullName, "changed.rvt");
    try {
        SavedFile.CopyVerified(modelPath, changed, compared);
        throw new Exception("Sent content changed since the local comparison.");
    } catch (InvalidDataException) {}
    SavedFile.CopyVerified(modelPath, Path.Combine(tempDir.FullName, "current.rvt"));
    Console.WriteLine("Open model snapshot and same-length changes after Sync comparison passed.");
} finally { tempDir.Delete(true); }

foreach (var product in new[]{"NNI-CDE","unknown"}) {
    using var probe = new HttpClient(new ServerProbe(product));
    try {
        Check(await Transfer.CheckServer(probe, new Uri("http://127.0.0.1:18787"), default));
        Check(product=="NNI-CDE");
    } catch (InvalidDataException) when (product=="unknown") {}
}
foreach (var scenario in new[]{"refused","tls","timeout","unauthorized","forbidden","cancel"}) {
    using var probe = new HttpClient(new Unavailable(scenario));
    try {
        await Transfer.Api<Item[]>(probe,new Uri("http://127.0.0.1:8787"),"sample-key","",
            scenario=="cancel" ? new CancellationToken(true) : default);
        throw new Exception("Expected a connection error");
    } catch (OperationCanceledException) when (scenario=="cancel") {
    } catch (InvalidDataException e) {
        var expected = scenario switch {
            "refused"=>"8787", "tls"=>"HTTPS", "timeout"=>"hết thời gian",
            "unauthorized"=>"401", "forbidden"=>"403", _=>throw new Exception("Incorrect error")
        };
        Check(e.Message.Contains(expected,StringComparison.OrdinalIgnoreCase));
        Check(!e.Message.Contains("sample-key"));
    }
}
Console.WriteLine("Network and access errors distinguished.");
var handler = new Capture();
using var client = new HttpClient(handler);
using var file = new MemoryStream(Encoding.UTF8.GetBytes("ISO-10303-21;"));
var legacy = await Transfer.Send(client, target, "test-key", "A.ifc", file);
Check(legacy.Version == 3 && !ReviewFile.Confirmed([legacy]));
var pin = Guid.NewGuid().ToString();
handler.VersionId = pin;
handler.Codes = true;
var uploaded = await Transfer.Send(client,target,"test-key","A.ifc",new MemoryStream([1]),default,new Codes("S0","P01.01"),"new");
Check(uploaded.Version==3 && ReviewFile.Ids([uploaded]).Single()==pin);
Check(!ReviewFile.Confirmed([uploaded,legacy]) && !ReviewFile.Confirmed([uploaded,uploaded]));
foreach(var bad in new[]{"bad",Guid.Empty.ToString()}) {
    handler.VersionId=bad;
    var invalid=await Transfer.Send(client,target,"test-key","A.ifc",new MemoryStream([1]),default,new Codes("S0","P01.01"),"new");
    try { ReviewFile.Ids([uploaded,invalid]); throw new Exception("Invalid version accepted"); }
    catch (InvalidDataException) {}
}
var checkReview = new Review {versionIds=[pin]};
Check(checkReview.Matches(new Item{files=[new Item{versionId=pin}]},preview:true));
Check(!checkReview.Matches(new Item{files=[new Item{versionId=Guid.NewGuid().ToString()}]},preview:true));
Check(!checkReview.Matches(new Item{files=[]},preview:false));
Check(!checkReview.Matches(new Item{files=[new Item{fileVersionId=pin},new Item{fileVersionId=pin}]},preview:false));
handler.Codes = false;
handler.Ok = false;
try {
    await Transfer.Send(client,target,"test-key","A.ifc",new MemoryStream([1]));
    throw new Exception("Accepted rejected file");
} catch (InvalidDataException) {}
Console.WriteLine("URL, authorization, multipart, version and rejection checks passed.");
if (args.Length == 2) {
    var key = Console.ReadLine() ?? throw new Exception();
    using var http = Transfer.Client();
    using var model = File.OpenRead(args[1]);
    Console.WriteLine("Uploaded " + await Transfer.Send(http, Transfer.Endpoint(args[0]), key, Path.GetFileName(args[1]), model));
}

// Run only against a disposable fixture project. The token is supplied on stdin.
if (args.Length >= 3 && args[0]=="--fixture") {
    var uri = new Uri(args[1]);
    Check(uri.IsLoopback);
    var origin = Transfer.Server(uri.GetLeftPart(UriPartial.Authority));
    var endpoint = Transfer.Endpoint(args[1]);
    var key = Console.ReadLine()!;
    using var http = Transfer.Client();
    var project = (await Transfer.Api<Item[]>(http,origin,key,"",default)).Single();
    var root = "/" + project.Id;
    var folder = uri.Segments.Last();
    var listing = root + "/folders/" + folder + "/contents";
    var before = await Transfer.Api<Item>(http,origin,key,listing,default);
    Check(before.folder!.canUpload && Guid.TryParse(project.rootFolderId,out _));
    var batch = new List<ReviewFile>();
    foreach (var sample in args.Skip(2)) {
        var name = Path.GetFileName(sample);
        var input = new Validation { folderId=folder, names=[name], codes=new Codes("S0","P01.01") };
        var valid = await Transfer.Api<Item>(http,origin,key,root+"/naming/validate",default,input);
        Plan.Check(valid,input.names);
        Check(valid.preflight!.state=="wip");
        async Task<ReviewFile> Push(string expected) {
            var staging = Directory.CreateTempSubdirectory("nni-test-upload-");
            try {
                var copy = Path.Combine(staging.FullName, name);
                SavedFile.CopyVerified(sample, copy);
                using var bytes = File.OpenRead(copy);
                return await Transfer.Send(http,endpoint,key,name,bytes,default,input.codes,expected);
            } finally { staging.Delete(true); }
        }
        var receipt = await Push("new");
        batch.Add(receipt);
        var first = (await Transfer.Api<Item>(http,origin,key,listing,default)).files!;
        var id = Plan.Expected(first,name);
        Check(receipt.Version==1 && ReviewFile.Ids([receipt]).Single()==id);
        var second = await Push(id);
        Check(second.Version==2 && ReviewFile.Ids([second]).Single()!=id);
        try { await Push(id); throw new Exception("Stale upload accepted"); } catch (InvalidDataException) {}
        var last = (await Transfer.Api<Item>(http,origin,key,listing,default)).files!.Single(f=>f.name==name);
        Check(last.currentVersion==2 && last.latest!.revisionCode=="P01.01");
    }
    var flow = (await Transfer.Api<Item[]>(http,origin,key,root+"/workflow-templates?kind=review",default)).First(x=>x.name!.StartsWith("[RFI]"));
    var review = new Review {name="Xác nhận cao độ ống gió tại trục A",templateId=flow.Id,versionIds=ReviewFile.Ids(batch.ToArray())};
    var preview = await Transfer.Api<Item>(http,origin,key,root+"/reviews/preview",default,review);
    Check(preview.ok && review.Matches(preview,preview:true));
    var created = await Transfer.Api<Item>(http,origin,key,root+"/reviews",default,review);
    Check(review.Matches(created,preview:false));
    var detail = await Transfer.Api<Item>(http,origin,key,root+"/reviews/"+created.Id,default);
    Check(detail.files!.Length==batch.Count && detail.files.All(f=>f.version==1));
    Check(review.versionIds.ToHashSet().SetEquals(detail.files!.Select(f=>f.fileVersionId!)));
    var tracking=await Transfer.Api<ReviewStatus[]>(http,origin,key,root+"/reviews",default);
    var found=tracking.Single(x=>x.id==created.Id);
    Check(found.Matches("cao độ",ReviewFilter.Running) && found.fileCount==batch.Count);
    var tracked=await Transfer.Api<ReviewStatus>(http,origin,key,root+"/reviews/"+found.Id,default);
    Check(tracked.WebLink(origin,project.Id).AbsolutePath=="/projects"+root+"/reviews/"+created.Id);
    Check(tracked.files!.Length==batch.Count && tracked.files.All(file=>file.version==1 && file.fileName!=null));
    Console.WriteLine("Review list, exact detail and project link passed.");

    var members=await Transfer.Api<IssueMember[]>(http,origin,key,root+"/members",default);
    var member=members.First(m=>!m.pending);
    var modelFile=(await Transfer.Api<Item>(http,origin,key,listing,default)).files!.FirstOrDefault(f=>f.name!.EndsWith(".ifc"));
    var request=IssueDraft.Make("Kiểm tra từ Revit","Thử ảnh và cấu kiện","high",member,DateTime.Today.AddDays(3),linked,modelFile==null?[]:[modelFile]);
    var receiptIssue=await Transfer.Api<Issue>(http,origin,key,root+"/issues",default,request);
    var persisted=await Transfer.Api<Issue>(http,origin,key,root+receiptIssue.Path(project.Id),default);
    Check(persisted.Targets([]).Count==3);
    Check(request.Matches(persisted) && persisted.viewpoint!.snapshot==view.snapshot && persisted.assigneeUserId==member.userId);
    Console.WriteLine("Assigned issue, date, camera, model version and snapshot persisted.");

    // Exercise the same endpoints as imported BCF topics on the disposable project.
    var sampleIssue=await Transfer.Api<Issue>(http,origin,key,root+"/issues",default,new IssueSample {
        title="Kiểm tra trục A",pin=new TestPin{globalId=ifc}
    });
    var issueRoute=root+sampleIssue.Path(project.Id);
    Check(sampleIssue.Components([]).SetEquals([ifc]));
    var posted=await Transfer.Api<IssueComment>(http,origin,key,issueRoute+"/comments",default,new IssueReply("Đã kiểm tra"));
    Check(posted.issueId==sampleIssue.id && posted.body=="Đã kiểm tra");
    var refreshed=await Transfer.Api<Issue>(http,origin,key,issueRoute,default);
    var patch=new HttpMethod("PATCH");
    var changed=await Transfer.Api<Issue>(http,origin,key,issueRoute,default,refreshed.Change("in_progress"),patch);
    Check(changed.status=="in_progress" && changed.id==sampleIssue.id);
    try {
        await Transfer.Api<Issue>(http,origin,key,issueRoute,default,refreshed.Change("closed"),patch);
        throw new Exception("Stale status accepted");
    } catch(InvalidDataException ex) when(ex.Message.Contains("409")) {}
    Check((await Transfer.Api<Issue>(http,origin,key,issueRoute,default)).status=="in_progress");
    Console.WriteLine("Issue pin, comment, status and stale refusal passed.");
    Console.WriteLine($"Verified {batch.Count} V1 pins on the saved RFI after V2 uploads and stale refusal.");
}

[System.Runtime.Serialization.DataContract]
sealed class IssueSample {
    [System.Runtime.Serialization.DataMember] public string title="";
    [System.Runtime.Serialization.DataMember] public TestPin pin=null!;
}

[System.Runtime.Serialization.DataContract]
sealed class TestPin {
    [System.Runtime.Serialization.DataMember] public string globalId="";
    [System.Runtime.Serialization.DataMember] public double[] position=[0,0,0];
}

sealed class ServerProbe(string product) : HttpMessageHandler {
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) {
        if (r.Headers.Authorization!=null || r.Method!=HttpMethod.Get || r.RequestUri?.AbsolutePath!="/api/v1/app-info")
            throw new Exception("Server check must be anonymous");
        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new StringContent(System.Text.Json.JsonSerializer.Serialize(new { product, version=(string?)null }))
        });
    }
}

sealed class Unavailable(string scenario) : HttpMessageHandler {
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) {
        ct.ThrowIfCancellationRequested();
        if (scenario=="timeout") throw new TaskCanceledException("sample-key");
        if (scenario=="tls") throw new HttpRequestException("sample-key",new System.Security.Authentication.AuthenticationException());
        if (scenario=="refused") throw new HttpRequestException("sample-key",
            new System.Net.Sockets.SocketException((int)System.Net.Sockets.SocketError.ConnectionRefused));
        return Task.FromResult(new HttpResponseMessage(scenario=="unauthorized"?HttpStatusCode.Unauthorized:HttpStatusCode.Forbidden) {
            Content = new StringContent("""{"message":"sample-key"}""")
        });
    }
}

sealed class Capture : HttpMessageHandler {
    public bool Ok = true, Codes;
    public string? VersionId;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) {
        if (r.Method != HttpMethod.Post || r.Headers.Authorization?.ToString() != "Bearer test-key"
            || r.Content is not MultipartFormDataContent form || !(await form.ReadAsStringAsync(ct)).Contains("A.ifc"))
            throw new Exception("Bad upload");
        if (Codes && (!new[]{"expectedVersionId","new","revisionCode","P01.01","suitabilityCode","S0"}.All((await form.ReadAsStringAsync(ct)).Contains)))
            throw new Exception("Missing upload metadata");
        var result = Ok ? System.Text.Json.JsonSerializer.Serialize(new {results=new[]{new {ok=true,name="A.ifc",version=3,versionId=VersionId}}}) : """{"results":[{"ok":false,"errors":["Rejected"]}]}""";
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(result) };
    }
}
