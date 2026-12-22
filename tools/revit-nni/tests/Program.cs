using NniCde;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Net;
using System.Text;

var path = $"/projects/{Guid.NewGuid()}/files/{Guid.NewGuid()}";
static void Check(bool ok) { if (!ok) throw new InvalidOperationException("Contract failed"); }
foreach (var invalid in new[] { "http://cde.example" + path, "file:///C:/project", "https://me@cde.example"+path, "https://cde.example/projects/x/files/x" })
{
    try { Transfer.Endpoint(invalid); throw new Exception("Invalid URL accepted"); }
    catch (ArgumentException) {}
}
var target = Transfer.Endpoint("https://cde.example" + path);
Check(target.AbsolutePath.StartsWith("/api/v1/projects/") && target.AbsolutePath.EndsWith("/files"));
Check(Transfer.Server("http://127.0.0.1:8787").Port == 8787);
foreach (var bad in new[] { "https://me:pw@host", "http://example.com", "https://host/api?key=x", "https://host/path", "file:///x" }) {
    try { Transfer.Server(bad); throw new Exception("Unsafe origin accepted"); } catch (ArgumentException) {}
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
        foreach(var name in new[]{"Publisher","Connect","Model","Drawing","Check","Sync","Submit","Assistant"}) {
            var t=types[name];
            Check(t.Attributes.HasFlag(System.Reflection.TypeAttributes.Public));
            if(name!="Publisher") Check(md.GetString(md.GetTypeDefinition((TypeDefinitionHandle)t.BaseType).Name)=="Command");
        }
        Console.WriteLine($"Revit {year} · API {refs[0].Version} · application + seven commands");
    }
}
// Revit keeps an open write handle even when the project was saved.
var tempDir = Directory.CreateTempSubdirectory("nni-open-model-");
try {
    var modelPath = Path.Combine(tempDir.FullName, "model.rvt");
    var savedCopy = Path.Combine(tempDir.FullName, "saved.rvt");
    using var writer = new FileStream(modelPath, FileMode.CreateNew, FileAccess.Write, FileShare.ReadWrite);
    writer.Write(Encoding.UTF8.GetBytes("saved model"));
    writer.Flush();
    SavedFile.CopyVerified(modelPath, savedCopy);
    Check(File.ReadAllText(savedCopy) == "saved model");
    Check(SavedFile.Digest(modelPath) == SavedFile.Digest(savedCopy));
    writer.WriteByte(42);
    writer.Flush();
    Check(SavedFile.Digest(modelPath) != SavedFile.Digest(savedCopy));
    Console.WriteLine("Snapshot of a model held open for writing passed.");
} finally { tempDir.Delete(true); }

var handler = new Capture();
using var client = new HttpClient(handler);
using var file = new MemoryStream(Encoding.UTF8.GetBytes("ISO-10303-21;"));
Check(await Transfer.Send(client, target, "test-key", "A.ifc", file) == 3);
handler.Codes = true;
Check(await Transfer.Send(client,target,"test-key","A.ifc",new MemoryStream([1]),default,new Codes("S0","P01.01"),"new") == 3);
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
    Console.WriteLine("Uploaded V" + await Transfer.Send(http, Transfer.Endpoint(args[0]), key, Path.GetFileName(args[1]), model));
}

// Run only against a disposable fixture project. The token is supplied on stdin.
if (args.Length == 3 && args[0]=="--fixture") {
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
    var name = Path.GetFileName(args[2]);
    var input = new Validation { folderId=folder, names=[name], codes=new Codes("S0","P01.01") };
    var valid = await Transfer.Api<Item>(http,origin,key,root+"/naming/validate",default,input);
    Plan.Check(valid,input.names);
    Check(valid.preflight!.state=="wip");
    async Task<int> Push(string expected) {
        var staging = Directory.CreateTempSubdirectory("nni-test-upload-");
        try {
            var copy = Path.Combine(staging.FullName, name);
            SavedFile.CopyVerified(args[2], copy);
            using var bytes = File.OpenRead(copy);
            return await Transfer.Send(http,endpoint,key,name,bytes,default,input.codes,expected);
        } finally { staging.Delete(true); }
    }
    Check(await Push("new")==1);
    var first = (await Transfer.Api<Item>(http,origin,key,listing,default)).files!;
    var id = Plan.Expected(first,name);
    Check(await Push(id)==2);
    try { await Push(id); throw new Exception("Stale upload accepted"); } catch (InvalidDataException) {}
    var last = (await Transfer.Api<Item>(http,origin,key,listing,default)).files!.Single(f=>f.name==name);
    Check(last.currentVersion==2 && last.latest!.revisionCode=="P01.01");
    var flow = (await Transfer.Api<Item[]>(http,origin,key,root+"/workflow-templates?kind=review",default)).First(x=>x.name!.StartsWith("[RFI]"));
    var review = new Review {name="Xác nhận cao độ ống gió tại trục A",templateId=flow.Id,versionIds=[last.latest!.Id]};
    Check((await Transfer.Api<Item>(http,origin,key,root+"/reviews/preview",default,review)).ok);
    Check((await Transfer.Api<Item>(http,origin,key,root+"/reviews",default,review)).Id.Length==36);
    Console.WriteLine("Projects, WIP, preflight, V1, V2, stale refusal, RFI preview and creation passed.");
}

sealed class Capture : HttpMessageHandler {
    public bool Ok = true, Codes;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) {
        if (r.Method != HttpMethod.Post || r.Headers.Authorization?.ToString() != "Bearer test-key"
            || r.Content is not MultipartFormDataContent form || !(await form.ReadAsStringAsync(ct)).Contains("A.ifc"))
            throw new Exception("Bad upload");
        if (Codes && (!new[]{"expectedVersionId","new","revisionCode","P01.01","suitabilityCode","S0"}.All((await form.ReadAsStringAsync(ct)).Contains)))
            throw new Exception("Missing upload metadata");
        var result = Ok ? """{"results":[{"ok":true,"version":3}]}""" : """{"results":[{"ok":false,"errors":["Rejected"]}]}""";
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(result) };
    }
}
