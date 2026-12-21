using NniCde;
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
var handler = new Capture();
using var client = new HttpClient(handler);
using var file = new MemoryStream(Encoding.UTF8.GetBytes("ISO-10303-21;"));
Check(await Transfer.Send(client, target, "test-key", "A.ifc", file) == 3);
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

sealed class Capture : HttpMessageHandler {
    public bool Ok = true;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) {
        if (r.Method != HttpMethod.Post || r.Headers.Authorization?.ToString() != "Bearer test-key"
            || r.Content is not MultipartFormDataContent form || !(await form.ReadAsStringAsync(ct)).Contains("A.ifc"))
            throw new Exception("Bad upload");
        var result = Ok ? """{"results":[{"ok":true,"version":3}]}""" : """{"results":[{"ok":false,"errors":["Rejected"]}]}""";
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(result) };
    }
}
