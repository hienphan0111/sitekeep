using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using System.IO;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Media=System.Windows.Media;

namespace NniCde;

public sealed class Publisher : IExternalApplication {
    public Result OnStartup(UIControlledApplication app) {
        const string tab="NNI-CDE";
        app.CreateRibbonTab(tab);
        var connect=app.CreateRibbonPanel(tab,"Dự án");
        var export=app.CreateRibbonPanel(tab,"Xuất hồ sơ");
        var review=app.CreateRibbonPanel(tab,"Phối hợp");
        void Add<T>(RibbonPanel panel,string title,string hint,string path) where T:IExternalCommand {
            var t=typeof(T);
            var data=new PushButtonData("NNICDE_"+t.Name,title,t.Assembly.Location,t.FullName);
            var button=(PushButton)panel.AddItem(data);
            button.ToolTip=hint;
            button.LargeImage=Icon(path,32);
            button.Image=Icon(path,16);
        }
        Add<Connect>(connect,"Kết nối","Đăng nhập, đổi dự án hoặc thư mục. Ngắt kết nối để bỏ khóa khỏi phiên.",
            "M4,9 L12,9 12,5 20,5 20,9 28,9 28,26 4,26 Z M4,14 L28,14 M13,18 L19,18");
        Add<Model>(export,"Xuất mô hình","Gửi IFC4 hoặc bản RVT đã lưu.",
            "M4,9 L16,3 28,9 28,23 16,29 4,23 Z M4,9 L16,15 28,9 M16,15 L16,29");
        Add<Drawing>(export,"Xuất bản vẽ","Chọn nhiều tờ và xuất PDF, DWG theo mã hồ sơ.",
            "M4,6 L28,6 28,26 4,26 Z M9,11 L9,21 18,21 18,16 23,16 23,11 Z M22,21 L25,21");
        Add<Check>(export,"ISO 19650","Kiểm tra quy tắc đặt tên, trạng thái, mục đích sử dụng và lần sửa đổi.",
            "M5,5 L21,5 21,13 M5,5 L5,27 18,27 M10,11 L16,11 M10,16 L13,16 M15,21 L20,25 29,14");
        Add<Sync>(review,"Đồng bộ","So sánh nội dung và tải lên phiên bản mới.",
            "M5,14 A11,11 0 0 1 26,11 L26,5 M26,11 L20,11 M27,18 A11,11 0 0 1 6,21 L6,27 M6,21 L12,21");
        Add<CompareIfc>(review,"So sánh IFC","So sánh hai phiên bản cùng tệp IFC và định vị cấu kiện thay đổi trong Revit.",
            "M4,4 L13,4 13,28 4,28 Z M19,4 L28,4 28,28 19,28 Z M7,16 L10,16 M21,16 L26,16 M23.5,13.5 L23.5,18.5");
        Add<Submit>(review,"Gửi xét duyệt","Xem trước và tạo phiếu theo quy trình của dự án.",
            "M3,14 L29,4 20,29 14,18 Z M14,18 L29,4 M14,18 L12,26 17,23");
        Add<Track>(review,"Theo dõi phiếu","Xem tiến độ, hạn xử lý và kết quả theo phiên bản trong dự án.",
            "M5,4 L21,4 21,10 M5,4 L5,27 12,27 M10,10 L16,10 M10,15 L13,15 M29,21 A8,8 0 1 1 13,21 A8,8 0 1 1 29,21 M21,16 L21,21 25,23");
        Add<CreateIssue>(review,"Tạo vấn đề","Gửi cấu kiện và ảnh góc nhìn 3D, phân công và đặt hạn xử lý.",
            "M4,7 L11,7 14,4 20,4 23,7 28,7 28,16 M4,7 L4,25 15,25 M19,15 A5,5 0 1 1 9,15 A5,5 0 1 1 19,15 M24,18 L24,28 M19,23 L29,23");
        Add<Issues>(review,"Vấn đề BCF","Tìm vấn đề, định vị cấu kiện IFC, phản hồi và cập nhật trạng thái.",
            "M5,4 L27,4 27,22 19,22 11,29 11,22 5,22 Z M16,9 L16,14 M16,18 L16,18.5");
        Add<Assistant>(review,"Trợ lý AI","Tra cứu hồ sơ bằng Codex CLI, Claude Code, Ollama hoặc từ khóa.",
            "M4,5 L28,5 28,23 16,23 9,29 9,23 4,23 Z M9,12 L23,12 M9,17 L18,17");
        return Result.Succeeded;
    }

    private static BitmapSource Icon(string path,int size) {
        var visual=new DrawingVisual();
        using(var dc=visual.RenderOpen()) {
            dc.PushTransform(new ScaleTransform(size/32d,size/32d));
            var pen=new Media.Pen(new SolidColorBrush(Media.Color.FromRgb(24,134,201)),2.3){LineJoin=PenLineJoin.Round};
            dc.DrawGeometry(null,pen,Media.Geometry.Parse(path));
            dc.Pop();
        }
        var image=new RenderTargetBitmap(size,size,96,96,PixelFormats.Pbgra32);
        image.Render(visual);
        image.Freeze();
        return image;
    }
    public Result OnShutdown(UIControlledApplication app) { Session.Disconnect();return Result.Succeeded; }
}

public abstract class Command : IExternalCommand {
    protected abstract void Run(Document doc);
    public Result Execute(ExternalCommandData data,ref string message,ElementSet elements) {
        try {
            var doc=data.Application.ActiveUIDocument?.Document;
            if(doc==null || doc.IsFamilyDocument)throw new ArgumentException("Mở một dự án Revit trước khi dùng NNI-CDE.");
            Run(doc);
            return Result.Succeeded;
        } catch(OperationCanceledException) {return Result.Cancelled;}
        catch(Exception ex) {
            var detail=ex is ArgumentException or InvalidDataException ? ex.Message :
                "Kiểm tra kết nối, quyền dự án và tệp nguồn. "+ex.GetType().Name;
            // Cancel the command after showing one readable diagnostic. Revit would
            // otherwise show a second generic failure dialog for the same error.
            try { Dialog.Error(detail); return Result.Cancelled; }
            catch { message=detail; return Result.Failed; }
        }
    }
}

[Transaction(TransactionMode.Manual)] public sealed class Connect:Command {protected override void Run(Document doc)=>Session.Connect();}
[Transaction(TransactionMode.Manual)] public sealed class Model:Command {protected override void Run(Document doc)=>Publish.Model(Session.Current(),doc,false);}
[Transaction(TransactionMode.Manual)] public sealed class Drawing:Command {protected override void Run(Document doc)=>Publish.Drawings(Session.Current(),doc);}
[Transaction(TransactionMode.Manual)] public sealed class Check:Command {protected override void Run(Document doc)=>Publish.Model(Session.Current(),doc,true);}
[Transaction(TransactionMode.Manual)] public sealed class Sync:Command {protected override void Run(Document doc)=>Workflows.Sync(Session.Current());}
[Transaction(TransactionMode.Manual)] public sealed class Submit:Command {protected override void Run(Document doc)=>Workflows.Submit(Session.Current());}
[Transaction(TransactionMode.Manual)] public sealed class Track:Command {protected override void Run(Document doc)=>Session.TrackReviews();}
[Transaction(TransactionMode.Manual)]
public sealed class CompareIfc:Command {
    protected override void Run(Document doc) =>
        Session.InProject("So sánh IFC",s=>s.Compare(keys=>IssueLocator.Show(doc,keys)));
}
[Transaction(TransactionMode.Manual)]
public sealed class Issues:Command {
    protected override void Run(Document doc) =>
        Session.InProject("Xem vấn đề",s=>IssueWorkflow.Run(s,keys=>IssueLocator.Show(doc,keys),keys=>IssueLocator.CheckClash(doc,keys)));
}
[Transaction(TransactionMode.Manual)] public sealed class CreateIssue:Command {protected override void Run(Document doc)=>IssueCapture.Run(doc);}
[Transaction(TransactionMode.Manual)] public sealed class Assistant:Command {protected override void Run(Document doc)=>Workflows.Assistant(Session.Current());}
