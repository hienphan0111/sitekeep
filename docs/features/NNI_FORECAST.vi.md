# NNI-CDE · Dự báo dòng tiền theo tiến độ 4D

Mở **BIM 5D → Thi công**, chọn hợp đồng đã chốt rồi mở **Dòng tiền**. Dự báo theo góc nhìn bên chi trả, đơn vị VND. Đây là kịch bản lập kế hoạch. Thay đổi các lựa chọn chỉ cập nhật lần xem hiện tại, không tạo chứng từ hay sửa dữ liệu dự án.

1. Chọn đúng phiên bản IFC, kiểm tra tên tệp, đường dẫn và phạm vi công việc so với hợp đồng. Hệ thống dùng tiến độ đã lưu của phiên bản đó. Khi IFC đang được lập chỉ mục, bảng sẽ thử lại.
2. Kiểm tra ngày chốt 4D, bản tiến độ, bản đơn giá nếu có và bản cập nhật hợp đồng. Số dư 5D gồm tất cả chứng từ đã duyệt hiện tại. Nếu có chứng từ sau ngày chốt, hãy cập nhật tiến độ trước khi dùng dự báo. Tháng chi có thể nằm trong quá khứ khi lịch cũ.
3. Chọn cách phân bổ và số ngày chờ thanh toán từ 0 đến 365. Giá trị khởi tạo 30 ngày chỉ là giả định có thể thay đổi.
4. Đối chiếu tổng dự kiến chi ròng với các khoản theo tháng và các khoản chưa có ngày chi. Có thể xuất Excel hoặc in và chọn lưu PDF. Báo cáo gồm tất cả các tháng, cả ngoài trang đang xem, thông tin phiên bản và giả định.
5. Dùng **Tải lại mô hình** để cập nhật lịch và BOQ. Dùng nút làm mới ở đầu mục Thi công khi số dư hợp đồng thay đổi, rồi chọn lại IFC.

## Cách tính

Giá trị phân bổ bằng giá trị hợp đồng sau phát sinh trừ phần đã nghiệm thu. Tổng giá trị BOQ có thể khác giá trị hợp đồng, kể cả khi mô hình đã gắn đủ đơn giá.

| Cách phân bổ | Cách xác định trọng số |
| --- | --- |
| Theo BOQ và tiến độ còn lại | Giá trị BOQ của các cấu kiện đã gắn với công việc nhân với tỷ lệ chưa hoàn thành. Giá trị BOQ chưa gắn với công việc được giữ nguyên làm trọng số của phần thiếu lịch. |
| Theo tiến độ, trọng số ban đầu bằng nhau | Mỗi việc lấy tỷ lệ chưa hoàn thành làm trọng số. Phương án này bỏ qua giá trị và phần chưa gắn lịch của BOQ. Chỉ chọn khi cách ước tính này phù hợp với phạm vi hợp đồng. |

Mỗi phần nhận tỷ lệ giá trị hợp đồng tương ứng với tỷ trọng của nó trong tổng trọng số. Việc hoàn thành 100% có trọng số bằng 0. Nếu BOQ thiếu đơn giá, bị giới hạn quyền hoặc công việc chưa xong thiếu liên kết có giá trị, bảng giữ phần chưa nghiệm thu ở mục **Thiếu lịch phân bổ**. Người dùng có thể chủ động chọn phương án theo tiến độ. Lịch trống, sai liên kết hoặc đã hoàn thành toàn bộ công việc đều không sinh tháng chi.

Với mỗi việc chưa xong, tính từ ngày bắt đầu theo lịch hoặc ngày sau ngày chốt, lấy ngày muộn hơn, đến hết ngày kết thúc. Chia đều theo ngày lịch rồi cộng thời gian chờ cho từng ngày để xác định tháng chi. Nếu ngày kết thúc trùng hoặc trước ngày chốt, phần tương ứng chuyển sang **Quá hạn thực hiện** cho đến khi lịch được cập nhật. Bảng cộng dồn và làm tròn đến đồng để giữ đúng tổng.

## Đối chiếu số dư

- Tạm ứng chưa thu hồi bằng tạm ứng đã chi trừ hoàn ứng trực tiếp và các khoản đã thu hồi qua hồ sơ được duyệt. Giả định thu hồi theo tỷ lệ trên toàn bộ giá trị chưa nghiệm thu, kể cả việc quá hạn và việc thiếu lịch. Phần vượt được ghi âm riêng để đối chiếu.
- Số dư đã nghiệm thu chưa trả đã trừ tiền trả trực tiếp, thu hồi, tiền giữ lại, giảm trừ và thuế theo hồ sơ đã duyệt. Tiền giữ lại chưa hoàn trả được cộng riêng. Cả hai khoản đều chưa có ngày chi trong dự báo này.
- Tổng dự kiến chi ròng bằng số tiền chưa nghiệm thu cộng số dư đã nghiệm thu chưa trả và tiền giữ lại chưa hoàn trả, rồi trừ tạm ứng chưa thu hồi. Dự báo chưa tính thuế, giảm trừ hoặc giữ lại sẽ phát sinh trong tương lai.
- Biểu đồ và cột lũy kế chỉ tính các tháng đã phân bổ. Tổng dự kiến chi ròng bằng lũy kế cuối cùng cộng số dư chưa có ngày chi.

Ví dụ, hợp đồng còn 100 triệu đồng chưa nghiệm thu và 30 triệu đồng tạm ứng chưa thu hồi. Nếu 40% trọng số có lịch, 40% quá hạn và 20% thiếu lịch, dự báo ròng lần lượt là 28, 28 và 14 triệu đồng. Cộng thêm 12 triệu đồng đã nghiệm thu chưa trả và 4 triệu đồng giữ lại, tổng dự kiến chi là 86 triệu đồng. Trong đó, 28 triệu đồng có lịch và 58 triệu đồng chưa có ngày chi.
