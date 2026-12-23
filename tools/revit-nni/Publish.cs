using System.IO;
using Autodesk.Revit.DB;
using F=System.Windows.Forms;

namespace NniCde;

internal sealed class Output {
    public readonly string Name;
    public readonly ElementId? Sheet;
    public readonly string? Local, ComparedDigest;
    public string Expected="new";
    public string? Prepared;
    public Output(string name,ElementId? sheet=null,string? local=null,string? comparedDigest=null) {
        Name=name; Sheet=sheet; Local=local; ComparedDigest=comparedDigest;
    }
}

internal static class Publish {
    internal static void RequireLocalRvt(string path) {
        using var info=BasicFileInfo.Extract(path);
        if(info.IsWorkshared && (info.IsCentral || !info.IsLocal))
            throw new ArgumentException("Chỉ gửi bản RVT cục bộ. Không gửi trực tiếp mô hình trung tâm.");
    }

    public static void Model(Session s,Document doc,bool checkOnly) {
        using var form=new ModelDialog(s.Destination,Path.GetFileNameWithoutExtension(doc.Title),s.Status,s.Revision,checkOnly);
        form.Ask();
        var code=form.Code;
        var status=form.Status;
        var rev=form.Revision;
        var outputs=new List<Output>();
        if(form.Ifc.Checked)outputs.Add(new Output(Plan.Name(code.Text,"ifc")));
        if(form.Rvt.Checked) {
            if(!checkOnly) {
                if(doc.IsModified || doc.IsModelInCloud || !File.Exists(doc.PathName) ||
                    !string.Equals(Path.GetExtension(doc.PathName),".rvt",StringComparison.OrdinalIgnoreCase))
                    throw new ArgumentException("Hãy lưu mô hình thành tệp RVT cục bộ trước khi xuất.");
                if(doc.IsWorkshared)RequireLocalRvt(doc.PathName);
            }
            outputs.Add(new Output(Plan.Name(code.Text,"rvt"),local:doc.PathName));
        }
        if(form.Pdf?.Checked==true)outputs.Add(new Output(Plan.Name(code.Text,"pdf")));
        if(form.Dwg?.Checked==true)outputs.Add(new Output(Plan.Name(code.Text,"dwg")));
        Run(s,doc,outputs,new Codes(status.Text,rev.Text),checkOnly);
    }

    public static void Drawings(Session s,Document doc) {
        var sheets=new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>()
            .Where(v=>!v.IsPlaceholder && v.CanBePrinted).OrderBy(v=>v.SheetNumber).ToArray();
        if(sheets.Length==0)throw new InvalidDataException("Không có tờ bản vẽ in được.");
        using var form=new DrawingDialog(s.Destination,s.Status,s.Revision);
        var grid=form.Sheets;
        var pdf=form.Pdf;
        var dwg=form.Dwg;
        var status=form.Status;
        var rev=form.Revision;
        foreach(var sh in sheets)grid.Rows.Add(false,sh.SheetNumber+" · "+sh.Name,sh.SheetNumber);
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
            SavedFile.CopyVerified(item.Local,path,item.ComparedDigest);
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
        var quality=doc!=null && names.Any(n=>n.EndsWith(".ifc",StringComparison.OrdinalIgnoreCase) ||
            n.EndsWith(".rvt",StringComparison.OrdinalIgnoreCase)) ? ModelReadiness.Inspect(doc,data.preflight.quality) : null;
        using var preview=new PublishPreviewDialog(info,lines.ToArray(),checkOnly,quality);
        preview.Ask();
        if(checkOnly)return;
        var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"nni-publish-"+Guid.NewGuid().ToString("N")));
        var completed=new List<ReviewFile>();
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
                if(pinned?.latest?.sha256!=null && SavedFile.Digest(item.Prepared!)==pinned.latest.sha256.ToLowerInvariant())
                    throw new InvalidDataException("Nội dung trùng phiên bản hiện tại. Không tạo phiên bản mới.");
                completed.Add(s.Upload(item.Prepared!,item.Name,codes,item.Expected));
            }
        } catch(Exception ex) {
            var detail=ex is OperationCanceledException ?
                "Đã hủy yêu cầu. Kiểm tra các phiên bản trên CDE trước khi gửi lại." :
                ex is InvalidDataException or ArgumentException ? ex.Message :
                ex is IOException ? "Kiểm tra dung lượng, quyền đọc và tệp đang bị khóa." :
                sending ? "Kết nối bị ngắt. Kiểm tra phiên bản trước khi gửi lại." : "Kiểm tra bộ xuất, tờ bản vẽ và mô hình trong Revit.";
            throw new InvalidDataException($"Dừng tại {current}. CDE đã xác nhận {completed.Count}/{items.Count} tệp.\n{detail}\n"+string.Join("\n",completed.Take(12)));
        } finally {
            try {dir.Delete(true);}
            catch(Exception e) when(e is IOException or UnauthorizedAccessException){Dialog.Error("Cần dọn thư mục tạm · "+dir.FullName);}
        }
        var batch=completed.ToArray();
        using var receipt=new ReceiptDialog(s.Destination,batch);
        if(receipt.ShowDialog()!=F.DialogResult.OK || !ReviewFile.Confirmed(batch))return;
        try {
            Workflows.SubmitUploaded(s,batch);
        } catch(OperationCanceledException) {
            // The upload succeeded. Cancelling the optional review leaves it intact.
        } catch(Exception ex) {
            var detail=ex is InvalidDataException or ArgumentException ? ex.Message : "Kiểm tra kết nối và quyền xét duyệt.";
            Dialog.Error($"Đã lưu {batch.Length} tệp trên CDE. Không cần tải lại.\n{detail}");
        }
    }
}
