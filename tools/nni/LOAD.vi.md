# Kiểm thử tải nội bộ cho NNI-CDE

Bài thử này kiểm tra nhiều người đọc và ghi cùng lúc, quyền truy cập tệp nhạy cảm và quá trình chuyển đổi IFC. Dùng trước khi nghiệm thu một thay đổi máy chủ hoặc sau khi cập nhật trình đọc IFC.

## Cách chạy

Từ thư mục gốc kho mã đã cài đủ phụ thuộc phát triển, dùng Node.js 24. Không cần build các gói, khởi động dịch vụ, Docker, tài khoản thật hay tệp cấu hình triển khai.

```powershell
node .\node_modules\vitest\vitest.mjs run --config tools/nni/load.vitest.config.mts
```

Nếu muốn lưu kết quả, có thể dùng PowerShell và ghi ra thư mục tạm.

```powershell
$log = Join-Path $env:TEMP ("nni-load-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
node .\node_modules\vitest\vitest.mjs run --config tools/nni/load.vitest.config.mts *> $log
$code = $LASTEXITCODE
Get-Content -LiteralPath $log
if ($code -ne 0) { throw "Kiểm thử tải không đạt. Xem $log" }
```

Bài thử gọi trực tiếp Fastify bằng `inject`, dựng dự án mẫu với `bridgeWorld`, năm phiên đăng nhập giả, PGlite `memory://` và bộ nhớ tệp cục bộ trong thư mục tạm. Khi kết thúc, bộ dựng dự án đóng máy chủ, đóng cơ sở dữ liệu và xóa thư mục tạm của lần thử. Cấu hình riêng chỉ chạy `tools/nni/load-smoke.test.ts`. Trình thử chặn `fetch` trong tiến trình kiểm thử và không nhận URL dịch vụ hay chuỗi kết nối bên ngoài.

## Các tình huống cần đạt

1. Hai thành viên có cùng quyền **sửa** thư mục cha. Một người được gán vai trò truy cập tài liệu nhạy cảm. Người còn lại ghi và tải lại được tệp đối chứng trong thư mục cha.
2. Từ mẫu IFC4 `apps/server/test/fixtures/sample-wall.ifc`, sinh 5.000 tường có GUID và vị trí riêng cùng một sàn. Đưa tệp vào thư mục nhạy cảm, chạy hàng đợi chuyển đổi thực tế và kiểm tra tệp xem đã sẵn sàng, chỉ mục 4D có đủ các GUID tường và sàn.
3. Chạy sáu đợt, mỗi đợt có tám yêu cầu chồng lấp. Hai người ghi phiên bản vào cùng một tệp, quản trị viên đọc danh sách phiên bản, người có vai trò tải IFC, người thiếu vai trò xem thư mục cha và yêu cầu các tài nguyên bị hạn chế, người ngoài dự án thử tải IFC.
4. Đối chiếu nội dung IFC sau mỗi lượt tải và nội dung từng phiên bản của tệp văn bản. Phải đủ 13 phiên bản liên tục gồm bản đầu và 12 lần ghi. Tệp đối chứng vẫn hiện trong danh sách của thành viên không có vai trò. Truy cập bị từ chối không được trả về các mã và nội dung đánh dấu của tệp nhạy cảm. Kiểm tra cả ghi trái quyền và tải phiên bản cũ.
5. Hai quản trị viên ghi hai công việc khác nhau vào cùng phiên bản tiến độ 4D. Một lần ghi thành công, lần kia phải nhận HTTP 409. Người nhận xung đột đọc lại phiên bản mới, gộp công việc rồi ghi lại. Thành viên có quyền xem kiểm tra phiên bản thứ hai chứa đủ cả hai công việc.

## Đọc kết quả

Chỉ ghi nhận đạt khi lệnh trả mã 0, Vitest báo thành công và có dòng `NNI_LOAD` theo sau là JSON.

| Chỉ số | Cách hiểu |
| --- | --- |
| `walls`, `ifcBytes`, `indexElements` | Số tường, kích thước nguồn theo byte, số cấu kiện được lập chỉ mục |
| `conversionMs` | Từ khi tải IFC lên đến khi đọc được chỉ mục, gồm xử lý hàng đợi, dưới 30 giây |
| `sessions`, `peak`, `rounds` | Năm phiên, tối đa tám yêu cầu đang chờ và sáu đợt thử |
| `trafficMs` | Tổng thời gian sáu đợt đọc/ghi, gồm đối chiếu kết quả |
| `requests`, `p50ms`, `p95ms`, `maxMs` | Số yêu cầu đo và độ trễ trung vị, phân vị 95, lớn nhất. Không tính khởi tạo dự án, cấp quyền, tệp đối chứng hoặc thời gian chạy hàng đợi |
| `denied`, `verifiedVersions` | 20 yêu cầu bị từ chối đúng dự kiến và 13 phiên bản được đối chiếu |
| `conflicts`, `mergedTasks` | Một xung đột có chủ đích và hai công việc đã được xác nhận sau khi gộp |

Mỗi yêu cầu đo phải hoàn tất trong dưới 15 giây. Vitest giới hạn 90 giây cho toàn bài thử, ngoài thời gian khởi tạo và dọn dẹp. Đây là ngưỡng phát hiện treo hoặc chậm bất thường trên máy thử.

## Giới hạn

PGlite xử lý truy vấn nối tiếp trên một kết nối. Các yêu cầu API chồng lấp trong một tiến trình. Bài thử sử dụng hình học tường lặp lại, dung lượng khoảng 1,1 MB. Chỉ kiểm tra khả năng chuyển đổi và lập chỉ mục phía máy chủ. Chưa đo tải trình duyệt, GPU, mạng, reverse proxy, PostgreSQL nhiều kết nối hay mô hình công trình nặng có hình học phức tạp. Kết quả không xác định được số người dùng tối đa ngoài thực tế. Các kiểm tra quyền chỉ bao phủ tài nguyên và dấu hiệu rò rỉ nêu trên.
