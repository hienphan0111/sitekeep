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
        (filter==0 || StateIndex==filter-1) && Title.IndexOf(query.Trim(),StringComparison.OrdinalIgnoreCase)>=0;

    public IssueChange Change(string next) {
        if(!States.Contains(next) || next==status)throw new ArgumentException("Chọn trạng thái khác.");
        if(string.IsNullOrWhiteSpace(updatedAt))throw new InvalidDataException("Thiếu thời điểm cập nhật. Hãy tải lại vấn đề.");
        return new IssueChange {status=next,expectedUpdatedAt=updatedAt!};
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
    [DataMember] public string? snapshot {get;set;}
    [DataMember] public string[]? fileVersionIds {get;set;}
    [DataMember] public string[]? selection {get;set;}
    [DataMember] public string? globalId {get;set;}
    [DataMember] public IssueVisibility? visibility {get;set;}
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

internal sealed class ComponentMatches<T> where T:notnull {
    private readonly HashSet<string> requested;
    private readonly Dictionary<string,T> matches=new(StringComparer.Ordinal);
    private readonly HashSet<string> duplicates=new(StringComparer.Ordinal);
    public ComponentMatches(HashSet<string> keys) {requested=keys;}
    public void Add(T element,string? key) {
        if(key==null || !requested.Contains(key) || duplicates.Contains(key))return;
        if(matches.TryGetValue(key,out var existing) && !EqualityComparer<T>.Default.Equals(existing,element)) {
            matches.Remove(key);
            duplicates.Add(key);
        } else matches[key]=element;
    }
    public int Ambiguous=>duplicates.Count;
    public int Unmatched=>requested.Count-matches.Count-duplicates.Count;
    public List<T> Found=>matches.Values.Distinct().ToList();
}
