using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;
using System.IO;

namespace NniCde;

internal static class IssueCapture {
    public static void Run(Document doc) {
        if(doc.ActiveView is not View3D view || view.IsTemplate)
            throw new ArgumentException("Mở góc nhìn 3D của mô hình trước khi tạo vấn đề.");
        using var ui=new UIDocument(doc);
        var ids=ui.Selection.GetElementIds().ToList();
        if(ids.Count==0) {
            try {
                ids=ui.Selection.PickObjects(ObjectType.Element,"Chọn cấu kiện liên quan rồi bấm Finish.")
                    .Select(r=>r.ElementId).Distinct().ToList();
            } catch(Autodesk.Revit.Exceptions.OperationCanceledException) {
                throw new OperationCanceledException();
            }
        }
        if(ids.Count is 0 or >5000)throw new ArgumentException("Chọn từ 1 đến 5.000 cấu kiện.");
        var selection=new List<string>();
        foreach(var id in ids) {
            var element=doc.GetElement(id);
            if(element==null || element is RevitLinkInstance or ElementType || element.ViewSpecific ||
               element.Category?.CategoryType!=CategoryType.Model)
                throw new ArgumentException("Chỉ chọn cấu kiện của mô hình đang mở. Bỏ chọn chú thích, đối tượng 2D và Revit Link.");
            var key=IssueLocator.Key(element);
            if(key==null)throw new ArgumentException("Không lấy được mã IFC của cấu kiện "+id+".");
            selection.Add(key);
        }
        var png=Export(doc);
        using var stream=new MemoryStream(png);
        using var picture=System.Drawing.Image.FromStream(stream);
        var camera=Camera(ui,view,(double)picture.Width/picture.Height);
        var captured=new CapturedView(camera,selection.ToArray(),png);
        Session.InProject("Tạo vấn đề",s=>IssueCreation.Run(s,view.Name,captured,picture));
    }

    private static IssueCamera Camera(UIDocument ui,View3D view,double aspect) {
        using var orientation=view.GetOrientation();
        var eye=orientation.EyePosition;
        var forward=orientation.ForwardDirection.Normalize();
        var up=orientation.UpDirection.Normalize();
        double height=0,depth=0;
        var viewport=ui.GetOpenUIViews().FirstOrDefault(v=>v.ViewId.Equals(view.Id));
        if(viewport!=null) {
            var corners=viewport.GetZoomCorners();
            if(corners.Count==2) {
                height=Math.Abs((corners[1]-corners[0]).DotProduct(up));
                var center=(corners[0]+corners[1])*0.5;
                depth=(center-eye).DotProduct(forward);
                if(!view.IsPerspective)eye=center-forward*depth;
            }
        }
        var aim=eye+forward*(depth>0.0001?depth:1);
        return IssueCamera.Create(IssueCamera.Point(eye.X,eye.Y,eye.Z),IssueCamera.Point(aim.X,aim.Y,aim.Z),
            [up.X,up.Z,-up.Y],aspect,view.IsPerspective,height,depth);
    }

    private static byte[] Export(Document doc) {
        var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"nni-view-"+Guid.NewGuid().ToString("N")));
        try {
            foreach(int size in new[]{1440,1024,720}) {
                var stem="view"+size;
                using var settings=new ImageExportOptions {
                    ExportRange=ExportRange.VisibleRegionOfCurrentView,FilePath=Path.Combine(dir.FullName,stem),
                    ZoomType=ZoomFitType.FitToPage,PixelSize=size,
                    HLRandWFViewsFileType=ImageFileType.PNG,ShadowViewsFileType=ImageFileType.PNG
                };
                doc.ExportImage(settings);
                var images=dir.GetFiles(stem+"*.png");
                if(images.Length==1 && images[0].Length is >0 and <=CapturedView.MaxBytes)
                    return File.ReadAllBytes(images[0].FullName);
            }
            throw new InvalidDataException("Không tạo được ảnh PNG trong giới hạn CDE. Thử thu hẹp khung nhìn 3D.");
        } catch(Autodesk.Revit.Exceptions.InvalidOperationException) {
            throw new InvalidDataException("Revit không xuất được ảnh. Kiểm tra khung nhìn 3D và chế độ hiển thị.");
        } finally {
            try {dir.Delete(true);}
            catch(Exception ex) when(ex is IOException or UnauthorizedAccessException) {
                Dialog.Error("Không thể dọn thư mục ảnh tạm · "+dir.FullName);
            }
        }
    }
}
