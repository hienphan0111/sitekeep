using NniCde;
using System.Drawing.Imaging;

// Render the actual Windows Forms controls without opening Revit or a network connection.
internal static class Program {
    const string Destination="127.0.0.1:18787  /  NNI • Thử Publisher  /  01-WIP (Đang thực hiện)  /  Đơn vị thiết kế / 03-Cơ điện";
    const string Code="DA01-TK-ZZ-01-M3-A-0001";

    [STAThread]
    static void Main(string[] args) {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        foreach(int dpi in new[]{96,120,144,168,192}) {
            foreach(var bounds in new[]{new Rectangle(0,0,2560,1440),new Rectangle(0,0,1280,720)}) {
                using var model=new ModelDialog(Destination,Code,"S0","P01.01",false);
                using var check=new ModelDialog(Destination+" / "+new string('M',110),Code,"S0","P01.01",true);
                using var drawing=new DrawingDialog(Destination,"S0","P01.01");
                drawing.Sheets.Rows.Add(false,"M000 · Trang bìa",Code);
                using var review=new Dialog("Gửi xét duyệt",Destination,"Xem trước phiếu");
                review.Label("Quy trình");
                review.Choice(new[]{"[RFI] Yêu cầu thông tin"},"Quy trình");
                review.Field("Tên phiếu","");
                review.ListArea(new CheckedListBox(),"Tệp xét duyệt");
                review.Options("Chọn thư mục nhận sau khi duyệt");
                review.Field("Mục đích sử dụng ở đích","");
                using var connect=new Dialog("Kết nối dự án","Dùng khóa API cá nhân của NNI-CDE. Khóa chỉ dùng trong phiên Revit này. Cần quyền ghi để tải lên hoặc tạo phiếu.","Kết nối mới");
                connect.Field("Máy chủ NNI-CDE · nhập đúng giao thức và cổng","http://127.0.0.1:8787");
                connect.Actions("Kiểm tra máy chủ");
                connect.Field("Khóa API cá nhân","").UseSystemPasswordChar=true;
                connect.Label("Đang kết nối · "+Destination);
                connect.Actions("Ngắt kết nối","Đổi thư mục");
                using var folder=new Dialog("Thư mục hồ sơ","Nhấp đúp để mở thư mục con.","Dùng thư mục này");
                var path=folder.Label(Destination);
                folder.ListArea(new ListBox(),"Thư mục con");
                folder.Actions("Lên một cấp");
                folder.Label("Có quyền tải lên · Quy tắc CDE sẽ được kiểm tra trước khi gửi.");
                using var sync=new Dialog("Đồng bộ phiên bản",Destination,"So sánh tệp");
                sync.Choice(new[]{Code+".rvt"},"Tệp trên CDE");
                sync.Label("V2 · P01.01 · S0\nSHA-256   "+new string('9',64));
                using var assistant=new Dialog("Trợ lý hồ sơ",Destination,"Mở trợ lý");
                assistant.Choice(new[]{"Codex CLI · ChatGPT","Claude Code · Claude"},"Nguồn tra cứu");
                using var preview=new Dialog("Kiểm tra ISO 19650   /   2 tệp",Destination+"\nS0  ·  P01.01","Xác nhận gửi");
                preview.ListArea(new ListBox(),"Phiên bản").Items.AddRange(new[]{Code+".ifc",Code+".rvt"});
                preview.Label("Kiểm tra máy chủ, thư mục và phiên bản trước khi gửi.");
                foreach(var form in new Dialog[]{model,check,drawing,review,connect,folder,sync,assistant,preview}) {
                    form.Opacity=0;
                    form.Show();
                    form.Fit(bounds,dpi);
                    if(form==folder) path.Text+=" / "+new string('X',120);
                    if(form==folder) form.Fit(bounds,dpi);
                    if(args.Length==1 && dpi==144 && bounds.Width==2560 && (form==model || form==drawing || form==review || form==check || form==connect)) Render(form,args[0],form==model?"model":form==drawing?"drawing":form==review?"review":form==check?"check":"connect");
                    if(!bounds.Contains(form.Bounds)) throw new Exception("Form outside working area "+form.Bounds);
                    Inspect(form);
                    var viewport=form.Controls.OfType<Panel>().Single(panel=>panel.AutoScroll);
                    if(viewport.HorizontalScroll.Visible) throw new Exception("Unexpected horizontal scroll");
                    if(viewport.Controls[0].Height>viewport.Height && !viewport.VerticalScroll.Visible)
                        throw new Exception("Scroll needed for small screens");
                }
                if(!model.Ifc.Checked || model.Rvt.Checked || model.Pdf!=null || check.Pdf==null || !drawing.Pdf.Checked)
                    throw new Exception("Unexpected format defaults.");
                Console.WriteLine($"{dpi} DPI / {bounds.Size} · model {model.ClientSize} · action {model.Next.Width} / preferred {model.Next.PreferredSize.Width}");
            }
        }
    }
    static void Inspect(Control parent) {
        var children=parent.Controls.Cast<Control>().ToList();
        for(int i=0;i<children.Count;i++) {
            var c=children[i];
            if(c is not Panel && !parent.ClientRectangle.Contains(c.Bounds))
                throw new Exception($"Outside parent {c.Text} {c.Bounds} / {parent.ClientRectangle}");
            if(c is ButtonBase && c.PreferredSize.Width>c.Width)
                throw new Exception($"Clipped button {c.Text} {c.Width} / {c.PreferredSize.Width}");
            if(c is Label l && l.GetPreferredSize(new Size(l.Width,0)).Height>l.Height)
                throw new Exception("Clipped label "+l.Text);
            if(children.Skip(i+1).Any(other=>other.Bounds.IntersectsWith(c.Bounds)))
                throw new Exception($"Overlap {c.Text} {c.Bounds}");
            if(c is Panel) Inspect(c);
        }
    }
    static void Render(Dialog form,string dir,string id) {
        using var bitmap=new Bitmap(form.ClientSize.Width,form.ClientSize.Height);
        foreach(Control c in form.Controls) c.DrawToBitmap(bitmap,c.Bounds);
        bitmap.Save(Path.Combine(dir,"nni-ui-"+id+".png"),ImageFormat.Png);
    }
}
