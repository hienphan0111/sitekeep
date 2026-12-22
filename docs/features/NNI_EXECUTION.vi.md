# NNI-CDE · Theo dõi chi phí thi công

Mở **BIM 5D → Thi công**. Chọn đúng số hợp đồng, nhà thầu và ngày ký. Cũng có thể vào **Hồ sơ chi phí**, mở hợp đồng đã chốt rồi chọn **Theo dõi thi công**. Mỗi hợp đồng có một sổ riêng, kể cả khi hai hợp đồng cùng xuất phát từ một dự toán.

Nếu chưa có hợp đồng, làm theo [quy trình hồ sơ chi phí](NNI_COST_CONTROL.vi.md) để lập và chốt dự toán, dự thầu rồi hợp đồng. Quản trị dự án phân quyền tại **BIM 5D → Giá đầu vào → Phân quyền**.

## Công việc theo vai trò

| Việc | Phụ trách dự toán | Quản trị dự án |
| --- | --- | --- |
| Xem số liệu, xuất báo cáo, lập quyết toán nháp | Có | Có |
| Tạo và sửa phiếu nháp | Có | Có |
| Duyệt hoặc từ chối, chốt hồ sơ | Không | Có |
| Đặt, đổi hoặc gỡ hạn mức | Không | Có |

Quyền xem mô hình, kế hoạch 4D và đơn giá BOQ được kiểm tra riêng. Người được quyền xem mô hình không tự có quyền đọc chứng từ hợp đồng.

## Các bước thực hiện

1. **[Ngân sách và Phát sinh](NNI_FIELD_VARIATIONS.vi.md)**. Đặt hạn mức và ghi căn cứ. Khi cần điều chỉnh, lập phiếu tăng, giảm khối lượng hoặc bổ sung công tác thuộc hạng mục hiện có. Phần mềm tính lại hệ số và thuế. Vượt hạn mức sẽ hiện cảnh báo để quản trị dự án quyết định.
2. **[Nghiệm thu](NNI_FIELD_PAYMENTS.vi.md)**. Nhập số biên bản, khoảng ngày và lượng hoàn thành riêng trong kỳ. Kiểm tra giá trị dự kiến trước khi lưu nháp. Chọn **Lấy hết phần còn lại** để nghiệm thu phần dư chính xác của một dòng, kể cả lượng có hơn sáu chữ số thập phân từ bảng nguồn.
3. **Thanh toán**. Chọn biên bản đã duyệt, nhập số chứng từ, ngày và số tiền. Có thể trả nhiều lần. Sau khi duyệt, tổng các lần trả cho một biên bản không vượt quá số đã nghiệm thu của biên bản đó. Đây là sổ ghi nhận chứng từ, không gửi lệnh thanh toán đến ngân hàng.
4. **[Tổng quan 4D–5D](NNI_FIELD_DASHBOARD.vi.md)**. Chọn phiên bản IFC tương ứng rồi đối chiếu khối lượng có lịch 4D và chứng từ hợp đồng đến ngày chốt tiến độ. Xem lịch sử lũy kế theo tháng để phát hiện thay đổi bất thường.
5. **Báo cáo**. Bấm **Xuất Excel** hoặc **In / Lưu PDF** để lưu báo cáo của hợp đồng đang chọn. Báo cáo có sáu phần gồm tổng hợp, khối lượng hợp đồng, lịch sử chứng từ, phát sinh, nghiệm thu và lịch sử ngân sách. Lịch sử hiển thị cả bản nháp và phiếu từ chối với trạng thái riêng. Số liệu tổng hợp chỉ lấy phiếu đã duyệt. Báo cáo là bản chụp tại thời điểm xuất và có thể chứa thông tin thương mại.
6. **Lập quyết toán từ nghiệm thu**. Sau ít nhất một biên bản đã duyệt, chọn nút này để tạo bản nháp theo các khối lượng được duyệt tính đến bản theo dõi đang xem. Tên, ngày, đối tác, ghi chú và nguồn dữ liệu được đưa vào **Hồ sơ chi phí**. Số tiền là giá trị đã nghiệm thu, bao gồm khoản đã trả. Kiểm tra các dòng chưa hoàn tất và khoản điều chỉnh trước khi chốt. Để lấy thêm kỳ duyệt sau đó, lập lại từ bản theo dõi mới. Bản nháp đã tạo không tự đồng bộ.

### Ví dụ đối chiếu

Với hợp đồng 11 triệu đồng và phát sinh được duyệt thêm 2,2 triệu đồng, giá trị mới là 13,2 triệu đồng. Nếu hạn mức là 12 triệu đồng thì cảnh báo vượt 1,2 triệu đồng. Hai kỳ nghiệm thu lần lượt 4,4 triệu và 3,3 triệu đồng cho tổng 7,7 triệu đồng. Đã trả 3,5 triệu đồng thì còn phải trả 4,2 triệu đồng. Bản quyết toán lập từ hai kỳ có giá trị 7,7 triệu đồng.

### Khi xử lý đồng thời

Mỗi lần lưu, máy chủ kiểm tra lại tư cách thành viên, quyền dự toán, phiên bản sổ và hạn mức của từng biên bản. Nếu ai đó vừa cập nhật, đóng hộp thoại, chọn **Làm mới** và kiểm tra lại số liệu. Phiếu đã duyệt hoặc từ chối được giữ nguyên. Mã chứng từ không trùng trong cùng loại và hợp đồng, kể cả khi đã từ chối. Các quyết định lưu tên người thực hiện và thời điểm. Số liệu đã duyệt không tự đổi theo giá đầu vào mới.

Hệ thống dùng VND và ghi nhận giá trị theo hợp đồng, chưa tách bảo hành, tạm ứng, thu hồi tạm ứng, khấu trừ hoặc bút toán kế toán. Áp dụng quy trình rà soát của dự án trước khi duyệt. Việc lập bản quyết toán không khóa sổ thi công.

## Cập nhật máy chủ

Sao lưu cơ sở dữ liệu và kho tệp, thử trên bản sao trước khi vận hành. Migration `0097_execution` tạo bảng theo hợp đồng đã chốt. Không tự tạo chứng từ từ hồ sơ cũ. Với hợp đồng chưa phát sinh nghiệp vụ, ngân sách chưa đặt và giá trị nghiệm thu, thanh toán đều bằng 0.
