using System.Drawing;
using F=System.Windows.Forms;

namespace NniCde;

internal sealed class ServerConfirmationDialog : Dialog {
    public ServerConfirmationDialog(string address)
        :base("Xác nhận máy chủ",address,"Kết nối") {
        Label("Chỉ gửi khóa API cá nhân nếu bạn nhận ra và tin cậy máy chủ này.");
        // An accidental Enter must never authorize a connection.
        ActiveControl=(F.Control)CancelButton!;
    }
}

internal sealed class NoticeDialog : Dialog {
    public NoticeDialog(string text,bool error)
        :base(error?"Không thể hoàn tất thao tác":"Thông báo",text,"Đóng",singleAction:true) {
        if(error) {
            Subtitle.BackColor=Color.FromArgb(255,241,238);
            Subtitle.ForeColor=Color.FromArgb(142,42,25);
        }
    }
}

internal sealed class ReceiptDialog : Dialog {
    public ReceiptDialog(string destination,ReviewFile[] files)
        :base($"Đã gửi {files.Length} tệp",destination,"Trình duyệt ngay") {
        ListArea(new F.ListBox(),"Phiên bản đã nhận",9).Items.AddRange(files);
        Next.Enabled=ReviewFile.Confirmed(files);
        Label(Next.Enabled
            ? "Bạn có thể lập phiếu cho các phiên bản trên. Phiếu chỉ được gửi sau khi bạn xác nhận."
            : "Thiếu hoặc trùng mã phiên bản. Hãy kiểm tra hồ sơ trên CDE và cập nhật máy chủ trước lần xuất tiếp theo.");
        var close=(F.Button)CancelButton!;
        close.Text="Đóng";
        ActiveControl=close;
    }
}

internal sealed class ProgressDialog : Dialog {
    public ProgressDialog(string title,string? file=null)
        :base(title,file??"Vui lòng chờ trong khi xử lý yêu cầu.","Hủy",singleAction:true) {
        Next.DialogResult=F.DialogResult.Cancel;
        ProgressBar();
    }

    // Wait until the operation has stopped before disposing its files or client.
    // Only network and file I/O are asynchronous. Revit API work stays in Execute.
    public T Run<T>(Func<CancellationToken,Task<T>> operation) {
        using var cancel=new CancellationTokenSource();
        Exception? error=null;
        T result=default!;
        bool done=false;
        FormClosing+=(_,e)=>{
            if(done) return;
            e.Cancel=true;
            if(cancel.IsCancellationRequested) return;
            Next.Enabled=false;
            Subtitle.Text="Đang dừng thao tác. Vui lòng chờ…";
            cancel.Cancel();
        };
        Shown+=async (_,_)=>{
            try { result=await operation(cancel.Token); }
            catch(Exception ex) { error=ex; }
            finally { done=true; Close(); }
        };
        ShowDialog();
        if(error!=null) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw();
        if(!done) throw new OperationCanceledException();
        return result;
    }
}
