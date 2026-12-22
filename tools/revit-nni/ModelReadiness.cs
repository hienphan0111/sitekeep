using Autodesk.Revit.DB;

namespace NniCde;

// Read-only, on Revit's UI thread before starting the export transaction.
internal static class ModelReadiness {
    private static string Scope(Element element) {
        if(element is Wall)return "IFCWALL";
        if(element is Floor)return "IFCSLAB";
        if(element.Category?.Id.Equals(new ElementId(BuiltInCategory.OST_Doors))==true)return "IFCDOOR";
        if(element.Category?.Id.Equals(new ElementId(BuiltInCategory.OST_Windows))==true)return "IFCWINDOW";
        return "";
    }

    private static bool Has(Element? element,string name) =>
        element!=null && element.GetParameters(name).Any(p=>p.HasValue &&
            (p.StorageType!=StorageType.String || !string.IsNullOrWhiteSpace(p.AsString())));

    public static string[] Inspect(Document doc,NativeRules? rules) {
        var levels=new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>()
            .Select(l=>l.ProjectElevation*0.3048).OrderBy(h=>h).ToArray();
        var grids=new FilteredElementCollector(doc).OfClass(typeof(Grid)).Cast<Grid>()
            .Select(g=>g.Name).Distinct(StringComparer.Ordinal).ToArray();
        var warnings=doc.GetWarnings();
        var duplicates=warnings.Where(w=>w.GetFailureDefinitionId().Equals(BuiltInFailures.OverlapFailures.DuplicateInstances)).ToArray();
        var lines=new List<string> {
            $"Mô hình chính · {levels.Length} cao độ · {grids.Length} trục · {warnings.Count} cảnh báo Revit",
            $"Cảnh báo cấu kiện trùng trong Revit · {duplicates.Length}",
        };
        if(levels.Length==0)lines.Add("Không tìm thấy cao độ tầng.");
        if(grids.Length==0)lines.Add("Không tìm thấy lưới trục.");
        using(var pos=doc.ActiveProjectLocation.GetProjectPosition(XYZ.Zero)) {
            lines.Add($"Gốc nội bộ theo tọa độ chia sẻ (m) · X {pos.EastWest*0.3048:0.###} · Y {pos.NorthSouth*0.3048:0.###} · Z {pos.Elevation*0.3048:0.###}");
            lines.Add($"Góc hướng Bắc · {pos.Angle*180/Math.PI:0.###}° · Kiểm tra lại hệ trục trong IFC sau khi xuất.");
        }
        foreach(var w in duplicates.Take(8))
            lines.Add("Kiểm tra trùng · ID "+string.Join(", ",w.GetFailingElements().Take(8)));
        if(rules==null) {
            lines.Add("Chưa nhận được quy tắc BEP từ máy chủ. Chỉ kiểm tra nội bộ Revit.");
            return lines.ToArray();
        }
        lines.Add(rules.minimum>0 ? $"Trình duyệt IFC cần đạt {rules.minimum}/100 trên CDE." : "Điểm IFC chỉ dùng để tham khảo.");
        lines.AddRange(rules.CheckReferences(grids,levels));
        if(rules.classification)lines.Add("BEP yêu cầu mã phân loại. Xác minh liên kết phân loại trong IFC.");
        if(rules.requirements?.Length>0) {
            var fields=new[]{"","IFCWALL","IFCSLAB","IFCDOOR","IFCWINDOW"}
                .ToDictionary(scope=>scope,scope=>rules.Fields(scope).Distinct().ToArray());
            int tested=0,missing=0;
            var examples=new List<string>();
            foreach(Element e in new FilteredElementCollector(doc).WhereElementIsNotElementType().WhereElementIsViewIndependent()) {
                if(e.Category?.CategoryType!=CategoryType.Model || e is RevitLinkInstance)continue;
                var required=fields[Scope(e)];
                if(required.Length==0)continue;
                var type=doc.GetElement(e.GetTypeId());
                foreach(var key in required) {
                    tested++;
                    if(Has(e,key) || Has(type,key))continue;
                    if(++missing<=12)examples.Add($"ID {e.Id} · Kiểm tra tham số {key}");
                }
            }
            lines.Add($"Chưa thấy giá trị cùng tên · {missing}/{tested} lượt kiểm tra tham số");
            lines.AddRange(examples);
            lines.Add("Đối chiếu sơ bộ cho tường, sàn, cửa đi, cửa sổ và quy tắc *. Ánh xạ IFC có thể khác.");
        }
        return lines.ToArray();
    }
}
