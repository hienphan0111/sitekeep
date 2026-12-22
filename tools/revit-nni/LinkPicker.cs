using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;
using F=System.Windows.Forms;

namespace NniCde;

internal static class LinkPicker {
    public static Placement[] Pick(UIDocument ui) {
        var doc=ui.Document;
        using var collector=new FilteredElementCollector(doc);
        var links=collector.OfClass(typeof(RevitLinkInstance)).Cast<RevitLinkInstance>().ToArray();
        int loaded=links.Count(l=>l.GetLinkDocument()!=null);
        var selected=new Dictionary<(string,string),(Placement Target,string Label)>();

        void Add(Element? element,RevitLinkInstance? link) {
            if(element==null || element is RevitLinkInstance or ElementType || element.ViewSpecific ||
               element.Category?.CategoryType!=CategoryType.Model)
                throw new ArgumentException("Chọn cấu kiện mô hình, không chọn chú thích, toàn bộ liên kết hoặc liên kết lồng nhau.");
            var instance=link?.UniqueId??"host";
            var key=IssueLocator.Key(element)??throw new ArgumentException("Không lấy được mã IFC của cấu kiện "+element.Id+".");
            var source=link==null?"Mô hình chính":link.Name+" ["+link.Id+"]";
            selected[(instance,element.UniqueId)]=(new Placement(key,instance),source+"   ·   "+element.Name+" ["+element.Id+"]");
        }

        void AddReference(Reference reference) {
            var element=doc.GetElement(reference.ElementId);
            if(element is RevitLinkInstance link) {
                var linked=link.GetLinkDocument();
                if(linked==null)throw new ArgumentException("Liên kết chưa nạp. Kiểm tra Manage Links.");
                if(reference.LinkedElementId==ElementId.InvalidElementId)
                    throw new ArgumentException("Dùng Thêm từ Revit Link để chọn cấu kiện bên trong liên kết.");
                Add(linked.GetElement(reference.LinkedElementId),link);
            } else Add(element,null);
        }

        void Prompt(bool linked) {
            try {
                var refs=ui.Selection.PickObjects(linked?ObjectType.LinkedElement:ObjectType.Element,
                    linked?"Chọn cấu kiện trong Revit Link rồi bấm Finish.":"Chọn cấu kiện mô hình chính rồi bấm Finish.");
                foreach(var reference in refs)AddReference(reference);
            } catch(Autodesk.Revit.Exceptions.OperationCanceledException) {
                if(links.Length==0)throw new OperationCanceledException();
            }
        }

        try {
#if REVIT2022
            foreach(var id in ui.Selection.GetElementIds()) {
                var element=doc.GetElement(id);
                if(element is not RevitLinkInstance)Add(element,null);
            }
#else
            foreach(var reference in ui.Selection.GetReferences()) {
                if(doc.GetElement(reference.ElementId) is RevitLinkInstance &&
                    reference.LinkedElementId==ElementId.InvalidElementId)continue;
                AddReference(reference);
            }
#endif
        } catch(ArgumentException e) when(links.Length>0) { Dialog.Error(e.Message); }

        if(links.Length==0 && selected.Count==0)Prompt(false);
        while(links.Length>0) {
            using var form=new LinkSelectionDialog(doc.Title,loaded,links.Length-loaded,
                selected.Values.Select(v=>v.Label).ToArray());
            var action=form.ShowDialog();
            if(action==F.DialogResult.OK)break;
            if(action==F.DialogResult.Retry) {selected.Clear();continue;}
            if(action!=F.DialogResult.Yes && action!=F.DialogResult.No)throw new OperationCanceledException();
            try { Prompt(action==F.DialogResult.No); }
            catch(ArgumentException e) { Dialog.Error(e.Message); }
        }
        if(selected.Count is 0 or >5000)throw new ArgumentException("Chọn từ 1 đến 5.000 cấu kiện.");
        return selected.Values.Select(v=>v.Target).ToArray();
    }
}
