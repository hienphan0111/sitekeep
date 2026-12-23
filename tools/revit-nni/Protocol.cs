using System.IO;
using System.Security.Cryptography;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Text.RegularExpressions;

namespace NniCde;

// Revit retains write access to the saved RVT. Read through that handle sharing
// policy, then compare the private copy with a second read before any upload.
internal static class SavedFile {
    private static FileStream Open(string path) =>
        new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);

    private static string Hash(Stream stream) {
        using var sha = SHA256.Create();
        return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }

    public static string Digest(string path) {
        using var file = Open(path);
        return Hash(file);
    }

    public static void CopyVerified(string path, string destination, string? compared = null) {
        using var source = Open(path);
        var modified = File.GetLastWriteTimeUtc(path);
        var length = source.Length;
        using var copy = new FileStream(destination, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None);
        source.CopyTo(copy);
        copy.Position = 0;
        source.Position = 0;
        var digest = Hash(copy);
        if (compared != null && digest != compared)
            throw new InvalidDataException("Tệp trên máy đã thay đổi sau khi so sánh. Hãy chọn lại tệp và xác nhận phiên bản mới.");
        if (length == 0 || copy.Length != length || digest != Hash(source) ||
            source.Length != length || File.GetLastWriteTimeUtc(path) != modified)
            throw new InvalidDataException("Tệp trống hoặc đã thay đổi khi tạo bản sao. Hãy lưu xong rồi thử lại.");
    }
}

// Small projections of the REST responses. Use the platform serializer on both CLR generations.
[DataContract]
internal sealed class ServerInfo {
    [DataMember] public string? product { get; set; }
}

[DataContract]
internal sealed class NativeRules {
    [DataMember] public int minimum { get; set; }
    [DataMember] public double toleranceMm { get; set; }
    [DataMember] public double[]? elevations { get; set; }
    [DataMember] public string[]? grids { get; set; }
    [DataMember] public string[]? requirements { get; set; }
    [DataMember] public bool classification { get; set; }

    public IEnumerable<string> CheckReferences(string[] names,double[] metres) {
        foreach(var tag in grids??[])
            if(!names.Contains(tag,StringComparer.Ordinal))yield return "Thiếu trục theo BEP · "+tag;
        foreach(var h in elevations??[])
            if(!metres.Any(v=>Math.Abs(h-v)<=toleranceMm/1000.0+1e-9))
                yield return $"Không có cao độ dự án trong dung sai · {h:0.###} m";
    }

    // A named Revit parameter is only an indication. The IFC exporter can remap both class and property.
    public IEnumerable<string> Fields(string ifcClass) {
        foreach(var rule in requirements??[]) {
            var sep=rule.IndexOf(':');
            var dot=rule.IndexOf('.');
            if(sep<1 || dot<=sep+1 || dot==rule.Length-1)continue;
            var scope=rule.Substring(0,sep);
            if(scope=="*" || scope.Equals(ifcClass,StringComparison.OrdinalIgnoreCase))
                yield return rule.Substring(dot+1);
        }
    }
}

[DataContract]
internal sealed class Item {
    [DataMember] public NativeRules? quality { get; set; }
    [DataMember] public string? id { get; set; }
    [DataMember] public string? name { get; set; }
    [DataMember] public string? rootFolderId { get; set; }
    [DataMember] public string? state { get; set; }
    [DataMember] public string? code { get; set; }
    [DataMember] public string? standard { get; set; }
    [DataMember] public string? versionId { get; set; }
    [DataMember] public string? fileVersionId { get; set; }
    [DataMember] public string? sha256 { get; set; }
    [DataMember] public string? revisionCode { get; set; }
    [DataMember] public string? suitabilityCode { get; set; }
    [DataMember] public string? message { get; set; }
    [DataMember] public string? error { get; set; }
    [DataMember] public string? targetFolderPath { get; set; }
    [DataMember] public int currentVersion { get; set; }
    [DataMember] public int version { get; set; }
    [DataMember] public bool ok { get; set; }
    [DataMember] public bool canUpload { get; set; }
    [DataMember] public Item? latest { get; set; }
    [DataMember] public Item? folder { get; set; }
    [DataMember] public Item? preflight { get; set; }
    [DataMember] public Item[]? folders { get; set; }
    [DataMember] public Item[]? files { get; set; }
    [DataMember] public Item[]? results { get; set; }
    [DataMember] public string[]? errors { get; set; }
    [DataMember] public string[]? problems { get; set; }
    public override string ToString() => (code == null ? "" : code + " · ") + name +
        (latest == null ? "" : $"   ·   V{currentVersion}   {latest.revisionCode}   {latest.suitabilityCode}");
    public string Id => Guid.Parse(id!).ToString("D");
}

[DataContract]
internal sealed class Codes {
    [DataMember] public string suitabilityCode { get; set; }
    [DataMember] public string revisionCode { get; set; }
    public Codes(string status, string revision) {
        suitabilityCode = status.Trim().ToUpperInvariant();
        revisionCode = revision.Trim().ToUpperInvariant();
        if (suitabilityCode.Length is 0 or >20 || revisionCode.Length is 0 or >20)
            throw new ArgumentException("Nhập mã mục đích sử dụng và lần sửa đổi, tối đa 20 ký tự.");
    }
}

[DataContract]
internal sealed class Validation {
    [DataMember] public string folderId = "";
    [DataMember] public string[] names = [];
    [DataMember] public Codes codes = null!;
}

// A snapshot for both preview and submission. Never resolve the folder's latest
// version again after the user has picked a file or received an upload receipt.
internal sealed class ReviewFile {
    public readonly int Version;
    private readonly string label;
    private readonly Guid versionId;

    private ReviewFile(string? name,int version,string? id,string? revision,string? status) {
        Version=version;
        label=$"{name}   ·   V{version}   {revision}   {status}".TrimEnd();
        Guid.TryParseExact(id,"D",out versionId);
    }

    public static ReviewFile Listed(Item file) => new(file.name,file.currentVersion,
        file.latest?.id,file.latest?.revisionCode,file.latest?.suitabilityCode);

    public static ReviewFile Uploaded(Item result,Codes? codes) => new(result.name,result.version,
        result.versionId,codes?.revisionCode,codes?.suitabilityCode);

    public static bool Confirmed(ReviewFile[] files) => files.Length>0 &&
        files.All(f=>f.versionId!=Guid.Empty && f.Version>0) &&
        files.Select(f=>f.versionId).Distinct().Count()==files.Length;

    public static string[] Ids(ReviewFile[] files) {
        if(files.Length>500 || !Confirmed(files))
            throw new InvalidDataException("Chọn từ 1 đến 500 phiên bản có mã định danh riêng.");
        return files.Select(f=>f.versionId.ToString("D")).ToArray();
    }

    public override string ToString() => label;
}

[DataContract]
internal sealed class Review {
    [DataMember] public string templateId = "", name = "";
    [DataMember] public string[] versionIds = [];

    // The preview and the saved review expose the same IDs under different keys.
    public bool Matches(Item result,bool preview) {
        if(result.files==null || result.files.Length!=versionIds.Length)return false;
        var expected=new HashSet<string>(versionIds,StringComparer.OrdinalIgnoreCase);
        foreach(var row in result.files) {
            var id=preview ? row.versionId : row.fileVersionId;
            if(id==null || !expected.Remove(id))return false;
        }
        return expected.Count==0;
    }
    [DataMember(EmitDefaultValue=false)] public string? targetFolderId { get; set; }
    [DataMember(EmitDefaultValue=false)] public string? targetSuitability { get; set; }
}

internal static class Json {
    public static T Read<T>(string text) {
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes(text));
        return (T)new DataContractJsonSerializer(typeof(T)).ReadObject(stream)!;
    }
    public static string Write(object body) {
        using var stream = new MemoryStream();
        new DataContractJsonSerializer(body.GetType()).WriteObject(stream,body);
        return Encoding.UTF8.GetString(stream.ToArray());
    }
}

internal static class Plan {
    public static string Name(string code, string ext) {
        var stem = code.Trim();
        if (!Regex.IsMatch(stem, @"^[a-zA-Z0-9_-]{1,150}\z") ||
            Regex.IsMatch(stem, @"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$", RegexOptions.IgnoreCase) ||
            !new[]{"rvt","ifc","pdf","dwg"}.Contains(ext))
            throw new ArgumentException($"Mã hồ sơ không hợp lệ: {stem}. Chỉ dùng chữ Latin, số, - và _.");
        return stem + "." + ext;
    }

    public static string Expected(Item[] files, string name) {
        var matches = files.Where(f => string.Equals(f.name,name,StringComparison.OrdinalIgnoreCase)).ToArray();
        if (matches.Length == 0) return "new";
        if (matches.Length != 1 || matches[0].name != name || matches[0].latest == null)
            throw new InvalidDataException($"Kiểm tra tên và chữ hoa/thường của {name} trên CDE.");
        return matches[0].latest!.Id;
    }

    public static void Check(Item result, string[] names) {
        if (result.preflight?.errors == null || result.results == null || !names.SequenceEqual(result.results.Select(r=>r.name)))
            throw new InvalidDataException("Máy chủ thiếu kết quả kiểm tra. Cập nhật máy chủ NNI-CDE.");
        var issues = result.preflight.errors.Concat(result.results.Where(r=>!r.ok)
            .Select(r=>r.name + " · " + string.Join(" ", r.errors ?? []))).ToArray();
        if (issues.Length > 0) throw new InvalidDataException(string.Join("\n",issues.Take(10)));
    }
}
