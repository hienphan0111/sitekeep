# Biên bản không phù hợp (NCR)

Vào **QA/QC → Không phù hợp NCR** để ghi nhận lỗi, giao xử lý và theo dõi kết quả xác minh.

## Lập và phát hành

1. Chọn **Lập NCR**. Nhập mã duy nhất trong sổ NCR của dự án, nội dung, ngày ghi nhận và mức ưu tiên.
2. Nếu có phiếu IR hoặc MIR liên quan, chọn phiếu trước khi sửa vị trí. Lựa chọn này điền lại vị trí, phiên bản IFC, GUID cấu kiện và công việc 4D theo liên kết của phiếu. Ảnh của phiếu gốc vẫn ở phiếu gốc. Bỏ liên kết sẽ giữ lại thông tin vị trí và mô hình đã điền.
3. Chọn người phụ trách, hạn khắc phục từ ngày ghi nhận trở đi và mô tả lỗi kèm yêu cầu khắc phục. Có thể đính kèm tối đa sáu ảnh.
4. Chọn **Lưu nháp**. Kiểm tra lại trong **Chi tiết**, sau đó chọn **Phát hành NCR** và xác nhận. Sau khi phát hành, nội dung ban đầu được giữ nguyên.

NCR đã phát hành hoặc đang chờ xác minh sẽ chặn nghiệm thu phiếu IR/MIR liên quan. Với phiếu đã duyệt, hệ thống giữ lịch sử phê duyệt và tạm dừng công nhận nghiệm thu đến khi mọi NCR liên quan đã đóng. Bản nháp chưa ảnh hưởng đến nghiệm thu.

## Quyền và trạng thái

| Bước | Người thao tác | Kết quả |
| --- | --- | --- |
| Lập, sửa và phát hành bản nháp | Người có quyền chỉnh sửa QA/QC hoặc quản trị viên | Sau khi phát hành, NCR chuyển sang mở |
| Báo cáo khắc phục | Người được giao còn quyền chỉnh sửa hoặc quản trị viên | Nhập biện pháp và kết quả, tùy chọn tối đa sáu ảnh. NCR chuyển sang chờ xác minh |
| Xác minh và đóng | Quản trị viên | Ghi kết quả kiểm tra, căn cứ đóng và xác nhận |
| Mở lại | Quản trị viên | Từ trạng thái chờ xác minh hoặc đã đóng, ghi lý do và xác nhận. NCR quay lại bước xử lý |

Mỗi thao tác lưu lại người thực hiện, thời điểm và ghi chú. Khi tải ảnh, đợi tải xong rồi gửi. Nếu có người khác cập nhật dữ liệu trong lúc hộp thoại đang mở, hãy kiểm tra phiên bản mới trước khi gửi lại.

## Tra cứu và in

- Tìm theo mã, vị trí, tên người phụ trách, IR/MIR hoặc công việc 4D. Tìm tiếng Việt không cần dấu. GUID IFC đầy đủ phân biệt chữ hoa và chữ thường.
- Kết hợp các bộ lọc trạng thái, ưu tiên, người phụ trách và **Chỉ hiện NCR quá hạn**. Hạn trùng hôm nay vẫn còn hiệu lực. Chỉ tính quá hạn với NCR đang mở hoặc chờ xác minh, theo ngày trên máy người dùng.
- Bấm mã IR/MIR trong dòng NCR để về phiếu gốc. Mở **Chi tiết** để xem minh chứng và lịch sử xử lý.
- Trong từng dòng chọn xuất Excel hoặc xem trước rồi in, có thể lưu PDF bằng hộp thoại in. Báo cáo có thông tin biên bản, liên kết mô hình nếu có, lịch sử xử lý và số ảnh. Xem ảnh đã nén trong ứng dụng.
