# Kiểm tra va chạm IFC trong NNI-CDE

## Chạy kiểm tra

1. Trong **Hồ sơ**, tải ít nhất hai tệp `.ifc` của dự án lên CDE. Các mô hình cần cùng gốc tọa độ và hướng trục. Nên đối chiếu một trục và cao độ chuẩn trong trình xem 3D trước khi chạy.
2. Vào **Phối hợp → Va chạm IFC**. Chọn từ 2 đến 12 tệp khác nhau và phiên bản cần kiểm tra. Dùng **Thêm mô hình** để đưa thêm bộ môn vào cùng lần quét.
3. Kiểm tra gợi ý bộ môn. Ví dụ, tên `DA01-TK-ZZ-01-M3-A-0002.ifc` gợi ý Kiến trúc từ trường thứ sáu. Có thể đổi thành Kết cấu, Cơ điện hoặc bộ môn phù hợp với quy ước của dự án. Mỗi tệp được gán một bộ môn cho lần quét.
4. Chọn chế độ và ngưỡng theo yêu cầu của dự án rồi bấm **Chạy kiểm tra**. Máy chủ tự so sánh các cấu kiện giữa từng cặp tệp, kể cả khi hai tệp cùng bộ môn. Có thể chuyển sang trang khác và mở lại báo cáo trong **Lịch sử kiểm tra**.

| Chế độ | Khi nào hệ thống báo kết quả |
| --- | --- |
| Giao cắt | Hai cấu kiện xuyên nhau sâu hơn ngưỡng bỏ qua. Chỉ tiếp xúc mặt không tạo kết quả ở chế độ này. Độ xuyên là giá trị ước tính từ lưới tam giác. |
| Khoảng hở | Khoảng cách nhỏ hơn mức yêu cầu. Ví dụ, đặt 50 mm sẽ báo khe hở 30 mm, hai mặt tiếp xúc và cả trường hợp xuyên nhau. |

Ngưỡng nhập bằng mm, tối đa 10.000 mm. Khoảng hở yêu cầu phải lớn hơn 0. Giá trị khởi đầu 0 mm cho giao cắt và 50 mm cho khoảng hở chỉ là gợi ý của phần mềm. Điều phối viên cần đối chiếu với BEP và yêu cầu kỹ thuật của dự án.

## Xử lý kết quả

- Chọn nhóm bộ môn, ví dụ **Kiến trúc × Cơ điện**. Mỗi kết quả có tên, lớp IFC, mã GlobalId của hai cấu kiện và tọa độ XYZ theo trục IFC, đơn vị mét.
- Bấm **Xem 3D** để mở đúng hai phiên bản, cô lập và tô màu cặp cấu kiện. Có thể bỏ chọn **Chỉ hiện hai cấu kiện này** để xem xung quanh. Bấm **Về báo cáo** để tiếp tục.
- Chọn **Tạo vấn đề**. Kiểm tra tiêu đề, mô tả, người phụ trách, hạn xử lý và mức ưu tiên trước khi bấm **Tạo**. Vấn đề lưu góc nhìn, hai phiên bản IFC và các GlobalId. Nội dung vấn đề được chia sẻ trong dự án và có thể phát sinh thông báo cho người nhận. Xóa chi tiết nhạy cảm khỏi mô tả trước khi gửi.
- Khi mở lại, báo cáo tìm vấn đề đã có theo nhãn `NNI-IFC`, hai mã phiên bản và mã cấu kiện tương ứng. Nếu hai người cùng tạo trước khi làm mới, vẫn có thể có bản trùng. Trong Revit, dùng **NNI-CDE → Vấn đề BCF**. Nếu một GlobalId xuất hiện ở nhiều vị trí liên kết, kiểm tra đúng vị trí trong mô hình phối hợp.
- Khi nhận phiên bản mới, chạy lại cùng chế độ và cùng ngưỡng để so sánh. Báo cáo cũ giữ nguyên phiên bản cũ. Việc tải tệp lên chưa tự chạy lại kiểm tra hoặc đóng vấn đề.

## Phạm vi và vận hành

- Tính năng đọc IFC có hình học và GlobalId. Chưa kiểm tra va chạm trong cùng một tệp, chưa tự ghép mô hình khác gốc bằng IfcMapConversion. Nên xuất cùng hệ tọa độ từ Revit. Tệp RVT cần xuất IFC trước.
- Mỗi lần quét giới hạn 100.000 cấu kiện, 5 triệu tam giác, 500.000 cặp cần tính chi tiết, 5.000 kết quả và 5 phút cho bộ tính. Khi vượt giới hạn, chia theo khu vực, tầng hoặc bộ môn rồi chạy lại. Lịch sử xét 100 lần kiểm tra gần nhất của dự án và chỉ hiển thị báo cáo khi người dùng còn quyền xem toàn bộ tệp nguồn.
- Cập nhật cả máy chủ, thư viện dùng chung và web. Sao lưu cơ sở dữ liệu trước khi nâng cấp. Chạy `npm run build` và khởi động lại bằng `.\tools\start-vi.ps1` trên Windows. Lần khởi động đầu áp dụng migration `0087_nni_ifc_scans` để thêm bảng lưu báo cáo. Dùng cùng thư mục dữ liệu đã cấu hình cho máy chủ. Không cần cài lại Publisher.
