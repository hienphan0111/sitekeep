# Trợ lý hồ sơ NNI-CDE

Mở **Điều hành hồ sơ → Tra cứu hồ sơ** trong dự án. Chọn cách xử lý phù hợp với quyền sử dụng dữ liệu của nhóm.

| Lựa chọn | Cách xử lý |
| --- | --- |
| Từ khóa | Tìm trong hồ sơ được phép xem, đọc các đoạn trích cạnh nhau. Không cần mô hình AI. |
| Ollama | Máy chủ NNI-CDE dùng mô hình cục bộ qua địa chỉ loopback. Khởi động bằng `tools\start-vi.ps1 -TroLy` với mô hình đã cấu hình. Không tự chuyển sang dịch vụ đám mây. |
| Codex CLI hoặc Claude Code | Dùng gói thuê bao đã đăng nhập trên máy chạy NNI-CDE. Khởi động bằng `tools\start-vi.ps1 -Cli` trên máy cá nhân, truy cập trực tiếp từ máy đó bằng phiên quản trị viên dự án đúng tài khoản được cấu hình. Phải được phép gửi dữ liệu ra ngoài. |

## Chọn đúng hồ sơ

1. Mở **Chọn hồ sơ làm nguồn**. Tìm bằng mã tệp hoặc từ khóa rồi chọn **Thêm nguồn**. Tìm tiếp để bổ sung nguồn từ nhóm khác. Tối đa sáu tệp khác nhau.
2. Kiểm tra tên, đường dẫn và số phiên bản. Nút **Bỏ chọn** loại một tệp khỏi phạm vi. Nếu một tệp đổi phiên bản hoặc không còn quyền xem, chọn lại nguồn. Máy chủ kiểm tra lại cả nhóm ở mỗi lần hỏi và trước khi gửi qua CLI.
3. Chọn tác vụ, nhập câu hỏi và từ khóa trọng tâm nếu cần. Với mỗi tệp đã chọn, hệ thống lấy tối đa 1.200 ký tự đã lập chỉ mục quanh kết quả khớp đầu tiên hoặc từ đầu tệp nếu không khớp. Đoạn trích có thể thiếu thông tin nằm ở phần khác của tài liệu. Hãy mở bản gốc để kiểm tra.
4. Với CLI, đọc bản xem trước gồm câu hỏi, ngữ cảnh và các đoạn trích đã qua bộ lọc. Chỉ bấm **Gửi qua** khi chấp nhận gửi nội dung hiện trên màn hình. Nếu một tệp đã chọn bị hạn chế gửi ra ngoài, nhóm đó sẽ không được gửi. Đổi nội dung, nguồn hay công cụ sẽ cần xem trước lại.
5. Dùng số trích dẫn để tìm nguồn tương ứng. **Sao chép bản nháp** kèm danh sách tệp, phiên bản, thư mục và số trang nếu có. Hoạt động này không tạo phiếu chính thức, không phát hành tài liệu và không chuyển trạng thái hồ sơ.

Khi không chọn đích danh hồ sơ, hệ thống tìm tối đa sáu đoạn trích theo câu hỏi hoặc theo ba nhóm từ khóa, phân cách bằng dấu chấm phẩy. Ví dụ `EIR; BEP; IFC`. Mục **Thuật ngữ BIM** giải thích các chữ viết tắt thường dùng. Ưu tiên định nghĩa trong dự án khi có khác biệt.

## Tác vụ và cách hỏi

| Tác vụ | Ví dụ |
| --- | --- |
| Tổng hợp nhiều hồ sơ | Tóm tắt từng nguồn, phân biệt nội dung thống nhất và điểm còn thiếu. |
| So sánh hồ sơ đã chọn | So sánh cao độ dầm trục A trên hai bản vẽ. Trích dẫn cả hai nguồn. |
| Rà soát chỉ dẫn kỹ thuật | Liệt kê đơn vị đo, dung sai và điều kiện nghiệm thu cần làm rõ. |
| Đối chiếu EIR và BEP | Yêu cầu nào về thời điểm giao IFC chưa có căn cứ thực hiện trong BEP? |
| Đọc chữ trên bản vẽ | Đối chiếu mã bản vẽ và ghi chú thay đổi trên khung tên. |
| Soạn RFI | Đặt câu hỏi rõ ràng về chênh lệch kích thước giữa hai tài liệu. |
| Soạn biên bản | Tách quyết định đã ghi nhận, người được giao việc và vấn đề còn mở. |
| Soạn báo cáo | Nêu phạm vi, phát hiện, rủi ro và bước tiếp theo có căn cứ. |

**So sánh** cần ít nhất hai hồ sơ. Bản nháp phải dẫn đủ các nguồn đã chọn và có ít nhất một nhận định dẫn cả hai phía. Kết quả chỉ gồm văn bản. Phần mềm không suy diễn hình học từ ảnh, không đo kích thước theo tỷ lệ và không xác nhận tuân thủ tiêu chuẩn. Nếu không có chữ, kiểm tra việc lập chỉ mục hoặc OCR.

## Hỏi tiếp

Bấm **Hỏi tiếp** sau khi nhận bản nháp. Hai lượt gần nhất hiển thị trong phiên. Hệ thống giữ câu hỏi trước làm ngữ cảnh và tra lại nguồn đang được phép xem. Nội dung do AI viết trước đó không được coi là bằng chứng. Đổi tập hồ sơ, tác vụ hoặc công cụ sẽ xóa hội thoại. Dùng **Xóa hội thoại** để bắt đầu lại. Trình duyệt lưu lựa chọn công cụ theo người dùng và dự án.
