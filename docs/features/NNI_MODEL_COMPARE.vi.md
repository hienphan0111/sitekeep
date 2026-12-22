# NNI-CDE · So sánh hai phiên bản IFC

## Mở báo cáo

1. Vào **Phối hợp → Thay đổi IFC**. Chọn tệp IFC có ít nhất hai phiên bản bạn được phép xem. Khi xuất lại từ Revit, lưu thành **phiên bản mới của cùng tệp**.
2. Trang chọn sẵn hai phiên bản gần nhất hoặc cặp đang xem nếu bạn mở **Báo cáo thay đổi** từ trình xem 3D.
3. Kiểm tra thứ tự cũ → mới và bộ môn rồi bấm **So sánh**. Máy chủ có thể cần lập lại chỉ mục cũ sau khi cập nhật. Trang sẽ tự tải kết quả trong lúc chờ. Nếu hết thời gian, bấm **So sánh** để thử lại.

Chế độ tự động đọc trường thứ sáu của tên tệp có ít nhất bảy trường. Trong `DA01-TK-ZZ-01-M3-KC-0001.ifc`, mã `KC` chỉ kết cấu `S`. Nếu mã chưa xác định, hệ thống suy ra bộ môn theo lớp IFC rồi xếp phần còn lại vào `Other`. Bộ môn chọn thủ công áp dụng cho toàn bộ hai phiên bản.

## Đối chiếu cấu kiện

Lọc theo loại thay đổi, tầng và nguyên nhân hoặc tìm theo tên, lớp IFC, GlobalId hay tên thuộc tính. Một cấu kiện có thể đồng thời đổi **hình học**, **vị trí** và **thuộc tính**. Tránh cộng trùng khi tổng hợp theo nguyên nhân.

Mở 3D từ dòng cần kiểm tra. Chuyển giữa **Trước** và **Sau** để xem cùng góc nhìn. Trong **Chồng lớp**, xanh lá là thêm mới, cam là chỉnh sửa và đỏ là đã xóa khỏi tệp. Bật **Hiện bản cũ, tô đỏ cấu kiện đã xóa** để xem phần đã xóa.

[Kiểm tra GlobalId](NNI_MODEL_QUALITY.vi.md) nếu có nhiều dòng xóa và thêm bất thường. Đổi mã khi xuất IFC có thể tách một cấu kiện thành hai dòng. Cấu kiện thiếu mã có thể vắng mặt. Mã trùng hoặc không hợp lệ ở một phiên bản bị loại khỏi tổng của cả hai và không thể định vị từ báo cáo.

## Đọc khối lượng theo bộ môn và tầng

Bảng tính cả cấu kiện không đổi. Chênh lệch bằng **sau trừ trước**. Ví dụ, chuyển một cột 0,6 m³ từ tầng 1 lên tầng 2 làm tầng 1 giảm 0,6 m³ và tầng 2 tăng 0,6 m³. Lọc theo tầng nào trong hai tầng cũng tìm thấy cột đó.

| Đại lượng | Cách đọc |
| --- | --- |
| Số lượng | Số cấu kiện có mã hợp lệ và duy nhất |
| Thể tích (m³) | Đo từ lưới hình học. Lưới hở có thể thiếu số đo |
| Diện tích (m²) | Diện tích một mặt tính từ lưới hình học |
| Chiều dài (m) | Theo trục hoặc đường quét IFC. Với tường đùn đứng, số đo có thể là chiều cao |

Kiểm tra số cấu kiện đo được ở **cả hai phiên bản**. Nếu chỉ 8 trong 10 cấu kiện có số đo thể tích, báo cáo ẩn tổng thể tích của nhóm ở phiên bản đó và chênh lệch thể tích. Đừng thay số đo thiếu bằng 0. Mỗi cấu kiện có thể hiển thị tối đa 30 trường thuộc tính thay đổi, ngoài các dấu hiệu hình học và vị trí.

**Xuất Excel** lưu hai trang tính gồm danh sách thay đổi và tổng khối lượng, kể cả các dòng đang ẩn do bộ lọc. Chọn **In / Lưu PDF**, kiểm tra bản xem trước, bấm in rồi chọn **Lưu dưới dạng PDF**.

Khi bản mới đang là phiên bản hiện hành, chọn **Đề nghị thay đổi thiết kế** để gắn các cấu kiện cần duyệt với bản vẽ, chi phí và tiến độ. Xem [quy trình lập và đóng phiếu](NNI_DESIGN_CHANGES.vi.md).

Chọn **BIM 5D** để [tính chi phí cho cặp phiên bản đang xem](NNI_BOQ.vi.md). Dùng cùng bảng giá để xác định phần chênh lệch do khối lượng thay đổi.

## Định vị trong Revit

1. Mở mô hình RVT dùng để xuất phiên bản IFC mới. Vào **NNI-CDE → Phối hợp → So sánh IFC**, chọn tệp, hai phiên bản rồi bấm **So sánh**.
2. Chọn một dòng hoặc giữ **Ctrl** hay **Shift** để chọn nhiều dòng trên cùng trang. Bấm **Định vị trong Revit**.
3. Với cấu kiện đã xóa, mở mô hình RVT dùng để xuất phiên bản IFC cũ và chọn riêng các dòng **Đã xóa**.

## Phân tích bằng AI trên web

Trên máy cá nhân đã đăng nhập CLI, khởi động NNI-CDE bằng `.\tools\start-vi.ps1 -Cli` và dùng phiên trình duyệt của quản trị viên dự án đã chỉ định. Trong **Thay đổi IFC**, bấm **Phân tích tác động**, chọn Codex CLI hoặc Claude Code rồi xem trước câu hỏi và dữ liệu.

**Chỉ xác nhận khi được phép gửi dữ liệu ra ngoài.** CLI chạy trên máy cá nhân và gửi nội dung đến nhà cung cấp AI theo chính sách bảo mật của dự án và tệp. Dữ liệu gồm số phiên bản, thống kê thay đổi, tối đa 8 nhóm đã ẩn tên tầng và 12 tên trường. Hệ thống không đính kèm tệp IFC. Đối chiếu gợi ý với mô hình trước khi duyệt.
