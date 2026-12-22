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
    public static void Show(Document doc,HashSet<(string Key,string? Instance)> targets) {
        if(targets.Count==0)return;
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
        int unloaded=0;
        foreach(var group in links.GroupBy(l=>l.GetLinkDocument())) {
            if(group.Key==null) {unloaded+=group.Count();continue;}
            Scan(group.Key,group.ToArray());
        }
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
