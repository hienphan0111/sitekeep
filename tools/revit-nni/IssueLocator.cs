using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace NniCde;

internal static class IssueLocator {
    public static string? Key(Element element) {
        var stored=IfcKeys.Normalize(element.get_Parameter(BuiltInParameter.IFC_GUID)?.AsString());
        if(stored!=null)return stored;
        try {
            var id=ExportUtils.GetExportId(element.Document,element.Id);
            return id==Guid.Empty ? null : IfcKeys.FromGuid(id);
        } catch(Autodesk.Revit.Exceptions.ArgumentException) {
            return null;
        }
    }

    private sealed class Hit {
        public readonly Element Element;
        public readonly RevitLinkInstance? Link;
        public Hit(Element element,RevitLinkInstance? link) {Element=element; Link=link;}
#if !REVIT2022
        public Reference Reference() {
            var reference=new Reference(Element);
            return Link==null?reference:reference.CreateLinkReference(Link);
        }
#endif
    }

    // Each linked document is scanned once, even when placed multiple times.
    private static ComponentMatches<Hit> Find(Document doc,HashSet<(string Key,string? Instance)> targets,out int unloaded) {
        var keys=new HashSet<string>(targets.Select(t=>t.Key),StringComparer.Ordinal);
        var scopes=new HashSet<string?>(targets.Select(t=>t.Instance),StringComparer.Ordinal);
        var matches=new ComponentMatches<Hit>(targets);
        void Scan(Document model,RevitLinkInstance?[] instances) {
            using var elements=new FilteredElementCollector(model);
            foreach(var element in elements.WhereElementIsNotElementType().WhereElementIsViewIndependent()) {
                if(element is RevitLinkInstance)continue;
                var key=Key(element);
                if(key==null || !keys.Contains(key))continue;
                foreach(var link in instances)
                    matches.Add(new Hit(element,link),key,link?.UniqueId??"host");
            }
        }
        if(scopes.Contains(null)||scopes.Contains("host"))Scan(doc,[null]);
        using var collector=new FilteredElementCollector(doc);
        var links=collector.OfClass(typeof(RevitLinkInstance)).Cast<RevitLinkInstance>()
            .Where(l=>scopes.Contains(null)||scopes.Contains(l.UniqueId)).ToArray();
        unloaded=0;
        foreach(var group in links.GroupBy(l=>l.GetLinkDocument())) {
            if(group.Key==null) {unloaded+=group.Count();continue;}
            Scan(group.Key,group.ToArray());
        }
        return matches;
    }

    // Read solids in the active Revit document's coordinates, including nested family geometry.
    // This checks physical intersections only. Clearance and the BEP threshold come from the IFC scan.
    public static string CheckClash(Document doc,HashSet<(string Key,string? Instance)> targets) {
        if(targets.Count!=2)return "Cần xác minh hai GlobalId khác nhau.";
        var matches=Find(doc,targets,out var unloaded);
        var found=matches.Found;
        if(found.Count!=2 || unloaded>0)
            return $"Cần xác minh. Khớp {found.Count}/2 cấu kiện, trùng {matches.Ambiguous} mã, {unloaded} liên kết chưa nạp.";
        var left=new List<Solid>();
        var right=new List<Solid>();
        try {
            using var options=new Options{DetailLevel=ViewDetailLevel.Fine};
            bool Collect(GeometryElement? geometry,Transform transform,List<Solid> output,int depth=0) {
                if(geometry==null || depth>12)return false;
                foreach(var obj in geometry) {
                    if(obj is GeometryInstance instance) {
                        if(!Collect(instance.GetSymbolGeometry(),transform.Multiply(instance.Transform),output,depth+1))return false;
                    } else if(obj is Solid solid && solid.Faces.Size>0) {
                        if(output.Count>=64 || Math.Abs(solid.Volume)<=0)return false;
                        output.Add(SolidUtils.CreateTransformed(solid,transform));
                    } else if(obj is Mesh) return false;
                }
                return true;
            }
            bool Read(Hit h,List<Solid> output)=>Collect(h.Element.get_Geometry(options),
                h.Link?.GetTotalTransform()??Transform.Identity,output) && output.Count>0;
            if(!Read(found[0],left) || !Read(found[1],right) || left.Count*right.Count>256)
                return ClashCheck.Intersection(null);
            foreach(var a in left)foreach(var b in right) {
                using var overlap=BooleanOperationsUtils.ExecuteBooleanOperation(a,b,BooleanOperationsType.Intersect);
                var volume=Math.Abs(overlap.Volume);
                if(volume!=0)return ClashCheck.Intersection(volume);
            }
            return ClashCheck.Intersection(0);
        } catch(Exception ex) when(ex is Autodesk.Revit.Exceptions.InvalidOperationException or
            Autodesk.Revit.Exceptions.ArgumentException or System.InvalidOperationException or System.ArgumentException) {
            return ClashCheck.Intersection(null);
        } finally {
            foreach(var solid in left.Concat(right))solid.Dispose();
        }
    }

    public static void Show(Document doc,HashSet<(string Key,string? Instance)> targets) {
        if(targets.Count==0)return;
        var matches=Find(doc,targets,out var unloaded);
        var found=matches.Found;
        string report=$"Tìm thấy {found.Count} cấu kiện. Không khớp {matches.Unmatched} mã, trùng {matches.Ambiguous} mã.";
        if(unloaded>0)report+=$"\n{unloaded} liên kết chưa nạp. Kiểm tra Manage Links.";
        if(found.Count==0) {
            Dialog.Tell(report+"\nKiểm tra mô hình phối hợp, vị trí liên kết và phiên bản IFC.");
            return;
        }
        using var ui=new UIDocument(doc);
        bool linked=found.Any(hit=>hit.Link!=null);
#if REVIT2022
        ui.Selection.SetElementIds(found.Where(hit=>hit.Link==null).Select(hit=>hit.Element.Id).ToList());
        if(linked)report+="\nRevit 2022 chỉ phóng tới vùng liên kết, không tô chọn riêng cấu kiện trong link.";
#else
        ui.Selection.SetReferences(found.Select(hit=>hit.Reference()).ToList());
#endif
        if(!linked) {
            try { ui.ShowElements(found.Select(hit=>hit.Element.Id).ToList()); }
            catch(Autodesk.Revit.Exceptions.InvalidOperationException) {
                Dialog.Tell(report+"\nKiểm tra chế độ hiển thị của khung nhìn.");
                return;
            }
        } else if(!Zoom(ui,found)) {
            Dialog.Tell(report+"\nKhông phóng được toàn bộ vùng. Hãy mở góc nhìn 3D song song, kiểm tra liên kết và thử lại.");
            return;
        }
#if REVIT2022
        if(linked) {Dialog.Tell(report);return;}
#endif
        if(matches.Unmatched+matches.Ambiguous+unloaded>0)Dialog.Tell(report);
    }

    private static bool Zoom(UIDocument ui,List<Hit> hits) {
        var view=ui.Document.ActiveView;
        if(view is not View3D three || three.IsPerspective)return false;
        var viewport=ui.GetOpenUIViews().FirstOrDefault(v=>v.ViewId.Equals(view.Id));
        if(viewport==null)return false;
        try {
            var origin=viewport.GetZoomCorners().First();
            var right=view.RightDirection;
            var up=view.UpDirection;
            var bounds=new ViewBounds();
            bool complete=true;
            foreach(var hit in hits) {
                using var box=hit.Element.get_BoundingBox(null);
                if(box==null) {complete=false;continue;}
                var transform=box.Transform;
                if(hit.Link!=null)transform=hit.Link.GetTotalTransform().Multiply(transform);
                var min=box.Min;
                var max=box.Max;
                bounds.Include(min.X,min.Y,min.Z,max.X,max.Y,max.Z,(x,y,z)=>{
                    var relative=transform.OfPoint(new XYZ(x,y,z))-origin;
                    return (relative.DotProduct(right),relative.DotProduct(up));
                });
            }
            if(!bounds.HasPoints)return false;
            double padding=Math.Max(0.5,Math.Max(bounds.MaxX-bounds.MinX,bounds.MaxY-bounds.MinY)*0.15);
            viewport.ZoomAndCenterRectangle(origin+right*(bounds.MinX-padding)+up*(bounds.MinY-padding),
                origin+right*(bounds.MaxX+padding)+up*(bounds.MaxY+padding));
            return complete;
        } catch(Autodesk.Revit.Exceptions.InvalidOperationException) { return false; }
        catch(Autodesk.Revit.Exceptions.ArgumentException) { return false; }
    }
}
