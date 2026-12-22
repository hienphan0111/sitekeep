using F=System.Windows.Forms;

namespace NniCde;

internal sealed class ModelDialog : Dialog {
    public readonly F.TextBox Code, Status, Revision;
    public readonly F.CheckBox Ifc, Rvt;
    public readonly F.CheckBox? Pdf, Dwg;

    public ModelDialog(string destination,string code,string status,string revision,bool checkOnly)
        :base(checkOnly ? "Kiểm tra ISO 19650" : "Xuất mô hình",destination,
              checkOnly ? "Kiểm tra" : "Kiểm tra trước khi gửi") {
        Code=Field("Mã hồ sơ · không kèm đuôi tệp",code);
        var choices=checkOnly ? Options("IFC4 · mô hình","RVT · bản đã lưu","PDF","DWG")
                              : Options("IFC4 · mô hình","RVT · bản đã lưu");
        Ifc=choices[0];
        Ifc.Checked=true;
        Rvt=choices[1];
        if(checkOnly) { Pdf=choices[2]; Dwg=choices[3]; }
        (Status,Revision)=Codes(status,revision);
        Label(checkOnly ? "Kiểm tra theo quy tắc của thư mục đang chọn. Không xuất hoặc gửi nội dung tệp." :
            "Lưu mô hình trước khi gửi RVT. Chỉ gửi bản cục bộ trên máy, không gửi trực tiếp tệp trung tâm, Revit Server hoặc mô hình đám mây.");
    }
}

internal sealed class DrawingDialog : Dialog {
    public readonly F.TextBox Status, Revision;
    public readonly F.CheckBox Pdf, Dwg;
    public readonly F.DataGridView Sheets;

    public DrawingDialog(string destination,string status,string revision)
        :base("Xuất bản vẽ",destination,"Kiểm tra trước khi gửi") {
        var choices=Options("PDF · mỗi tờ một tệp","DWG · gộp hình chiếu","Chọn tất cả");
        Pdf=choices[0];
        Pdf.Checked=true;
        Dwg=choices[1];
        var all=choices[2];
        Sheets=ListArea(new F.DataGridView {
            AllowUserToAddRows=false,AllowUserToDeleteRows=false,RowHeadersVisible=false,
            BackgroundColor=System.Drawing.Color.White,SelectionMode=F.DataGridViewSelectionMode.CellSelect,
            AutoSizeColumnsMode=F.DataGridViewAutoSizeColumnsMode.Fill
        },"Danh sách bản vẽ",7);
        Sheets.EnableHeadersVisualStyles=false;
        Sheets.ColumnHeadersDefaultCellStyle.BackColor=System.Drawing.Color.FromArgb(238,245,252);
        Sheets.ColumnHeadersDefaultCellStyle.ForeColor=ForeColor;
        Sheets.GridColor=System.Drawing.Color.FromArgb(193,208,222);
        Sheets.Columns.Add(new F.DataGridViewCheckBoxColumn{HeaderText="Gửi",FillWeight=24});
        Sheets.Columns.Add("sheet","Tờ bản vẽ");
        Sheets.Columns[1].ReadOnly=true;
        Sheets.Columns.Add("code","Mã hồ sơ · có thể sửa");
        foreach(F.DataGridViewColumn col in Sheets.Columns) col.SortMode=F.DataGridViewColumnSortMode.NotSortable;
        all.CheckedChanged+=(_,_)=>{
            Sheets.EndEdit();
            foreach(F.DataGridViewRow row in Sheets.Rows)row.Cells[0].Value=all.Checked;
        };
        (Status,Revision)=Codes(status,revision);
    }
}
