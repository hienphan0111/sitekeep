using System.IO;
using System.Net.Http;
using System.Runtime.Serialization;

namespace NniCde;

[DataContract]
internal sealed class CompareRevision {
    [DataMember] public string? id {get;set;}
    [DataMember] public string? fileId {get;set;}
    [DataMember] public string? fileName {get;set;}
    [DataMember] public string? folderPath {get;set;}
    [DataMember] public int version {get;set;}
    [DataMember] public string? revisionCode {get;set;}
    [DataMember] public string? suitabilityCode {get;set;}
    public bool IsIfc=>fileName?.EndsWith(".ifc",StringComparison.OrdinalIgnoreCase)==true;
    private static bool Id(string? value)=>Guid.TryParseExact(value,"D",out var parsed)
        && parsed!=Guid.Empty && parsed.ToString("D")==value;
    public bool Valid=>IsIfc && version>0 && Id(fileId) && Id(id);
    public override string ToString()=>string.Join(" · ",
        new[]{$"V{version}",revisionCode,suitabilityCode}.Where(v=>!string.IsNullOrWhiteSpace(v)));
}

internal sealed class CompareSource {
    public readonly CompareRevision[] Versions;
    private CompareSource(CompareRevision[] versions)=>Versions=versions;
    public override string ToString()=>string.IsNullOrWhiteSpace(Versions[0].folderPath) ?
        Versions[0].fileName! : Versions[0].fileName+" · "+Versions[0].folderPath;
    public static CompareSource[] List(CompareRevision[]? models) {
        if(models==null)throw new InvalidDataException("Không đọc được danh sách mô hình.");
        var items=models.Where(m=>m?.IsIfc==true).ToArray();
        if(items.Any(m=>!m.Valid) || items.Select(m=>m.id).Distinct().Count()!=items.Length)
            throw new InvalidDataException("Danh sách phiên bản IFC không hợp lệ. Hãy tải lại.");
        return items.GroupBy(m=>m.fileId).Where(g=>g.Count()>1).Select(g=>{
            var revisions=g.OrderByDescending(m=>m.version).ToArray();
            if(revisions.Select(m=>m.version).Distinct().Count()!=revisions.Length)
                throw new InvalidDataException("Trùng số phiên bản của cùng một tệp. Hãy tải lại.");
            return new CompareSource(revisions);
        }).ToArray();
    }
}

[DataContract]
internal sealed class CompareImpact {
    [DataMember] public Item? from {get;set;}
    [DataMember] public Item? to {get;set;}
    [DataMember] public CompareChange[]? rows {get;set;}
}

internal sealed class ComparePair {
    public readonly CompareRevision From,To;
    public ComparePair(CompareRevision from,CompareRevision to) {
        if(!from.Valid || !to.Valid || from.fileId!=to.fileId || from.id==to.id || from.version>=to.version)
            throw new InvalidDataException("Chọn hai phiên bản khác nhau của cùng tệp IFC theo thứ tự cũ đến mới.");
        From=from;
        To=to;
    }
    public string Path=>"/compare/impact?from="+From.id+"&to="+To.id;
    public CompareChange[] Validate(CompareImpact? result) {
        if(result?.rows==null || result.from?.versionId!=From.id || result.from!.version!=From.version ||
           result.to?.versionId!=To.id || result.to!.version!=To.version)
            throw new InvalidDataException("Kết quả không khớp hai phiên bản IFC đã chọn. Hãy tải lại danh sách.");
        var seen=new Dictionary<string,CompareChange>(StringComparer.Ordinal);
        foreach(var row in result.rows) {
            if(row?.kind is not ("added" or "removed" or "changed"))
                throw new InvalidDataException("Không đọc được loại thay đổi của cấu kiện.");
            if(string.IsNullOrEmpty(row.guid))continue;
            if(seen.TryGetValue(row.guid!,out var prior))prior.ambiguous=row.ambiguous=true;
            else seen.Add(row.guid!,row);
        }
        return result.rows;
    }

    public async Task<CompareChange[]> Load(HttpClient http,Uri origin,string key,string prefix,CancellationToken ct) {
        for(int attempt=0;;attempt++) {
            try {
                var result=await Transfer.Api<CompareImpact>(http,origin,key,prefix+Path,ct).ConfigureAwait(false);
                return Validate(result);
            } catch(Transfer.IndexPreparing) {
                if(attempt>=10)throw new InvalidDataException("CDE vẫn đang lập chỉ mục. Chờ xử lý xong rồi bấm So sánh lại.");
                await Task.Delay(2000,ct).ConfigureAwait(false);
            }
        }
    }
}

[DataContract]
internal sealed class CompareChange {
    [DataMember] public string? guid {get;set;}
    [DataMember] public string? kind {get;set;}
    [DataMember] public string? name {get;set;}
    [DataMember] public string? ifcClass {get;set;}
    [DataMember] public string? storey {get;set;}
    [DataMember] public string? discipline {get;set;}
    [DataMember] public bool geometry {get;set;}
    [DataMember] public bool placement {get;set;}
    [DataMember] public bool properties {get;set;}
    [DataMember] public bool? ambiguous {get;set;}
    public bool Locatable=>ambiguous==false && guid?.Length==22 && IfcKeys.Normalize(guid)==guid;
    public bool Removed=>kind=="removed";
    public string Action=>kind switch {"added"=>"Thêm mới","removed"=>"Đã xóa",_=>"Chỉnh sửa"};
    public string Details=>string.Join(" · ",new[]{ifcClass,storey,discipline,geometry?"Hình học":null,
        placement?"Vị trí":null,properties?"Thuộc tính":null}.Where(v=>!string.IsNullOrWhiteSpace(v)));
    public override string ToString()=>string.Join("  ·  ",new[]{Action,name??ifcClass,storey,
        Locatable ? null : "Kiểm tra ID",guid}.Where(v=>!string.IsNullOrWhiteSpace(v)));
    public bool Matches(string query,int filter) {
        bool match=filter switch {
            0=>true,1=>kind=="added",2=>kind=="changed",3=>Removed,
            4=>geometry,5=>placement,6=>properties,7=>!Locatable,_=>false
        };
        if(!match || query.Length==0)return match;
        bool Hit(string? value)=>value!=null && value.IndexOf(query,StringComparison.OrdinalIgnoreCase)>=0;
        return (guid??"").IndexOf(query,StringComparison.Ordinal)>=0 ||
            Hit(name) || Hit(ifcClass) || Hit(storey) || Hit(discipline);
    }

    // Removed objects live on the older side only. Never silently drop an unsafe selection.
    public static HashSet<(string Key,string? Instance)> Targets(CompareChange[] rows) {
        if(rows.Any(r=>!r.Locatable || r.Removed!=rows[0].Removed))return new();
        return new(rows.Select(r=>(r.guid!,(string?)null)));
    }
}
