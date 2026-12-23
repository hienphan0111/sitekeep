# NNI-CDE · Nghiệm thu nội bộ

Dùng cơ sở dữ liệu, tài khoản và kho tệp thử tách biệt. Ghi lại mã commit, cấu hình, người kiểm tra và kết quả từng bước. Các bài thử tự động dùng dữ liệu mẫu. Trước khi áp dụng cho dự án, đối chiếu quy định phê duyệt, biểu mẫu, EIR và BEP đã thống nhất.

## Luồng kiểm tra nghiệp vụ

| Công đoạn | Thao tác và kết quả cần xác nhận |
| --- | --- |
| Hồ sơ | Tạo dự án từ mẫu tiếng Việt. Với các vai trò chủ đầu tư, tư vấn, nhà thầu, đối chiếu quyền đọc và quyền ghi. Nộp phiên bản vào WIP, trình đúng phiên bản, thử trả lại, chia sẻ, phát hành và lưu trữ. Kiểm tra bản bị từ chối, lịch sử truy cập và nội dung tải lại. |
| Sổ phiếu | Trong **Hôm nay**, thử RFI, MA, MS, IR và phiếu chuyển giao. Kiểm tra trạng thái trả lại, đến hạn, người phụ trách, tệp đính kèm và báo cáo. IR xét duyệt tài liệu trên sổ phiếu và IR kiểm tra công trường trong QA/QC có số và lịch sử riêng. |
| Trợ lý | [Chọn hai nguồn](NNI_ASSISTANT.vi.md), đối chiếu trích dẫn và thay một phiên bản. Hỏi lại phải yêu cầu chọn đúng nguồn. Kiểm tra trên tài khoản bị giới hạn. Với CLI, đọc bản xem trước và hủy nếu chưa được phép gửi dữ liệu. |
| Revit | Thực hiện [kịch bản Publisher](../../tools/revit-nni/README.vi.md) trên bản sao cục bộ được phép dùng. Mở lại sau khi cập nhật, kiểm tra tên, WIP, RVT, IFC, PDF, DWG, đúng phiên bản trình duyệt, liên kết và phản hồi Issue. Xác minh tệp trung tâm bị chặn. |
| Phối hợp | Đọc [kiểm tra BIM](NNI_MODEL_QUALITY.vi.md), [so sánh IFC](NNI_MODEL_COMPARE.vi.md) và [thay đổi thiết kế](NNI_DESIGN_CHANGES.vi.md). Kiểm tra lỗi mới, lỗi đã sửa, phiếu giao xử lý và phiên bản dùng để xác minh. |
| Tiến độ và dự toán | Nạp [tiến độ](NNI_TIMELINE.vi.md) và [giá đầu vào](NNI_ESTIMATE.vi.md). Kiểm tra báo giá gốc, định mức, đơn vị, khối lượng, [đơn giá IFC](NNI_BOQ.vi.md), [Excel có công thức](NNI_LINKED_EXCEL.vi.md) và số tiền làm tròn. |
| Mua sắm | [Lập đề nghị, đặt hàng, nhập và xuất kho](NNI_SUPPLY.vi.md). Thử nhập vượt số đã đặt, xuất vượt tồn và cập nhật đồng thời. |
| Thi công | Tạo [ITP, MIR, IR và NCR](NNI_SITE_QUALITY.vi.md). Đối chiếu phiếu nhập kho, ảnh, cấu kiện và công việc. Xác minh người có quyền dự toán nhưng thiếu quyền QA/QC không đọc được hồ sơ kiểm tra. |
| Tài chính | Từ [kỳ nghiệm thu](NNI_EXECUTION.vi.md), chọn IR/MIR và lập nháp chi trả. Phát hành NCR trước lúc duyệt để kiểm tra khóa chi trả và quyết toán. Đóng NCR rồi thử lại. [Mở lại và đối chiếu lịch sử chi trả](NNI_FINANCE_REGISTER.vi.md). |
| Bàn giao | Vào **Hôm nay** để rà soát phiếu cần xử lý, hợp đồng bị tạm dừng và số chứng từ nháp. Đối chiếu báo cáo với dữ liệu gốc. Diễn tập sao lưu, phục hồi và phân quyền trên bản phục hồi. |

## Tái kiểm thử

Từ thư mục gốc trên máy thử đã cài Node.js và các phụ thuộc, dùng PowerShell. Kiểm tra mã thoát từng lệnh. Cấu hình máy thử tách biệt trước khi chạy.

```powershell
npm.cmd run build
npm.cmd test -w @sitekeep/shared
npm.cmd test -w @sitekeep/cde-tools
npm.cmd test -w @sitekeep/web -- --maxWorkers=2 --testTimeout=30000
npm.cmd run i18n:check -w @sitekeep/web
npm.cmd test -w @sitekeep/server -- --fileParallelism --maxWorkers=3 --testTimeout=120000 --hookTimeout=120000
node .\node_modules\vitest\vitest.mjs run --config tools/nni/load.vitest.config.mts
```

- [Thử tải và xung đột](../../tools/nni/LOAD.vi.md) với mô hình sinh tự động và nhiều phiên. Bổ sung mô hình thực có cấu kiện phức tạp để đo tốc độ mở, bộ nhớ, GPU và mạng tại công trường.
- [PostgreSQL, Docker, HTTPS và phục hồi](../../tools/nni/README.vi.md) trên máy nội bộ. Sao lưu trước khi chuyển máy chủ sang phiên bản có migration `0099_site_quality`. Kiểm tra quyền đọc, lịch sử nghiệm thu, ảnh và giá sau khi phục hồi.
- [Kiểm thử Publisher](../../tools/revit-nni/Test-Publisher.ps1) bằng SDK và bộ API sẵn có. Việc xuất trực tiếp cần xác nhận trong Revit. Không đính kèm khóa, mật khẩu hoặc tệp dự án thật vào báo cáo công khai.

## Điều kiện đưa vào vận hành

Chỉ đưa vào dự án khi có người chịu trách nhiệm xác nhận kết quả trên dữ liệu được phép dùng, kiểm tra phân quyền và lưu vết, phê duyệt cách xử lý dữ liệu khi dùng AI, kiểm tra dung lượng lưu trữ, sao lưu, thời gian khôi phục, chữ ký số và đường dẫn truy cập. Bộ thử nội bộ không tự cấp chứng nhận tuân thủ ISO 19650.
