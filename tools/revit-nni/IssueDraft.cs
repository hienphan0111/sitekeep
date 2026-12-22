using System.Globalization;
using System.Runtime.Serialization;

namespace NniCde;

[DataContract]
internal sealed class IssueMember {
    [DataMember] public string? userId {get;set;}
    [DataMember] public string? name {get;set;}
    [DataMember] public string? email {get;set;}
    [DataMember] public bool pending {get;set;}
    public bool Available=>!pending && Guid.TryParseExact(userId,"D",out var id) && id!=Guid.Empty;
    public override string ToString()=>name+(string.IsNullOrEmpty(email)?"":"   ·   "+email);
}

[DataContract]
internal sealed class IssueCamera {
    [DataMember] public double[] position=[],target=[],up=[];
    [DataMember] public double aspect;
    [DataMember] public string projection="";
    [DataMember(EmitDefaultValue=false)] public double? viewToWorldScale;
    [DataMember(EmitDefaultValue=false)] public double? fov;

    // Revit uses feet and Z up. NNI-CDE uses metres and Y up, with -Y mapped to Z.
    public static double[] Point(double x,double y,double z)=>[x*0.3048,z*0.3048,-y*0.3048];

    public static IssueCamera Create(double[] eye,double[] aim,double[] vertical,double ratio,
        bool perspective,double heightFeet,double depthFeet) {
        if(eye.Length!=3 || aim.Length!=3 || vertical.Length!=3 || eye.SequenceEqual(aim) ||
           vertical.All(x=>x==0) || ratio<=0 || ratio>100 ||
           eye.Concat(aim).Concat(vertical).Concat(new[]{ratio,heightFeet,depthFeet}).Any(x=>double.IsNaN(x)||double.IsInfinity(x)))
            throw new ArgumentException("Không xác định được góc nhìn 3D. Hãy mở lại khung nhìn.");
        var camera=new IssueCamera {position=eye,target=aim,up=vertical,aspect=ratio,
            projection=perspective?"perspective":"orthographic"};
        if(heightFeet>0) {
            if(!perspective)camera.viewToWorldScale=heightFeet*0.3048;
            else if(depthFeet>0.0001)camera.fov=360/Math.PI*Math.Atan(heightFeet/(2*depthFeet));
        }
        return camera;
    }
}

[DataContract]
internal sealed class CapturedView {
    public const int MaxBytes=2999982; // PNG data URI must fit the 4,000,000 character limit.
    [DataMember] public IssueCamera camera;
    [DataMember] public string[] selection;
    [DataMember(EmitDefaultValue=false)] public Placement[]? revitInstances;
    public int Count=>revitInstances?.Length??selection.Length;

    public static CapturedView FromInstances(IssueCamera camera,Placement[] placements,byte[] png) {
        if(placements.Length is 0 or >5000 ||
            placements.Select(p=>(p.ifcGuid,p.instanceId)).Distinct().Count()!=placements.Length)
            throw new ArgumentException("Chọn từ 1 đến 5.000 cấu kiện. Kiểm tra mã IFC trùng trong cùng mô hình.");
        var capture=new CapturedView(camera,placements.Select(p=>p.ifcGuid).Distinct().ToArray(),png);
        capture.revitInstances=placements;
        return capture;
    }
    [DataMember] public string snapshot;
    [DataMember] public double[] sceneOffset=[0,0,0];
    [DataMember] public string[] fileVersionIds=[];

    public CapturedView(IssueCamera camera,string[] keys,byte[] png) {
        if(keys.Length is 0 or >5000 || IfcKeys.Collect(keys).Count!=keys.Length || keys.Any(k=>IfcKeys.Normalize(k)!=k))
            throw new ArgumentException("Chọn từ 1 đến 5.000 cấu kiện có mã IFC hợp lệ và không trùng.");
        if(png.Length<8 || png.Length>MaxBytes || !png.Take(8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10}))
            throw new ArgumentException("Ảnh góc nhìn không hợp lệ hoặc quá lớn.");
        this.camera=camera;
        selection=keys;
        snapshot="data:image/png;base64,"+Convert.ToBase64String(png);
    }

    public CapturedView WithModels(Item[] models) {
        var copy=(CapturedView)MemberwiseClone();
        if(models.Length>100)throw new ArgumentException("Chọn tối đa 100 phiên bản IFC.");
        var ids=new List<string>();
        foreach(var model in models) {
            if(model.name?.EndsWith(".ifc",StringComparison.OrdinalIgnoreCase)!=true ||
                !Guid.TryParseExact(model.latest?.id,"D",out var id) || id==Guid.Empty)
                throw new ArgumentException("Phiên bản IFC không hợp lệ.");
            ids.Add(id.ToString("D"));
        }
        if(ids.Distinct().Count()!=ids.Count)throw new ArgumentException("Phiên bản IFC bị trùng.");
        copy.fileVersionIds=ids.ToArray();
        return copy;
    }
}

[DataContract]
internal sealed class IssueDraft {
    public static readonly string[] Priorities=["low","normal","high","critical"];
    [DataMember] public string title="",description="",priority="";
    [DataMember(EmitDefaultValue=false)] public string? assigneeUserId;
    [DataMember(EmitDefaultValue=false)] public string? dueDate;
    [DataMember] public CapturedView viewpoint=null!;

    public static IssueDraft Make(string title,string details,string priority,IssueMember? owner,
        DateTime? due,CapturedView view,Item[]? models) {
        if(title.Trim().Length is 0 or >300 || details.Trim().Length>10000 || !Priorities.Contains(priority))
            throw new ArgumentException("Kiểm tra tiêu đề, mô tả và mức ưu tiên.");
        if(owner!=null && !owner.Available)throw new ArgumentException("Chọn thành viên đang hoạt động.");
        return new IssueDraft {title=title.Trim(),description=details.Trim(),priority=priority,
            assigneeUserId=owner?.userId,dueDate=due?.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture),
            viewpoint=view.WithModels(models??[])};
    }

    public bool Matches(Issue saved) => saved.title==title && saved.priority==priority &&
        saved.assigneeUserId==assigneeUserId && saved.dueDate==dueDate && saved.viewpoint?.snapshot==viewpoint.snapshot &&
        saved.viewpoint?.fileVersionIds?.SequenceEqual(viewpoint.fileVersionIds)==true &&
        saved.Components([]).SetEquals(viewpoint.selection) &&
        (viewpoint.revitInstances==null || saved.Targets([]).SetEquals(
            viewpoint.revitInstances.Select(p=>(p.ifcGuid,(string?)p.instanceId))));
}
