# So sánh báo giá và theo dõi giá theo tháng

Trong dự án, mở **BIM 5D → So sánh giá**. Người phụ trách dự toán và quản trị viên có thể đối chiếu các nguồn giá của dự án. Nhập báo giá hoặc thêm dòng trong [Giá đầu vào](NNI_ESTIMATE.vi.md) trước khi so sánh.

## Chọn mốc và đối chiếu

1. Tìm theo mã, tên hoặc nhà cung cấp rồi chọn **Giá làm mốc**. Nếu danh sách dài, lọc để tìm trong 300 kết quả đầu. Khi cần đổi nguồn, chọn đúng dòng mà công tác đang sử dụng.
2. Kiểm tra nhóm, đơn vị, mã và tên quy cách. Phần mềm chỉ tự đối chiếu khi cả bốn trường khớp, có chuẩn hóa khoảng trắng, chữ hoa thường và cách ghi m²/m2, m³/m3. Hai dòng cùng thiếu mã vẫn có thể khớp khi ba trường còn lại trùng nhau. Mỗi dòng giữ nguyên nguồn riêng.
3. Nếu nhà cung cấp dùng mã khác hoặc đề xuất quy cách thay thế, chọn **Thêm phương án cùng nhóm và đơn vị**. Các phương án này được đánh dấu riêng. Đổi mốc sẽ bỏ các phương án đã thêm. Danh sách không tự đổi đơn vị như m sang 100 m.
4. Đối chiếu ngày áp dụng, tên nhà cung cấp, ghi chú và liên kết đến đúng phiên bản báo giá. Kiểm tra lại điều kiện giao hàng, thuế, thời hạn hiệu lực và yêu cầu kỹ thuật trong tệp nguồn.

**Giá hiện trường** bằng đơn giá trước thuế cộng cước và phụ phí cho một đơn vị. Chênh lệch bằng giá hiện trường của phương án trừ giá hiện trường làm mốc. Nếu mốc là 0 đồng, chỉ hiển thị chênh lệch bằng tiền. Dấu — biểu thị thiếu dữ liệu. Đơn giá 0 đồng vẫn được cộng cước.

Ví dụ, báo giá 100.000 đ/m³ cộng cước 20.000 đ/m³ có giá hiện trường 120.000 đ/m³. Một báo giá khác ghi 110.000 đ/m³ cộng cước 1.000 đ/m³. Giá thứ hai thấp hơn 9.000 đ/m³, tương ứng 7,5%. Nhãn **Thấp nhất** chỉ so các giá hiện tại có đủ số liệu trong danh sách đang xem, kể cả phương án thêm thủ công. Người phụ trách vẫn quyết định nguồn áp dụng.

## Đổi nguồn trong công tác

- Bấm **Xem tác động** ở phương án muốn dùng. Nút này dành cho giá làm mốc hiện tại đã gắn với công tác. Phương án thiếu đơn giá chưa thể áp dụng.
- Chọn từng công tác hoặc chọn tất cả công tác liên quan. Với phương án khác mã hoặc quy cách, xác nhận đã kiểm tra tính phù hợp. Xem thành tiền trực tiếp từng dòng và tổng dự toán trước, sau khi đổi. Tổng dự toán gồm các hệ số hạng mục, thuế và nhà tạm. Tổng có thể thiếu nếu còn dòng chưa đủ dữ liệu ở hạng mục khác.
- Bấm **Xác nhận đổi nguồn** để lưu. Mọi hao phí đang trỏ đến đúng dòng làm mốc trong công tác đã chọn sẽ chuyển sang nguồn mới, giữ nguyên mức hao phí và hệ số. Các công tác còn lại, bảng giá đầu vào, định mức mẫu và BOQ đã lưu giữ nguyên. Bấm **Hủy** để đóng mà không lưu. Nếu người khác vừa lưu, chọn **Làm mới** rồi đối chiếu lại.

## Đọc biểu đồ tháng

- Mỗi thanh ứng với một giá hiện trường. Có thể lọc theo nguồn. Phần mềm nhóm theo tên nhà cung cấp hoặc căn cứ đã nhập. Khi để trống, hệ thống dùng tệp gốc nếu có, sau cùng dùng từng dòng giá riêng. Nên ghi tên nhà cung cấp nhất quán giữa các đợt nhập.
- Tháng lấy theo ngày áp dụng. Nếu thiếu, hệ thống dùng ngày tải đúng phiên bản tệp lên theo giờ Việt Nam, có nhãn **Theo ngày tải lên**. Dòng thiếu cả hai ngày mang nhãn **Chưa có ngày** và không vẽ thanh. Thời điểm lưu dự toán không thay cho ngày báo giá.
- Cột **So với tháng trước** đối chiếu với ngày cuối có dữ liệu trong tháng liền trước của cùng nguồn, nhóm, mã, quy cách và đơn vị. Khi tháng trước trống, thiếu giá hoặc ngày đối chiếu có nhiều mức giá, hệ thống để dấu —. Các giá cùng tháng được giữ riêng.
- Các lần sửa lưu lại giá cũ. Dòng đã xóa ghi số bản xóa. Bật **Chọn mốc từ lịch sử** để đối chiếu giá cũ, kể cả khi không còn giá hiện tại cùng quy cách. Để thay nguồn cần quay lại mốc hiện tại.
- Với dự án nâng cấp, lịch sử bắt đầu từ bảng giá còn lưu tại thời điểm cập nhật. Hệ thống không khôi phục được các thay đổi đã mất trước đó. Nếu không tải được lịch sử hoặc lịch sử lệch phiên bản, phần so sánh chỉ dùng giá hiện tại. Chọn **Thử lại** hoặc **Làm mới** theo thông báo.
