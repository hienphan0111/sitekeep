using System.IO;
using System.Runtime.Serialization;

namespace NniCde;

// IFC GlobalIds are case sensitive. Express IDs and Revit integer IDs are
// local to one file, so they must never stand in for a missing GlobalId.
internal static class IfcKeys {
    private const string Alphabet="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

    public static string FromGuid(Guid id) {
        var chars=new char[22];
        int buffer=0,bits=4,index=0;
        foreach(var c in id.ToString("N")) {
            buffer=(buffer<<4)+(c<='9'?c-'0':c-'a'+10);
            bits+=4;
            if(bits>=6) {
                bits-=6;
                chars[index++]=Alphabet[(buffer>>bits)&63];
                buffer&=(1<<bits)-1;
            }
        }
        return new string(chars);
    }

    public static string? Normalize(string? value) {
        if(string.IsNullOrWhiteSpace(value))return null;
        var key=value!.Trim();
        if(Guid.TryParse(key,out var guid))return guid==Guid.Empty ? null : FromGuid(guid);
        return key.Length==22 && key[0]>='0' && key[0]<='3' &&
            key.All(c=>Alphabet.IndexOf(c)>=0) && key.Any(c=>c!='0') ? key : null;
    }

    public static HashSet<string> Collect(IEnumerable<string?> ids) {
        var keys=new HashSet<string>(StringComparer.Ordinal);
        foreach(var id in ids)if(Normalize(id) is string key)keys.Add(key);
        return keys;
    }
}

[DataContract]
internal sealed class Issue {
    [DataMember] public string? id {get;set;}
    [DataMember] public string? projectId {get;set;}
    [DataMember] public string? title {get;set;}
    [DataMember] public string? description {get;set;}
    [DataMember] public string? assigneeUserId {get;set;}
    [DataMember] public string? assigneeName {get;set;}
    [DataMember] public string? priority {get;set;}
    [DataMember] public string? dueDate {get;set;}
    [DataMember] public string? status {get;set;}
    [DataMember] public string? updatedAt {get;set;}
    [DataMember] public int number {get;set;}
    [DataMember] public string[]? labels {get;set;}
    public bool IsClash=>labels?.Contains("NNI-IFC")==true;
    public HashSet<(string Key,string? Instance)> ClashTargets() {
        if(!IsClash || viewpoint?.selection?.Length!=2)return new();
        var ids=IfcKeys.Collect(viewpoint.selection);
        return ids.Count==2 ? new(ids.Select(id=>(id,(string?)null))) : new();
    }
    public bool IsQuality=>labels?.Contains("NNI-QA")==true;
    [DataMember] public int extraViewpointCount {get;set;}
    [DataMember] public IssueView? viewpoint {get;set;}
    [DataMember] public IssueView? pin {get;set;}

    public static readonly string[] States=["open","in_progress","in_review","closed"];
    public static readonly string[] Labels=["Đang mở","Đang xử lý","Chờ kiểm tra","Đã đóng"];
    public int StateIndex=>Array.IndexOf(States,status);
    public string State=>StateIndex<0?"Chưa rõ trạng thái":Labels[StateIndex];
    public string Title=>$"#{number}  ·  {title}";
    public override string ToString()=>$"{State}   ·   {Title}";
    public string Due=>DateTime.TryParseExact(dueDate,"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,
        System.Globalization.DateTimeStyles.None,out var due) ? due.ToString("dd/MM/yyyy") : "—";
    public string Priority=>priority switch {
        "critical"=>"Khẩn cấp","high"=>"Cao","normal"=>"Bình thường","low"=>"Thấp",_=>"—"
    };
    public string Path(string project) {
        if(!string.Equals(projectId,project,StringComparison.OrdinalIgnoreCase) ||
           !Guid.TryParseExact(id,"D",out var key) || key==Guid.Empty)
            throw new InvalidDataException("Vấn đề không thuộc dự án đang mở hoặc mã không hợp lệ.");
        return "/issues/"+key;
    }
    public bool Matches(string query,int filter) =>
        (filter==0 || StateIndex==filter-1) && (Title.IndexOf(query.Trim(),StringComparison.OrdinalIgnoreCase)>=0 ||
            ((IsQuality || IsClash) && ((description??"").IndexOf(query.Trim(),StringComparison.OrdinalIgnoreCase)>=0 ||
            (viewpoint?.selection??[]).Any(id=>id.IndexOf(query.Trim(),StringComparison.Ordinal)>=0))));

    public IssueChange Change(string next) {
        if(!States.Contains(next) || next==status)throw new ArgumentException("Chọn trạng thái khác.");
        if(string.IsNullOrWhiteSpace(updatedAt))throw new InvalidDataException("Thiếu thời điểm cập nhật. Hãy tải lại vấn đề.");
        return new IssueChange {status=next,expectedUpdatedAt=updatedAt!};
    }
    public HashSet<(string Key,string? Instance)> Targets(IssueViewpoint[] views) {
        var keys=Components(views);
        var result=new HashSet<(string,string?)>();
        foreach(var view in new[]{viewpoint}.Concat(views.Select(v=>v.viewpoint))) {
            if(view?.revitInstances==null)continue;
            var selected=IfcKeys.Collect(view.selection??[]);
            foreach(var row in view.revitInstances) {
                if(selected.Contains(row.ifcGuid) && keys.Contains(row.ifcGuid) && !string.IsNullOrEmpty(row.instanceId))
                    result.Add((row.ifcGuid,row.instanceId));
            }
        }
        keys.ExceptWith(result.Select(pair=>pair.Item1));
        foreach(var key in keys)result.Add((key,null));
        return result;
    }

    public HashSet<string> Components(IssueViewpoint[] views) {
        var all=new[]{viewpoint}.Concat(views.Select(v=>v.viewpoint)).ToArray();
        var keys=IfcKeys.Collect(all.SelectMany(v=>v?.selection??[]).Concat(new[]{pin?.globalId}));
        if(keys.Count>0)return keys;
        // A BCF "one part visible" view isolates its component without selecting it.
        // Never treat hidden exceptions, or the whole visible scene, as targets.
        return IfcKeys.Collect(all.Where(v=>v?.visibility is {defaultVisible:false,exceptions.Length:1})
            .Select(v=>v!.visibility!.exceptions![0]));
    }
}

[DataContract]
internal sealed class IssueView {
    [DataMember] public Placement[]? revitInstances {get;set;}
    [DataMember] public string? snapshot {get;set;}
    [DataMember] public string[]? fileVersionIds {get;set;}
    [DataMember] public string[]? selection {get;set;}
    [DataMember] public string? globalId {get;set;}
    [DataMember] public IssueVisibility? visibility {get;set;}
}

[DataContract]
internal sealed class CheckedModel {
    [DataMember] public string? fileName {get;set;}
    [DataMember] public int version {get;set;}
    [DataMember] public string? globalId {get;set;}
}

[DataContract]
internal sealed class ClashCheck {
    [DataMember] public string? state {get;set;}
    [DataMember] public string? type {get;set;}
    [DataMember] public double? toleranceMm {get;set;}
    [DataMember] public double? distanceMm {get;set;}
    [DataMember] public CheckedModel[]? models {get;set;}
    public string Verdict=>state switch {
        "present"=>"Vẫn còn va chạm theo quy tắc đã chọn.",
        "clear"=>"Không còn va chạm theo quy tắc đã chọn.",
        "pending"=>"Chưa có kết quả quét đủ các phiên bản hiện hành với cùng quy tắc.",
        _=>"Cần xác minh. Thiếu dữ liệu quét, mã IFC không duy nhất hoặc cấu kiện đã thay đổi."
    };
    public string Summary {
        get {
            var mode=type=="hard"?"Giao cắt":"Khoảng hở";
            var text=Verdict;
            if(toleranceMm.HasValue)text+=$"\n{mode} · Ngưỡng {toleranceMm:0.###} mm";
            if(distanceMm.HasValue)text+=$" · Khoảng cách có dấu {distanceMm:0.##} mm";
            foreach(var m in models??[])text+=$"\n{m.fileName} · V{m.version} · {m.globalId}";
            return text;
        }
    }
    public static string Intersection(double? volumeFt3) {
        if(!volumeFt3.HasValue || double.IsNaN(volumeFt3.Value) || double.IsInfinity(volumeFt3.Value))
            return "Cần xác minh. Không đủ hai khối đặc hợp lệ hoặc phép giao khối thất bại.";
        return volumeFt3.Value>0 ? "Có giao thể tích giữa hai cấu kiện." :
            "Không phát hiện giao thể tích giữa hai cấu kiện.";
    }
}

[DataContract]
internal sealed class IssueVisibility {
    [DataMember] public bool? defaultVisible {get;set;}
    [DataMember] public string[]? exceptions {get;set;}
}

[DataContract]
internal sealed class IssueViewpoint {
    [DataMember] public IssueView? viewpoint {get;set;}
}

[DataContract]
internal sealed class IssueChange {
    [DataMember] public string status="";
    [DataMember] public string expectedUpdatedAt="";
}

[DataContract]
internal sealed class IssueReply {
    [DataMember] public string body;
    public IssueReply(string text) {
        body=text.Trim();
        if(body.Length is 0 or >10000)throw new ArgumentException("Nhập phản hồi từ 1 đến 10.000 ký tự.");
    }
}

[DataContract]
internal sealed class IssueComment {
    [DataMember] public string? issueId {get;set;}
    [DataMember] public string? authorName {get;set;}
    [DataMember] public string? importedAuthor {get;set;}
    [DataMember] public string? createdAt {get;set;}
    [DataMember] public string? body {get;set;}
    public override string ToString() {
        var date=DateTimeOffset.TryParse(createdAt,out var when) ? when.ToLocalTime().ToString("dd/MM/yyyy HH:mm") : "";
        return $"{importedAuthor??authorName??"—"}   ·   {date}\r\n{body}";
    }
}

[DataContract]
internal sealed class Placement {
    [DataMember] public string ifcGuid;
    [DataMember] public string instanceId;
    public Placement(string key,string instance) {ifcGuid=key; instanceId=instance;}
}

internal sealed class ComponentMatches<T> where T:notnull {
    private readonly HashSet<(string,string?)> requested;
    private readonly Dictionary<(string,string?),T> matches=new();
    private readonly HashSet<(string,string?)> duplicates=new();
    public ComponentMatches(IEnumerable<(string,string?)> keys) {requested=new(keys);}
    public void Add(T element,string? key,string instance="host") {
        if(key==null)return;
        // An unscoped IFC key must have one match across the entire federation.
        // A scoped one must never fall back to another placement.
        var target=requested.Contains((key,null)) ? (key,(string?)null) : (key,instance);
        if(!requested.Contains(target) || duplicates.Contains(target))return;
        if(matches.TryGetValue(target,out var existing) && !EqualityComparer<T>.Default.Equals(existing,element)) {
            matches.Remove(target);
            duplicates.Add(target);
        } else matches[target]=element;
    }
    public int Ambiguous=>duplicates.Count;
    public int Unmatched=>requested.Count-matches.Count-duplicates.Count;
    public List<T> Found=>matches.Values.Distinct().ToList();
}

internal sealed class ViewBounds {
    public double MinX=double.PositiveInfinity,MinY=double.PositiveInfinity;
    public double MaxX=double.NegativeInfinity,MaxY=double.NegativeInfinity;
    public bool HasPoints=>MinX<=MaxX && MinY<=MaxY;

    public void Include(double x0,double y0,double z0,double x1,double y1,double z1,
        Func<double,double,double,(double X,double Y)> project) {
        for(int i=0;i<8;i++) {
            var point=project((i&1)==0?x0:x1,(i&2)==0?y0:y1,(i&4)==0?z0:z1);
            MinX=Math.Min(MinX,point.X); MaxX=Math.Max(MaxX,point.X);
            MinY=Math.Min(MinY,point.Y); MaxY=Math.Max(MaxY,point.Y);
        }
    }
}
