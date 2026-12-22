using System.Globalization;
using System.IO;
using System.Runtime.Serialization;

namespace NniCde;

internal enum ReviewFilter { All, MyTurn, Overdue, Running, Completed, Cancelled }

[DataContract]
internal sealed class ReviewStatus {
    [DataMember] public string? id { get; set; }
    [DataMember] public string? projectId { get; set; }
    [DataMember] public string? code { get; set; }
    [DataMember] public string? name { get; set; }
    [DataMember] public string? status { get; set; }
    [DataMember] public string? templateName { get; set; }
    [DataMember] public string? startedByName { get; set; }
    [DataMember] public string? stepName { get; set; }
    [DataMember] public string? stepDueAt { get; set; }
    [DataMember] public string? targetFolderPath { get; set; }
    [DataMember] public int number { get; set; }
    [DataMember] public int stepIndex { get; set; }
    [DataMember] public int stepCount { get; set; }
    [DataMember] public int fileCount { get; set; }
    [DataMember] public bool myTurn { get; set; }
    [DataMember] public bool overdue { get; set; }
    [DataMember] public Decision[]? files { get; set; }

    public string Id => Guid.TryParseExact(id,"D",out var value) && value!=Guid.Empty
        ? value.ToString("D") : throw new InvalidDataException("Mã phiếu không hợp lệ.");

    public Uri WebLink(Uri origin,string project) {
        if(!Guid.TryParseExact(projectId,"D",out var pid) || pid==Guid.Empty ||
            !pid.ToString("D").Equals(project,StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Phiếu không thuộc dự án đang chọn.");
        return new Uri(origin,$"/projects/{pid}/reviews/{Id}");
    }

    public string Title => $"#{number}  "+(string.IsNullOrWhiteSpace(code)?"":code+"  ·  ")+name;
    private string State => status switch {
        "running" => (myTurn?"Đến lượt tôi":"Đang duyệt")+(overdue?" · Quá hạn":""),
        "completed" => "Đã hoàn tất",
        "cancelled" => "Đã hủy",
        _ => "Chưa rõ trạng thái"
    };
    public override string ToString() => $"{State}   ·   {Title}";

    public bool Matches(string query,ReviewFilter filter) {
        bool included=filter switch {
            ReviewFilter.MyTurn => status=="running" && myTurn,
            ReviewFilter.Overdue => status=="running" && overdue,
            ReviewFilter.Running => status=="running",
            ReviewFilter.Completed => status=="completed",
            ReviewFilter.Cancelled => status=="cancelled",
            _ => true
        };
        return included && Title.IndexOf(query.Trim(),StringComparison.OrdinalIgnoreCase)>=0;
    }

    public string Summary {
        get {
            var text=$"{State}   ·   {fileCount} tệp";
            if(status!="running")return text;
            if(stepCount>0 && stepIndex>=0 && stepIndex<stepCount)
                text+=$"\nBước {stepIndex+1}/{stepCount}   ·   {stepName}";
            if(DateTimeOffset.TryParse(stepDueAt,CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal,out var due))
                text+=$"\nHạn xử lý   ·   {due.ToLocalTime():dd/MM/yyyy HH:mm}";
            return text;
        }
    }
}

[DataContract]
internal sealed class Decision {
    [DataMember] public string? fileName { get; set; }
    [DataMember] public string? finalStatus { get; set; }
    [DataMember] public string? finalLabel { get; set; }
    [DataMember] public string? copyError { get; set; }
    [DataMember] public string? copiedVersionId { get; set; }
    [DataMember] public int version { get; set; }

    private string Outcome => !string.IsNullOrWhiteSpace(finalLabel) ? finalLabel! : finalStatus switch {
        "approved" => "Đã duyệt",
        "approved_with_comments" => "Duyệt kèm ý kiến",
        "reviewed" => "Đã xem xét",
        "revise_resubmit" => "Sửa và trình lại",
        "rejected" => "Từ chối",
        _ => finalStatus ?? "Chưa có kết quả"
    };

    public override string ToString() => $"{fileName}   ·   V{version}   ·   {Outcome}"+
        (!string.IsNullOrEmpty(copyError)?"   ·   Lỗi sao chép":copiedVersionId!=null?"   ·   Đã sao chép":"");
}
