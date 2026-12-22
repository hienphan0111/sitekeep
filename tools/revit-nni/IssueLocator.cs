using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace NniCde;

internal static class IssueLocator {
    // Keep all Revit API work inside the command on the host thread.
    public static void Show(Document doc,HashSet<string> keys) {
        if(keys.Count==0)return;
        var matches=new ComponentMatches<ElementId>(keys);
        using var elements=new FilteredElementCollector(doc);
        foreach(var element in elements.WhereElementIsNotElementType().WhereElementIsViewIndependent()) {
            var stored=IfcKeys.Normalize(element.get_Parameter(BuiltInParameter.IFC_GUID)?.AsString());
            if(stored!=null) {
                matches.Add(element.Id,stored);
                continue;
            }
            try {
                var id=ExportUtils.GetExportId(doc,element.Id);
                if(id!=Guid.Empty)matches.Add(element.Id,IfcKeys.FromGuid(id));
            } catch(Autodesk.Revit.Exceptions.ArgumentException) {
                // A non-exportable element has no IFC identifier.
            }
        }
        var found=matches.Found;
        string report=$"Tìm thấy {found.Count} cấu kiện trong {doc.Title}. Không khớp {matches.Unmatched} mã, trùng {matches.Ambiguous} mã.";
        if(found.Count==0) {
            Dialog.Tell(report+"\nKiểm tra mô hình nguồn và phiên bản IFC. Không tìm trong mô hình liên kết.");
            return;
        }
        using var ui=new UIDocument(doc);
        ui.Selection.SetElementIds(found);
        try { ui.ShowElements(found); }
        catch(Autodesk.Revit.Exceptions.InvalidOperationException) {
            Dialog.Tell(report+"\nĐã chọn cấu kiện nhưng không thể phóng tới vị trí. Kiểm tra chế độ hiển thị của khung nhìn.");
            return;
        }
        if(matches.Unmatched+matches.Ambiguous>0)Dialog.Tell(report);
    }
}
