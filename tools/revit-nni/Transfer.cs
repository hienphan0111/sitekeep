using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;

namespace NniCde;

internal static class Transfer {
    public const string OnlineServer="https://cde.nnibim.com";
    public const string LocalServer="http://127.0.0.1:8787";
    internal sealed class IndexPreparing : Exception {}
    public static Uri Server(string value) {
        var url = SafeUri(value);
        if (url.AbsolutePath != "/") throw new ArgumentException("Nhập địa chỉ gốc của máy chủ, không kèm đường dẫn.");
        return url;
    }
    public static Uri Account(string server) => new(Server(server),"/account");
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

    // Anonymous reachability check. Never send credentials to a discovered or redirected address.
    public static async Task<bool> CheckServer(HttpClient http, Uri origin, CancellationToken ct) {
        var info = await Request<ServerInfo>(http,new Uri(origin,"/api/v1/app-info"),null,null,ct).ConfigureAwait(false);
        if (info.product != "NNI-CDE") throw new InvalidDataException("Máy chủ không nhận diện là NNI-CDE. Kiểm tra lại địa chỉ.");
        return true;
    }

    private static string NetworkError(Uri origin, Exception error) {
        var address = origin.GetLeftPart(UriPartial.Authority);
        for (Exception? cause = error; cause != null; cause = cause.InnerException) {
            if (cause is System.Security.Authentication.AuthenticationException ||
                cause is System.Net.WebException { Status: System.Net.WebExceptionStatus.TrustFailure or System.Net.WebExceptionStatus.SecureChannelFailure })
                return $"Không thiết lập được HTTPS với {address}. Kiểm tra giao thức, tên miền và chứng chỉ máy chủ.";
            if (cause is System.Net.Sockets.SocketException socket) {
                switch (socket.SocketErrorCode) {
                    case System.Net.Sockets.SocketError.ConnectionRefused:
                        return $"Máy chủ từ chối kết nối tại {address}. Kiểm tra cổng {origin.Port} và dịch vụ NNI-CDE đã chạy chưa.";
                    case System.Net.Sockets.SocketError.HostNotFound:
                        return $"Không tìm thấy máy chủ {address}. Kiểm tra tên miền và DNS.";
                    case System.Net.Sockets.SocketError.TimedOut:
                        return $"Hết thời gian kết nối tới {address}. Kiểm tra máy chủ và mạng.";
                }
            }
        }
        return $"Không kết nối được tới {address}. Kiểm tra địa chỉ, cổng, giao thức và trạng thái máy chủ.";
    }

    private static async Task<T> Request<T>(HttpClient http, Uri url, string? key, HttpContent? content, CancellationToken ct, HttpMethod? method=null) {
        try {
            return await Execute<T>(http,url,key,content,ct,method).ConfigureAwait(false);
        } catch (OperationCanceledException) when (!ct.IsCancellationRequested) {
            throw new InvalidDataException($"Hết thời gian chờ {url.GetLeftPart(UriPartial.Authority)}. Kiểm tra lại kết nối.");
        } catch (HttpRequestException e) {
            ct.ThrowIfCancellationRequested();
            var hint = content is MultipartFormDataContent ? " Kiểm tra phiên bản trên CDE trước khi gửi lại." : "";
            throw new InvalidDataException(NetworkError(url,e)+hint);
        } catch (System.Runtime.Serialization.SerializationException) {
            throw new InvalidDataException("Phản hồi không đúng định dạng NNI-CDE. Kiểm tra địa chỉ máy chủ và phiên bản.");
        }
    }

    private static async Task<T> Execute<T>(HttpClient http, Uri url, string? key, HttpContent? content, CancellationToken ct, HttpMethod? method=null) {
        using var req = new HttpRequestMessage(method??(content==null ? HttpMethod.Get : HttpMethod.Post), url) { Content=content };
        if (key != null) {
            var token = key.Trim();
            if (token.Length == 0 || token.Any(c=>c < 33 || c > 126))
                throw new InvalidDataException("Khóa API có ký tự không hợp lệ. Chỉ dán chuỗi khóa, không thêm tiền tố hoặc đường dẫn.");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        req.Headers.AcceptLanguage.ParseAdd("vi");
        using var response = await http.SendAsync(req,ct).ConfigureAwait(false);
        var text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        if (!response.IsSuccessStatusCode) {
            if (key==null)
                throw new InvalidDataException($"Kiểm tra máy chủ thất bại (HTTP {(int)response.StatusCode}). Kiểm tra địa chỉ gốc NNI-CDE.");
            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                throw new InvalidDataException("HTTP 401 · Máy chủ không chấp nhận khóa API. Kiểm tra khóa đúng máy chủ, còn hạn và chưa bị thu hồi.");
            if (response.StatusCode == System.Net.HttpStatusCode.Forbidden)
                throw new InvalidDataException("HTTP 403 · Truy cập bị từ chối. Kiểm tra quyền tài khoản, phạm vi dự án và quyền đọc hoặc ghi của khóa.");
            var reason = "Kiểm tra đăng nhập, quyền truy cập và cấu hình dự án.";
            try {
                var error = Json.Read<Item>(text);
                if(req.Method==HttpMethod.Get && url.AbsolutePath.EndsWith("/compare/impact",StringComparison.Ordinal) &&
                   response.StatusCode==System.Net.HttpStatusCode.Conflict && error?.error=="preparing")
                    throw new IndexPreparing();
                reason = error?.results?.FirstOrDefault()?.errors?.FirstOrDefault() ?? error?.message ?? reason;
            } catch (System.Runtime.Serialization.SerializationException) { }
            throw new InvalidDataException($"NNI-CDE · HTTP {(int)response.StatusCode} · {reason.Replace(key.Trim(), "***")}");
        }
        return Json.Read<T>(text);
    }

    public static Task<T> Api<T>(HttpClient http, Uri server, string key, string path, CancellationToken ct, object? body=null, HttpMethod? method=null) =>
        Request<T>(http,new Uri(server,"/api/v1/projects"+path),key,
            body == null ? null : new StringContent(Json.Write(body),Encoding.UTF8,"application/json"),ct,method);

    public static async Task<ReviewFile> Send(HttpClient http, Uri target, string key, string name, Stream file,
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
        if (saved == null || !saved.ok || saved.name!=name || saved.version<1)
            throw new InvalidDataException("NNI-CDE không xác nhận phiên bản. Kiểm tra trên máy chủ trước khi gửi lại.");
        return ReviewFile.Uploaded(saved,codes);
    }
}
