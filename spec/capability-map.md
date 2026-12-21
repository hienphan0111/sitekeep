# NNI-CDE · Phạm vi phát triển

Tiếp nối [bản tiếng Việt](../README.vi.md). Mục tiêu là để thành viên theo dõi từ hồ sơ nguồn đến lúc có quyết định và truy xuất được bằng chứng. Dùng cùng quy tắc phân quyền, trạng thái và nhật ký với hồ sơ gốc.

| Thứ tự | Chức năng | Dữ liệu và giới hạn | Tiêu chí nghiệm thu |
|---|---|---|---|
| 1 | Xét duyệt | Mẫu dự án và quy trình xét duyệt hiện có | Giao đúng đơn vị từng bước, lưu phản hồi, kiểm tra hạn |
| 2 | RFI và trình duyệt | Bốn loại phiếu trên quy trình 1 | Ghim phiên bản, tìm lại phiếu, xem lịch sử, cho phép trả sửa |
| 3 | Tổng quan | Báo cáo tệp và danh sách xét duyệt được phép xem | Tách bốn trạng thái, quá hạn, chờ tôi và đã kết thúc. Mở được bản ghi |
| 4 | Trợ lý | Tìm kiếm trong phạm vi người hỏi | Chỉ đưa ra nguồn được phép, có trang nếu có, vẫn tra được khi mô hình tắt |
| 5 | Ký PDF | Tải phiên bản theo quyền tải xuống | Ký bằng chứng thư cá nhân trong trình duyệt, kiểm tra bản ký thử độc lập. Không thay bản gốc |
| 6 | Revit 2026 | API tải hồ sơ qua HTTPS hoặc loopback | Xuất IFC, phát hiện lỗi máy chủ kể cả khi HTTP 200, không lưu khóa |

Bản Community không phụ thuộc mô-đun thương mại. Thử nghiệm bằng dữ liệu tổng hợp. Việc cấp chứng thư, phân quyền đơn vị thật, chọn mô hình và triển khai lên hạ tầng công ty thuộc người quản trị. Không gửi dữ liệu dự án ra dịch vụ bên ngoài.
