using NniCde;
using System.Net;

static class CompareTests {
    static void Check(bool ok) { if(!ok)throw new Exception("IFC comparison contract failed"); }
    static void Invalid(Action action) {
        try { action();throw new Exception("Invalid model data accepted"); }
        catch(InvalidDataException) {}
    }
    public static async Task Run() {
        var a=Guid.NewGuid().ToString();
        var b=Guid.NewGuid().ToString();
        CompareRevision Model(string file,int v)=>new() {
            id=Guid.NewGuid().ToString(),fileId=file,fileName="Test.IFC",version=v,folderPath="WIP"
        };
        var first=Model(a,1);
        var last=Model(a,4);
        var wrong=Model(b,5);
        var drawing=Model(a,7);
        drawing.fileName="Test.pdf";
        var sources=CompareSource.List([first,wrong,last,drawing]);
        Check(sources.Length==1 && sources[0].Versions.SequenceEqual([last,first]));
        Invalid(()=>CompareSource.List([first,last,Model(a,4)]));
        Invalid(()=>new ComparePair(first,first));
        Invalid(()=>new ComparePair(last,first));
        Invalid(()=>new ComparePair(first,wrong));
        var malformed=Model(a,2);
        malformed.id="../../bad";
        Invalid(()=>new ComparePair(first,malformed));
        var pair=new ComparePair(first,last);
        var response=new CompareImpact{
            from=new Item{versionId=first.id,version=1},to=new Item{versionId=last.id,version=4},
            rows=[
                new CompareChange{kind="removed",guid="3vB2YO$MX4xv5uCqZZG0A1",ambiguous=false,ifcClass="IfcDoor"},
                new CompareChange{kind="changed",guid="3vB2YO$MX4xv5uCqZZG0A2",ambiguous=false,ifcClass="IfcWall",
                    properties=true,geometry=true,placement=true,storey="Tầng 02",discipline="A"},
                new CompareChange{kind="added",guid="3vB2YO$MX4xv5uCqZZG0A3",ambiguous=true,ifcClass="IfcWindow"}
            ]
        };
        var data=pair.Validate(response);
        Check(data[1].Matches("TẦNG",0) && data[1].Matches("wall",4) && data[1].Matches("A",5) &&
            data[1].Matches("Ifc",6) && !data[1].Matches("",3));
        Check(data[0].Matches("",3) && data[2].Matches("",7));
        Check(CompareChange.Targets([data[0]]).SetEquals([(data[0].guid!,null)]));
        Check(CompareChange.Targets([data[0],data[1]]).Count==0);
        Check(CompareChange.Targets([data[2]]).Count==0);
        Check(CompareChange.Targets([new CompareChange{kind="added",guid="bad",ambiguous=false}]).Count==0);
        Check(CompareChange.Targets([new CompareChange{kind="added",guid=data[1].guid}]).Count==0);
        response.to.versionId=first.id;
        Invalid(()=>pair.Validate(response));
        response.to.versionId=last.id;
        response.to.version=3;
        Invalid(()=>pair.Validate(response));
        response.to.version=4;
        var probe=new ReadyAfterIndex(Json.Write(response),pair.Path);
        using var http=new HttpClient(probe);
        var ready=await pair.Load(http,new Uri("http://127.0.0.1"),"test-key","/project",default);
        Check(probe.Count==2 && ready.Length==3);
        var preparing=new ReadyAfterIndex(Json.Write(response),pair.Path);
        using(var pending=new HttpClient(preparing))
        using(var stop=new CancellationTokenSource()) {
            var wait=pair.Load(pending,new Uri("http://127.0.0.1"),"test-key","/project",stop.Token);
            stop.Cancel();
            try { await wait;throw new Exception("Cancelled comparison returned data"); }
            catch(OperationCanceledException) { Check(preparing.Count==1); }
        }
        foreach(var (scenario,status) in new[]{("unauthorized","401"),("forbidden","403")}) {
            using var denied=new HttpClient(new Unavailable(scenario));
            try {
                await pair.Load(denied,new Uri("http://127.0.0.1"),"sample-key","/project",default);
                throw new Exception("Denied comparison returned data");
            } catch(InvalidDataException error) {
                Check(error.Message.Contains(status) && !error.Message.Contains("sample-key"));
            }
        }
        response.rows=[data[0],data[0]];
        Check(pair.Validate(response).All(r=>!r.Locatable));
        response.rows=[new CompareChange{kind="unchanged"}];
        Invalid(()=>pair.Validate(response));
        Console.WriteLine("Publisher IFC version identity, filters, ambiguous targets and index preparation passed.");
    }

    sealed class ReadyAfterIndex(string json,string path) : HttpMessageHandler {
        public int Count;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r,CancellationToken ct) {
            Check(r.Method==HttpMethod.Get && r.RequestUri!.PathAndQuery=="/api/v1/projects/project"+path);
            Count++;
            return Task.FromResult(Count==1
                ?new HttpResponseMessage(HttpStatusCode.Conflict){Content=new StringContent("""{"error":"preparing"}""")}
                :new HttpResponseMessage(HttpStatusCode.OK){Content=new StringContent(json)});
        }
    }
}
