using F=System.Windows.Forms;

namespace NniCde;

internal sealed class SyncDialog : Dialog {
    public readonly F.ComboBox Files;
    public SyncDialog(string destination,Item[] files)
        :base("Đồng bộ phiên bản",destination,"So sánh tệp") {
        Files=Choice(files,"Tệp trên CDE");
        Label("Chỉ tải phiên bản mới khi nội dung thay đổi. Không ghi đè mô hình đang mở hoặc đồng bộ với Central.");
        var details=Label("");
        void ShowVersion() {
            var f=(Item)Files.SelectedItem!;
            details.Text=$"V{f.currentVersion}   ·   {f.latest?.revisionCode}   ·   {f.latest?.suitabilityCode}\nSHA-256   {f.latest?.sha256}";
        }
        ShowVersion();
        Files.SelectedIndexChanged+=(_,_)=>ShowVersion();
    }
}

internal sealed class RevisionDialog : Dialog {
    public readonly F.TextBox Status, Revision;
    public RevisionDialog(int version,string path,string status,string revision)
        :base($"Cập nhật V{version} → V{version+1}","Tệp nguồn · "+path,"Kiểm tra") {
        Label("Nội dung khác với phiên bản trên CDE. Kiểm tra chiều cập nhật và mã sửa đổi trước khi gửi.");
        (Status,Revision)=Codes(status,revision);
    }
}

internal sealed class ReviewDialog : Dialog {
    public readonly F.ComboBox Flow;
    public readonly F.TextBox Subject, Status;
    public readonly F.CheckedListBox Files;
    public readonly F.CheckBox Target;

    public ReviewFile[] Selection => Files.CheckedItems.Cast<ReviewFile>().ToArray();

    public ReviewDialog(string destination,Item[] flows,ReviewFile[] files,bool fromUpload=false)
        :base(fromUpload?"Trình duyệt ngay":"Gửi xét duyệt",destination,"Xem trước phiếu") {
        Flow=Choice(flows,"Quy trình");
        Subject=Field("Tên phiếu","");
        var caption=fromUpload ? "Phiên bản vừa gửi · Bỏ chọn tệp không cần duyệt" : "Tệp xét duyệt";
        if(files.Length>500)caption=fromUpload ? "Phiên bản vừa gửi · Chọn tối đa 500 tệp" : "Chọn tối đa 500 tệp";
        Files=ListArea(new F.CheckedListBox{CheckOnClick=true},caption);
        foreach(var file in files)Files.Items.Add(file,fromUpload && files.Length<=500);
        void ValidateSelection(int count) =>
            Next.Enabled=count is >0 and <=500 && !string.IsNullOrWhiteSpace(Subject.Text);
        Subject.TextChanged+=(_,_)=>ValidateSelection(Files.CheckedItems.Count);
        Files.ItemCheck+=(_,e)=>ValidateSelection(Files.CheckedItems.Count+
            (e.NewValue==F.CheckState.Checked?1:0)-(e.CurrentValue==F.CheckState.Checked?1:0));
        ValidateSelection(Files.CheckedItems.Count);
        Target=Options("Chọn thư mục nhận sau khi duyệt")[0];
        Status=Field("Mục đích sử dụng ở đích","");
        Status.Enabled=false;
        Target.CheckedChanged+=(_,_)=>Status.Enabled=Target.Checked;
    }
}

internal sealed class ReviewPreviewDialog : Dialog {
    public ReviewPreviewDialog(string destination,string subject,string flow,string target,ReviewFile[] chosen)
        :base("Xác nhận gửi xét duyệt",destination,"Gửi xét duyệt") {
        Label(flow+" · "+subject+"\nThư mục nhận · "+target);
        ListArea(new F.ListBox(),$"Phiên bản xét duyệt · {chosen.Length} tệp").Items.AddRange(chosen);
    }
}

internal sealed class AssistantDialog : Dialog {
    public readonly F.ComboBox Provider;
    public AssistantDialog(string project)
        :base("Trợ lý hồ sơ",project,"Mở trợ lý") {
        Provider=Choice(new[]{"Codex CLI · ChatGPT","Claude Code · Claude","Ollama · Trên máy","Từ khóa"},"Nguồn tra cứu");
        Label("Mở NNI-CDE trong trình duyệt và đăng nhập bằng tài khoản của bạn. Không tự động gửi mô hình hoặc khóa API.");
    }
}

internal sealed class PublishPreviewDialog : Dialog {
    public PublishPreviewDialog(string destination,string[] files,bool checkOnly,string[]? quality=null)
        :base($"Kiểm tra ISO 19650   /   {files.Length} tệp",destination,
            checkOnly?"Đóng":"Xác nhận gửi",singleAction:checkOnly) {
        ListArea(new F.ListBox(),"Danh sách tệp",9).Items.AddRange(files);
        if(quality!=null) {
            ListArea(new F.ListBox(),"Kiểm tra mô hình trước khi xuất",7).Items.AddRange(quality);
            Label("Đây là cảnh báo sơ bộ. Có thể hủy để sửa mô hình trước khi xuất. Điểm chính thức tính trên tệp IFC.");
        }
        Label(checkOnly ? "Đã kiểm tra tên theo cấu hình hiện có, trạng thái thư mục và mã phiên bản. Không tải lên." :
            "Kiểm tra máy chủ, thư mục và phiên bản trước khi gửi. Tệp trùng tên sẽ tạo phiên bản mới. Mỗi tệp được ghi riêng.");
    }
}

internal sealed class TrackingDialog : Dialog {
    public readonly F.ComboBox Filter;
    public readonly F.TextBox Query;
    public readonly F.ListBox Records;
    private readonly F.Label summary;
    private ReviewStatus[] records=[];
    public ReviewStatus? Selected => Records.SelectedItem as ReviewStatus;

    public TrackingDialog(string project) : base("Theo dõi phiếu",project,"Xem chi tiết") {
        ((F.Button)CancelButton!).Text="Đóng";
        Filter=Choice(new[]{"Tất cả","Đến lượt tôi","Quá hạn","Đang duyệt","Đã hoàn tất","Đã hủy"},"Trạng thái");
        Query=Field("Tìm theo số, mã hoặc tên phiếu","");
        Records=ListArea(new F.ListBox(),"Phiếu trong dự án",6);
        summary=Label("");
        Actions("Làm mới")[0].DialogResult=F.DialogResult.Retry;
        Records.SelectedIndexChanged+=(_,_)=>Describe();
        Records.DoubleClick+=(_,_)=>{if(Selected!=null)DialogResult=F.DialogResult.OK;};
        Filter.SelectedIndexChanged+=(_,_)=>Apply();
        Query.TextChanged+=(_,_)=>Apply();
        Describe();
    }

    public void UpdateRecords(ReviewStatus[] items) {
        records=items;
        Apply();
    }

    private void Apply() {
        var keep=Selected?.id;
        var matches=records.Where(r=>r.Matches(Query.Text,(ReviewFilter)Filter.SelectedIndex)).ToArray();
        Records.BeginUpdate();
        try {
            Records.Items.Clear();
            Records.Items.AddRange(matches);
            if(matches.Length>0)Records.SelectedIndex=Math.Max(0,Array.FindIndex(matches,r=>r.id==keep));
        } finally { Records.EndUpdate(); }
        Describe();
    }

    private void Describe() {
        Next.Enabled=Selected!=null;
        summary.Text=Selected?.Summary ?? (records.Length==0
            ? "Chưa có phiếu nào bạn được phép xem trong dự án."
            : "Không có phiếu phù hợp. Hãy đổi bộ lọc hoặc từ khóa.");
    }
}

internal sealed class DecisionDialog : Dialog {
    public DecisionDialog(string project,ReviewStatus review) : base("Chi tiết phiếu",project,"Mở phiếu trên web") {
        ((F.Button)CancelButton!).Text="Quay lại";
        Label(review.Title+"\n"+review.Summary);
        Label($"Quy trình   ·   {review.templateName}\nNgười gửi   ·   {review.startedByName??"—"}"+
            (string.IsNullOrEmpty(review.targetFolderPath)?"":"\nThư mục nhận   ·   "+review.targetFolderPath));
        ListArea(new F.ListBox(),"Kết quả theo phiên bản").Items.AddRange(review.files??[]);
        Label("Mở phiếu trên NNI-CDE để xem ý kiến và xử lý theo quyền của bạn.");
    }
}
