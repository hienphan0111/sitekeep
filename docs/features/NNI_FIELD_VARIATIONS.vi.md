# NNI-CDE · Phát sinh và ngân sách hợp đồng

Mở **BIM 5D → Thi công**, chọn đúng hợp đồng đã chốt và đối chiếu số hồ sơ, tên hợp đồng và nhà thầu. Mỗi hợp đồng có sổ phát sinh và ngân sách riêng. Các thao tác không sửa khối lượng của hồ sơ gốc.

## Lập và duyệt phát sinh

1. Trong **Phát sinh**, chọn **Lập phát sinh**. Nhập mã duy nhất trong hợp đồng, nội dung, ngày và căn cứ. Mã của đề xuất đã từ chối vẫn được lưu. Ngày phát sinh phải từ ngày hợp đồng và không sớm hơn lần duyệt phát sinh hoặc nghiệm thu gần nhất theo ngày hồ sơ.
2. Để thay đổi một dòng có sẵn, tìm theo mã, tên hoặc hạng mục rồi chọn công tác. Danh sách chọn hiển thị tối đa 300 kết quả đầu. Kiểm tra đơn vị, đơn giá và khối lượng đã nghiệm thu. Nhập số dương để tăng, số âm để giảm, tối đa 6 chữ số thập phân. Chẳng hạn, khối lượng hiện hành là 120 m², đã nghiệm thu 90 m², nhập −20 để còn 100 m². Mức giảm tối đa là 30 m².
3. Để bổ sung công việc, chọn **Thêm công tác mới**. Chọn hạng mục, nhập mã mới trong hạng mục, tên, đơn vị, khối lượng dương và đơn giá trực tiếp. Công tác dùng các hệ số của hạng mục đã chọn. Mã cũ vẫn được giữ khi khối lượng giảm về 0.
4. Kiểm tra chênh lệch sau thuế, giá trị hợp đồng dự kiến và cảnh báo ngân sách. **Lưu chờ duyệt** tạo đề xuất, chưa thay đổi khối lượng được nghiệm thu. Người phụ trách dự toán có thể mở **Sửa đề xuất** khi còn chờ duyệt.
5. Quản trị dự án mở **Duyệt**, đối chiếu các dòng trước khi đánh dấu xác nhận và lưu. Nếu chọn **Từ chối**, phải nhập lý do. Đề xuất đã quyết định bị khóa. Để điều chỉnh tiếp, lập phát sinh mới với mã khác.

Giá trị trực tiếp từng dòng bằng khối lượng thay đổi nhân đơn giá. Chênh lệch sau thuế bằng tổng hợp đồng sau thay đổi trừ tổng trước thay đổi, có tính hệ số hạng mục. Các khoản điều chỉnh cố định của hợp đồng được giữ nguyên. Đề xuất chờ duyệt được tính lại trên số liệu hiện hành. Nếu một kỳ nghiệm thu hoặc phát sinh khác vừa được duyệt, cần kiểm tra lại giới hạn khối lượng trước khi duyệt tiếp.

## Theo dõi ngân sách

- Mở **Ngân sách**. Quản trị dự án chọn **Đặt ngân sách**, nhập hạn mức bằng đồng nguyên, ghi căn cứ và lưu. **Điều chỉnh ngân sách** cho phép cập nhật số tiền hoặc **Gỡ hạn mức**. Hạn mức 0 đồng vẫn có hiệu lực.
- Số còn lại bằng hạn mức trừ tổng hợp đồng sau thuế đã gồm các phát sinh được duyệt. Nếu tổng lớn hơn hạn mức, giao diện hiển thị số vượt. Cảnh báo không chặn quyền duyệt phát sinh. Hạn mức này độc lập với ngân sách BOQ của mô hình IFC.
- **Lịch sử ngân sách** lưu các lần đặt, thay đổi và gỡ hạn mức cùng người thực hiện, thời điểm và lý do. Bảng **Đối chiếu khối lượng hợp đồng** cho biết lượng gốc, chênh lệch, hiện hành, đã nghiệm thu và còn lại. Dùng **Chỉ dòng thay đổi** để xem riêng các dòng có khối lượng khác ban đầu.
- Theo dõi [nghiệm thu và thanh toán](NNI_FIELD_PAYMENTS.vi.md) sau khi duyệt phát sinh. Các kỳ đã duyệt giữ nguyên giá trị.
