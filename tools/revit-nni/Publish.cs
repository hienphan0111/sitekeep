using System.IO;
using System.Security.Cryptography;
using Autodesk.Revit.DB;
using F=System.Windows.Forms;

namespace NniCde;

internal sealed class Output {
    public readonly string Name;
    public readonly ElementId? Sheet;
    public readonly string? Local;
    public string Expected="new";
    public string? Prepared;
    public Output(string name,ElementId? sheet=null,string? local=null) { Name=name;Sheet=sheet;Local=local; }
}

internal static class Publish {
    private static F.CheckBox Option(Dialog form,string text,int x,int y,bool selected=false)=>
        form.Add(new F.CheckBox {Text=text,Checked=selected},x,y,205,32);

    public static void Model(Session s,Document doc,bool checkOnly) {
        using var form=new Dialog(checkOnly ? "Kiểm tra ISO 19650" : "Xuất mô hình",s.Destination,
            checkOnly ? "Kiểm tra" : "Kiểm tra trước khi gửi",418);
        var code=form.Field("Mã hồ sơ · không kèm đuôi tệp",Path.GetFileNameWithoutExtension(doc.Title),20,98,650);
        var ifc=Option(form,"IFC4 · mô hình",20,160,true);
        var rvt=Option(form,"RVT · bản đã lưu",238,160);
        var pdf=Option(form,"PDF",448,160);
        var dwg=Option(form,"DWG",550,160);
        pdf.Visible=dwg.Visible=checkOnly;
        var status=form.Field("Mục đích sử dụng (Suitability)",s.Status,20,206,300);
        var rev=form.Field("Lần sửa đổi (Revision)",s.Revision,340,206,330);
        form.Label(checkOnly ? "Kiểm tra theo quy tắc của thư mục đang chọn. Không xuất hoặc gửi nội dung tệp." :
            "RVT gồm toàn bộ tệp trên đĩa. Hãy lưu trước. Không dùng trực tiếp tệp trung tâm, Revit Server hoặc mô hình đám mây.",20,278,650,66);
        form.Ask();
        var outputs=new List<Output>();
        if(ifc.Checked)outputs.Add(new Output(Plan.Name(code.Text,"ifc")));
        if(rvt.Checked) {
            if(!checkOnly) {
                if(doc.IsModified || doc.IsModelInCloud || !File.Exists(doc.PathName) ||
                    !string.Equals(Path.GetExtension(doc.PathName),".rvt",StringComparison.OrdinalIgnoreCase))
                    throw new ArgumentException("Hãy lưu mô hình thành tệp RVT cục bộ trước khi xuất.");
                if(doc.IsWorkshared && !BasicFileInfo.Extract(doc.PathName).IsLocal)
                    throw new ArgumentException("Chỉ gửi bản RVT cục bộ. Không gửi trực tiếp mô hình trung tâm.");
            }
            outputs.Add(new Output(Plan.Name(code.Text,"rvt"),local:doc.PathName));
        }
        if(checkOnly && pdf.Checked)outputs.Add(new Output(Plan.Name(code.Text,"pdf")));
        if(checkOnly && dwg.Checked)outputs.Add(new Output(Plan.Name(code.Text,"dwg")));
        Run(s,doc,outputs,new Codes(status.Text,rev.Text),checkOnly);
    }

    public static void Drawings(Session s,Document doc) {
        var sheets=new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>()
            .Where(v=>!v.IsPlaceholder && v.CanBePrinted).OrderBy(v=>v.SheetNumber).ToArray();
        if(sheets.Length==0)throw new InvalidDataException("Không có tờ bản vẽ in được.");
        using var form=new Dialog("Xuất bản vẽ",s.Destination,"Kiểm tra trước khi gửi",636);
        var pdf=Option(form,"PDF · mỗi tờ một tệp",20,90,true);
        var dwg=Option(form,"DWG · gộp view",236,90);
        var all=Option(form,"Chọn tất cả",478,90);
        var grid=form.Add(new F.DataGridView{AllowUserToAddRows=false,AllowUserToDeleteRows=false,
            RowHeadersVisible=false,BackgroundColor=System.Drawing.Color.White,SelectionMode=F.DataGridViewSelectionMode.CellSelect,
            AutoSizeColumnsMode=F.DataGridViewAutoSizeColumnsMode.Fill},20,135,650,330);
        grid.Columns.Add(new F.DataGridViewCheckBoxColumn{HeaderText="Gửi",FillWeight=20});
        grid.Columns.Add("sheet","Tờ bản vẽ");
        grid.Columns[1].ReadOnly=true;
        grid.Columns.Add("code","Mã hồ sơ · có thể sửa");
        foreach(F.DataGridViewColumn col in grid.Columns)col.SortMode=F.DataGridViewColumnSortMode.NotSortable;
        foreach(var sh in sheets)grid.Rows.Add(false,sh.SheetNumber+" · "+sh.Name,sh.SheetNumber);
        all.CheckedChanged+=(_,_)=>{grid.EndEdit();foreach(F.DataGridViewRow row in grid.Rows)row.Cells[0].Value=all.Checked;};
        var status=form.Field("Mục đích sử dụng",s.Status,20,480,300);
        var rev=form.Field("Lần sửa đổi",s.Revision,340,480,330);
        form.Ask();
        grid.EndEdit();
        var outputs=new List<Output>();
        foreach(F.DataGridViewRow row in grid.Rows) {
            if(!Equals(row.Cells[0].Value,true))continue;
            var code=row.Cells[2].Value?.ToString()??"";
            if(pdf.Checked)outputs.Add(new Output(Plan.Name(code,"pdf"),sheets[row.Index].Id));
            if(dwg.Checked)outputs.Add(new Output(Plan.Name(code,"dwg"),sheets[row.Index].Id));
        }
        Run(s,doc,outputs,new Codes(status.Text,rev.Text),false);
    }

    private static string Prepare(Document? doc,Output item,string dir) {
        var path=Path.Combine(dir,item.Name);
        if(item.Local!=null) {
            using var source=new FileStream(item.Local,FileMode.Open,FileAccess.Read,FileShare.Read);
            using var copy=File.Create(path);
            source.CopyTo(copy);
            return path;
        }
        var stem=Path.GetFileNameWithoutExtension(item.Name);
        var ext=Path.GetExtension(item.Name);
        bool ok;
        if(ext==".ifc") {
            if(doc!.IsReadOnly)throw new InvalidDataException("Không thể xuất IFC khi dự án đang ở chế độ chỉ đọc.");
            using var tx=new Transaction(doc,"NNI-CDE · IFC4");
            if(tx.Start()!=TransactionStatus.Started)throw new InvalidDataException("Không mở được giao dịch IFC.");
            using var options=new IFCExportOptions {FileVersion=IFCVersion.IFC4};
            ok=doc.Export(dir,item.Name,options);
            if(tx.RollBack()!=TransactionStatus.RolledBack)throw new InvalidDataException("Không kết thúc được giao dịch IFC.");
        } else if(ext==".pdf") {
            using var options=new PDFExportOptions{Combine=true,FileName=stem};
            ok=doc!.Export(dir,new List<ElementId>{item.Sheet!},options);
        } else {
            using var options=new DWGExportOptions{MergedViews=true};
            ok=doc!.Export(dir,stem,new List<ElementId>{item.Sheet!},options);
        }
        var matches=Directory.GetFiles(dir,"*"+ext);
        if(!ok || matches.Length!=1 || new FileInfo(matches[0]).Length==0)
            throw new InvalidDataException("Không tạo được một tệp hợp lệ cho "+item.Name);
        if(ext==".dwg" && Directory.EnumerateFiles(dir,"*",SearchOption.AllDirectories)
            .Any(f=>!f.Equals(matches[0],StringComparison.OrdinalIgnoreCase) && !f.EndsWith(".log",StringComparison.OrdinalIgnoreCase)))
            throw new InvalidDataException("DWG có tệp phụ. Hãy kiểm tra liên kết, ảnh và tài nguyên trước khi gửi "+item.Name);
        return matches[0];
    }

    public static void Run(Session s,Document? doc,List<Output> items,Codes codes,bool checkOnly,Item? pinned=null) {
        var names=items.Select(i=>i.Name).ToArray();
        if(names.Length is 0 or >1000 || names.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=names.Length)
            throw new ArgumentException("Chọn từ 1 đến 1.000 tệp và kiểm tra mã trùng.");
        var data=s.Api<Item>("/naming/validate",new Validation{folderId=s.Folder.Id,names=names,codes=codes});
        Plan.Check(data,names);
        var files=s.Listing().files??throw new InvalidDataException("Không đọc được danh sách phiên bản.");
        var lines=new List<string>();
        foreach(var item in items) {
            item.Expected=Plan.Expected(files,item.Name);
            if(pinned!=null && pinned.latest!.Id!=item.Expected)throw new InvalidDataException("CDE đã thay đổi. Mở lại Đồng bộ.");
            var existing=files.FirstOrDefault(f=>f.name==item.Name);
            lines.Add(item.Name+(existing==null ? "   ·   Tạo mới" : $"   ·   V{existing.currentVersion} → V{existing.currentVersion+1}"));
        }
        var state=data.preflight!.state??"—";
        var standard=data.standard??"Chưa cấu hình quy tắc đặt tên";
        var info=$"{s.Destination}\n{standard}   ·   {state}   ·   {codes.suitabilityCode}   ·   {codes.revisionCode}";
        s.Status=codes.suitabilityCode;
        s.Revision=codes.revisionCode;
        using var preview=new Dialog($"Kiểm tra ISO 19650   /   {items.Count} tệp",info,checkOnly?"Đóng":"Xác nhận gửi",484);
        preview.Add(new F.ListBox{HorizontalScrollbar=true},20,104,650,235).Items.AddRange(lines.ToArray());
        preview.Label(checkOnly ? "Đã kiểm tra tên theo cấu hình hiện có, trạng thái thư mục và mã phiên bản. Không tải lên." :
            "Đọc kỹ máy chủ, thư mục và phiên bản trước khi gửi. Tệp trùng tên sẽ tạo phiên bản mới. Mỗi tệp được ghi riêng.",20,348,650,72);
        preview.Ask();
        if(checkOnly)return;
        var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"nni-publish-"+Guid.NewGuid().ToString("N")));
        var completed=new List<string>();
        bool sending=false;
        string current="";
        try {
            foreach(var item in items) {
                current=item.Name;
                var sub=dir.CreateSubdirectory(Guid.NewGuid().ToString("N"));
                item.Prepared=Prepare(doc,item,sub.FullName);
                if(new FileInfo(item.Prepared).Length==0)throw new InvalidDataException("Tệp trống.");
            }
            sending=true;
            foreach(var item in items) {
                current=item.Name;
                if(pinned?.latest?.sha256!=null && Digest(item.Prepared!)==pinned.latest.sha256.ToLowerInvariant())
                    throw new InvalidDataException("Nội dung trùng phiên bản hiện tại. Không tạo phiên bản mới.");
                var v=s.Upload(item.Prepared!,item.Name,codes,item.Expected);
                completed.Add(item.Name+"  ·  V"+v);
            }
        } catch(Exception ex) {
            var detail=ex is InvalidDataException or ArgumentException ? ex.Message :
                ex is IOException ? "Kiểm tra dung lượng, quyền đọc và tệp đang bị khóa." :
                sending ? "Kết nối bị ngắt. Kiểm tra phiên bản trước khi gửi lại." : "Kiểm tra bộ xuất, tờ bản vẽ và mô hình trong Revit.";
            throw new InvalidDataException($"Dừng tại {current}. CDE đã xác nhận {completed.Count}/{items.Count} tệp.\n{detail}\n"+string.Join("\n",completed.Take(12)));
        } finally {
            try {dir.Delete(true);}
            catch(Exception e) when(e is IOException or UnauthorizedAccessException){Dialog.Tell("Cần dọn thư mục tạm: "+dir.FullName);}
        }
        Dialog.Tell($"Đã gửi {completed.Count} tệp tới {s.Destination}\n"+string.Join("\n",completed.Take(15))+
            (completed.Count>15?"\nXem toàn bộ kết quả trong Hồ sơ.":""));
    }

    public static string Digest(string path) {
        using var hash=SHA256.Create();
        using var stream=File.OpenRead(path);
        return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
}
