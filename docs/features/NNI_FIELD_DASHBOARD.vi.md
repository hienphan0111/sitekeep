# NNI-CDE · Đối chiếu tiến độ 4D và chi phí 5D

Mở **BIM 5D → Thi công**, chọn hợp đồng đã chốt rồi mở **Tổng quan 4D–5D**. Kiểm tra số hồ sơ, tên hợp đồng và nhà thầu trước khi đối chiếu. Đơn vị tiền là VND.

## Giá trị thực hiện và ngân sách

Bảng đầu trang dùng toàn bộ chứng từ đã duyệt của hợp đồng đang chọn. Bản nháp và chứng từ bị từ chối không ảnh hưởng đến số liệu. Thay đổi lựa chọn IFC chỉ cập nhật phần đối chiếu bên dưới.

| Chỉ tiêu | Cách đọc |
| --- | --- |
| Hợp đồng gốc | Giá trị tại thời điểm chốt hồ sơ hợp đồng. |
| Sau phát sinh | Giá trị gốc cộng các phát sinh tăng và trừ các phát sinh giảm đã duyệt. |
| Đã nghiệm thu | Tổng giá trị các kỳ nghiệm thu đã duyệt. Phần chưa nghiệm thu bằng giá trị sau phát sinh trừ tổng đã nghiệm thu. |
| Thực chi ròng | Tiền đã trả trực tiếp theo kỳ cộng tạm ứng và khoản giữ lại đã trả, trừ hoàn ứng trực tiếp. |
| Còn phải trả sau giảm trừ | Giá trị nghiệm thu trừ tiền đã trả theo kỳ, thu hồi qua đề nghị, giữ lại, khấu trừ khác và thuế khấu trừ. |
| Ngân sách | So sánh ngân sách hiện tại của hợp đồng với toàn bộ giá trị đã cam kết sau phát sinh. Cảnh báo hiển thị cả số tiền vượt ngân sách. |

Ngân sách chưa thiết lập sẽ không có tỷ lệ. Nếu đặt ngân sách bằng 0, mọi cam kết dương đều được báo vượt và hệ thống chỉ hiện chênh lệch bằng tiền.

## Đối chiếu theo ngày chốt tiến độ

1. Tại **Phiên bản IFC để đối chiếu**, chọn đúng tên tệp, thư mục và phiên bản. Lựa chọn chỉ dùng cho lần xem, không tạo liên kết cố định với hợp đồng.
2. Kiểm tra ngày chốt 4D, số bản tiến độ và số bản đơn giá. Có thể mở [tiến độ 4D](NNI_TIMELINE.vi.md) hoặc [khối lượng IFC](NNI_BOQ.vi.md) để xem dữ liệu nguồn. Sau khi cập nhật, chọn **Làm mới** trong phần đối chiếu.
3. Kiểm tra số công việc đã xong, số công việc chậm và số cấu kiện đã gắn lịch. Công việc chậm là công việc có tỷ lệ thực hiện thấp hơn tỷ lệ kế hoạch tại ngày chốt.
4. Cột **BOQ đã gắn lịch** dùng khối lượng của đúng phiên bản IFC và **đơn giá BOQ hiện tại**. Kế hoạch phân bổ giá trị từng công việc đều theo các ngày từ bắt đầu đến kết thúc. Thực hiện lấy giá trị gắn với công việc nhân tỷ lệ hoàn thành. Chênh lệch âm cho biết giá trị thực hiện thấp hơn kế hoạch. Phần chưa gắn lịch được nêu riêng.
5. Cột **Hợp đồng đến ngày chốt 4D** chỉ cộng các chứng từ đang ở trạng thái đã duyệt có ngày chứng từ bằng hoặc trước ngày chốt. Vì căn cứ vào ngày chứng từ, một chứng từ phê duyệt muộn có thể làm thay đổi kết quả khi xem lại kỳ cũ. Nếu ngày chốt trước ngày hợp đồng, hệ thống báo chưa có căn cứ đối chiếu.

**Hai cột có thể khác phạm vi.** BOQ có thể chỉ bao gồm một phần mô hình và chi phí trực tiếp. Hợp đồng có thể bao gồm nhiều mô hình, thuế, chi phí khác và điều chỉnh. Chỉ cộng trừ hoặc suy ra tỷ lệ sau khi kiểm tra các bên dùng cùng phạm vi. Việc chọn mô hình không phân bổ khoản thanh toán cho từng cấu kiện.

## Đọc biểu đồ tháng

Mỗi tháng có chứng từ đã duyệt hiển thị ba thanh lũy kế cho giá trị hợp đồng sau phát sinh, nghiệm thu và thực chi ròng. Các thanh trong cùng trang dùng chung thang tiền. Mở **Xem số liệu từng tháng** để xem riêng phần phát sinh, nghiệm thu và thực chi ròng trong tháng. Thực chi tháng có thể âm khi nhà thầu hoàn ứng. Tháng được xác định theo ngày ghi trên chứng từ. Trang đầu hiển thị tối đa 12 tháng gần nhất có hoạt động.

Ví dụ, tháng 1 có nghiệm thu 100 triệu đồng. Tháng 2 thanh toán 60 triệu đồng cho kỳ đó. Ở ngày chốt 31/01, phần hợp đồng hiển thị 100 triệu đồng đã nghiệm thu và 0 đồng đã thanh toán. Trên bảng hiện tại, phần đã nghiệm thu chưa trả còn 40 triệu đồng.

## Khi thiếu số liệu

- Không có mô hình trong danh sách thì kiểm tra quyền xem tệp và việc xuất IFC của dự án.
- Chưa có lịch thì nhập và lưu tiến độ cho đúng phiên bản. Gắn cấu kiện với công việc trước khi đánh giá dòng tiền. Khi mô hình đang lập chỉ mục, đợi xử lý xong rồi chọn **Làm mới**.
- Nếu BOQ thiếu khối lượng, đơn giá hoặc ánh xạ, kiểm tra các dòng cần xử lý tại **Khối lượng IFC**. Khi không có quyền xem đơn giá BOQ, bảng vẫn có thể hiển thị số công việc và số liệu hợp đồng theo quyền hiện có.
- Không có ngày chốt hay lịch hợp lệ thì không quy đổi dữ liệu thiếu thành giá trị thực hiện bằng 0.
