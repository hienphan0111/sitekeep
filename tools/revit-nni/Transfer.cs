using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;

namespace NniCde;

internal static class Transfer {
    public static Uri Server(string value) {
        var url = SafeUri(value);
        if (url.AbsolutePath != "/") throw new ArgumentException("Nhập địa chỉ gốc của máy chủ, không kèm đường dẫn.");
        return url;
    }
    private static Uri SafeUri(string value) {
        if (!Uri.TryCreate(value.Trim(),UriKind.Absolute,out var url)
            || !(url.Scheme=="https" || url.Scheme=="http" && url.IsLoopback)
            || url.UserInfo.Length != 0 || url.Query.Length != 0 || url.Fragment.Length != 0)
            throw new ArgumentException("Chỉ dùng HTTPS hoặc HTTP trên máy cục bộ, không kèm thông tin đăng nhập.");
        return url;
    }
    public static Uri Endpoint(string link) {
        var url = SafeUri(link);
        var parts = url.AbsolutePath.Trim('/').Split('/');
        if (parts.Length!=4 || parts[0]!="projects" || parts[2]!="files"
            || !Guid.TryParseExact(parts[1],"D",out var pid) || !Guid.TryParseExact(parts[3],"D",out var fid))
            throw new ArgumentException("Liên kết thư mục không hợp lệ.");
        return new Uri(url,$"/api/v1/projects/{pid}/folders/{fid}/files");
    }

    public static HttpClient Client() => new(new HttpClientHandler { AllowAutoRedirect=false, UseCookies=false })
        { Timeout=TimeSpan.FromMinutes(15) };

    private static async Task<T> Request<T>(HttpClient http, Uri url, string key, HttpContent? content, CancellationToken ct) {
        using var req = new HttpRequestMessage(content==null ? HttpMethod.Get : HttpMethod.Post, url) { Content=content };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key.Trim());
        req.Headers.AcceptLanguage.ParseAdd("vi");
        using var response = await http.SendAsync(req,ct).ConfigureAwait(false);
        var text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        if (!response.IsSuccessStatusCode) {
            var reason = "Kiểm tra đăng nhập, quyền truy cập và cấu hình dự án.";
            try {
                var error = Json.Read<Item>(text);
                reason = error.results?.FirstOrDefault()?.errors?.FirstOrDefault() ?? error.message ?? reason;
            } catch (System.Runtime.Serialization.SerializationException) { }
            throw new InvalidDataException($"NNI-CDE · HTTP {(int)response.StatusCode} · {reason}");
        }
        return Json.Read<T>(text);
    }

    public static Task<T> Api<T>(HttpClient http, Uri server, string key, string path, CancellationToken ct, object? body=null) =>
        Request<T>(http,new Uri(server,"/api/v1/projects"+path),key,
            body == null ? null : new StringContent(Json.Write(body),Encoding.UTF8,"application/json"),ct);

    public static async Task<int> Send(HttpClient http, Uri target, string key, string name, Stream file,
        CancellationToken token=default, Codes? codes=null, string? expected=null) {
        using var data = new MultipartFormDataContent();
        data.Add(new StringContent("NNI-CDE · Revit Publisher"),"comment");
        if (codes != null) {
            data.Add(new StringContent(codes.suitabilityCode),"suitabilityCode");
            data.Add(new StringContent(codes.revisionCode),"revisionCode");
        }
        if (expected != null) data.Add(new StringContent(expected),"expectedVersionId");
        data.Add(new StreamContent(file),"file",name);
        var response = await Request<Item>(http,target,key,data,token).ConfigureAwait(false);
        var saved = response.results?.SingleOrDefault();
        if (saved == null || !saved.ok || saved.version<1)
            throw new InvalidDataException("NNI-CDE không xác nhận phiên bản. Kiểm tra trên máy chủ trước khi gửi lại.");
        return saved.version;
    }
}
