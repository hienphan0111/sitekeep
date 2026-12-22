using F = System.Windows.Forms;

namespace NniCde;

internal sealed class CompareSourceDialog : Dialog {
    public readonly F.ComboBox From,To;
    public ComparePair Pair=>new((CompareRevision)From.SelectedItem!,(CompareRevision)To.SelectedItem!);

    public CompareSourceDialog(string project,CompareSource[] sources) : base("So sánh IFC",project,"So sánh") {
        var files=Choice(sources,"Tệp IFC có ít nhất hai phiên bản");
        To=Choice([],"Phiên bản mới");
        From=Choice([],"So với phiên bản cũ");
        Actions("Làm mới danh sách")[0].DialogResult=F.DialogResult.Retry;
        void PickFile() {
            To.Items.Clear();
            var versions=((CompareSource)files.SelectedItem!).Versions;
            To.Items.AddRange(versions.Take(versions.Length-1).ToArray());
            To.SelectedIndex=0;
        }
        files.SelectedIndexChanged+=(_,_)=>PickFile();
        To.SelectedIndexChanged+=(_,_)=>{
            From.Items.Clear();
            if(To.SelectedItem is not CompareRevision newer)return;
            var versions=((CompareSource)files.SelectedItem!).Versions;
            From.Items.AddRange(versions.Where(v=>v.version<newer.version).ToArray());
            From.SelectedIndex=0;
        };
        PickFile();
    }
}

internal sealed class CompareChangesDialog : Dialog {
    private const int PageSize=200;
    public readonly F.ComboBox Filter;
    public readonly F.TextBox Query;
    public readonly F.ListBox Entries;
    public readonly F.Label Info;
    private CompareChange[] Selected=>Entries.SelectedItems.Cast<CompareChange>().ToArray();
    public HashSet<(string Key,string? Instance)> Targets=>CompareChange.Targets(Selected);

    public CompareChangesDialog(ComparePair pair,CompareChange[] rows) : base("Thay đổi IFC",
        $"{pair.To.fileName}   ·   V{pair.From.version} → V{pair.To.version}\n"+
        $"Thêm mới {rows.Count(r=>r.kind=="added")}   ·   Chỉnh sửa {rows.Count(r=>r.kind=="changed")}   ·   Đã xóa {rows.Count(r=>r.Removed)}",
        "Định vị trong Revit") {
        ((F.Button)CancelButton!).Text="Đóng";
        Filter=Choice(["Tất cả","Thêm mới","Chỉnh sửa","Đã xóa","Hình học","Vị trí","Thuộc tính","Không thể định vị"],"Loại thay đổi");
        Query=Field("Tìm theo tên, loại IFC, tầng, bộ môn hoặc GlobalId","");
        Entries=ListArea(new F.ListBox{SelectionMode=F.SelectionMode.MultiExtended},"Cấu kiện · Giữ Ctrl hoặc Shift để chọn nhiều dòng",6);
        var status=Label("");
        Info=Label("");
        var actions=rows.Length>PageSize ? Actions("Chọn phiên bản","Trang trước","Trang sau") : Actions("Chọn phiên bản");
        actions[0].DialogResult=F.DialogResult.Retry;
        var filtered=rows;
        int page=0;
        bool loading=false;
        void ShowSelection() {
            if(loading)return;
            var selected=Selected;
            Next.Enabled=CompareChange.Targets(selected).Count>0;
            if(selected.Length==0) {
                Info.Text=rows.Length==0 ? "Không ghi nhận khác biệt giữa hai phiên bản." :
                    filtered.Length==0 ? "Không tìm thấy cấu kiện phù hợp." : "Chọn cấu kiện cần định vị.";
                return;
            }
            string description=selected.Length==1 ? selected[0].Details : $"Đã chọn {selected.Length} cấu kiện";
            string hint=selected.Any(r=>!r.Locatable) ? "Bỏ chọn các dòng có GlobalId trùng, thiếu hoặc không hợp lệ." :
                !Next.Enabled ? "Chọn riêng các cấu kiện đã xóa để tìm trong mô hình cũ." :
                selected[0].Removed ? $"Mở mô hình RVT đã xuất V{pair.From.version} để tìm cấu kiện đã xóa." :
                $"Dùng mô hình RVT đã xuất V{pair.To.version} để định vị chính xác.";
            Info.Text=description.Length>0 ? description+"\n"+hint : hint;
        }
        void DisplayPage() {
            loading=true;
            Entries.BeginUpdate();
            try {
                Entries.Items.Clear();
                Entries.Items.AddRange(filtered.Skip(page*PageSize).Take(PageSize).ToArray());
                if(Entries.Items.Count>0)Entries.SelectedIndex=0;
            } finally {
                Entries.EndUpdate();
                loading=false;
            }
            if(actions.Length>1) {
                actions[1].Enabled=page>0;
                actions[2].Enabled=(page+1)*PageSize<filtered.Length;
            }
            int end=page*PageSize+Entries.Items.Count;
            status.Text=filtered.Length>PageSize ? $"Dòng {page*PageSize+1}–{end} trong {filtered.Length} kết quả" : $"{filtered.Length} kết quả";
            ShowSelection();
        }
        void RefreshRows() {
            string query=Query.Text.Trim();
            int filter=Filter.SelectedIndex;
            filtered=rows.Where(r=>r.Matches(query,filter)).ToArray();
            page=0;
            DisplayPage();
        }
        if(actions.Length>1) {
            actions[1].Click+=(_,_)=>{page--;DisplayPage();};
            actions[2].Click+=(_,_)=>{page++;DisplayPage();};
        }
        Filter.SelectedIndexChanged+=(_,_)=>RefreshRows();
        Query.TextChanged+=(_,_)=>RefreshRows();
        Entries.SelectedIndexChanged+=(_,_)=>ShowSelection();
        DisplayPage();
    }
}
