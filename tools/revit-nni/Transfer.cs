using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;

namespace NniCde;

internal static class Transfer
{
    public static Uri Endpoint(string link)
    {
        if (!Uri.TryCreate(link.Trim(), UriKind.Absolute, out var url)
            || !(url.Scheme == "https" || (url.Scheme == "http" && url.IsLoopback))
            || !string.IsNullOrEmpty(url.UserInfo))
            throw new ArgumentException("Chỉ dùng địa chỉ HTTPS hoặc máy cục bộ.");
        var parts = url.AbsolutePath.Trim('/').Split('/');
        if (parts.Length != 4 || parts[0] != "projects" || parts[2] != "files"
            || !Guid.TryParseExact(parts[1], "D", out var project)
            || !Guid.TryParseExact(parts[3], "D", out var folder))
            throw new ArgumentException("Hãy dán liên kết của một thư mục con trong Hồ sơ.");
        return new Uri(url, $"/api/v1/projects/{project}/folders/{folder}/files");
    }

    public static HttpClient Client() => new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false })
        { Timeout = TimeSpan.FromMinutes(15) };

    public static async Task<int> Send(HttpClient http, Uri target, string key, string name, Stream file, CancellationToken token = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, target);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key.Trim());
        request.Headers.AcceptLanguage.ParseAdd("vi");
        var data = new MultipartFormDataContent();
        request.Content = data;
        data.Add(new StringContent("IFC · NNI-CDE · Revit 2026"), "comment");
        data.Add(new StreamContent(file), "file", name);
        using var response = await http.SendAsync(request, token).ConfigureAwait(false);
        if (!response.IsSuccessStatusCode)
            throw new InvalidDataException($"NNI-CDE trả mã {(int)response.StatusCode}. Kiểm tra khóa API, quyền tải lên, thư mục và tên tệp.");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token).ConfigureAwait(false));
        var results = json.RootElement.GetProperty("results");
        if (results.GetArrayLength() != 1 || !results[0].GetProperty("ok").GetBoolean())
            throw new InvalidDataException("NNI-CDE từ chối tệp. Kiểm tra mã hồ sơ và quy tắc thư mục.");
        return results[0].GetProperty("version").GetInt32();
    }
}
