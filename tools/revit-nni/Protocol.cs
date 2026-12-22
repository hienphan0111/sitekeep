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

    public static void CopyVerified(string path, string destination) {
        using var source = Open(path);
        var modified = File.GetLastWriteTimeUtc(path);
        var length = source.Length;
        using var copy = new FileStream(destination, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None);
        source.CopyTo(copy);
        copy.Position = 0;
        source.Position = 0;
        if (length == 0 || copy.Length != length || Hash(copy) != Hash(source) ||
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
internal sealed class Item {
    [DataMember] public string? id { get; set; }
    [DataMember] public string? name { get; set; }
    [DataMember] public string? rootFolderId { get; set; }
    [DataMember] public string? state { get; set; }
    [DataMember] public string? code { get; set; }
    [DataMember] public string? standard { get; set; }
    [DataMember] public string? sha256 { get; set; }
    [DataMember] public string? revisionCode { get; set; }
    [DataMember] public string? suitabilityCode { get; set; }
    [DataMember] public string? message { get; set; }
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

[DataContract]
internal sealed class Review {
    [DataMember] public string templateId = "", name = "";
    [DataMember] public string[] versionIds = [];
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
