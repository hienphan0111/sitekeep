# NNI-CDE · Thư viện định mức và gợi ý mã cho cấu kiện

## Lập thư viện dự án

Trong **BIM 5D → Định mức**, quản trị viên hoặc người được giao phụ trách dự toán quản lý hai bộ môn **Xây dựng** và **Cơ điện (MEP)**. Thư viện ban đầu trống. Người phụ trách cần kiểm tra căn cứ áp dụng, quy cách và đơn vị của từng định mức.

1. Chuẩn bị các dòng **Giá đầu vào**. Để tận dụng một dự toán Excel, thực hiện [nhập cả dự toán theo mẫu](NNI_ESTIMATE.vi.md) trước.
2. Chọn **Lấy từ công tác dự toán**, chọn bộ môn đích và hạng mục nguồn, rồi đánh dấu các công tác cần dùng. Ô chọn tất cả áp dụng cho mọi trang khớp bộ lọc. Đổi bộ môn hoặc hạng mục sẽ bỏ lựa chọn. Khi nhập, hệ thống giữ tên hạng mục, phiên bản dự toán và số dòng nguồn nếu có.
3. Để tự lập định mức, chọn **Tạo định mức**. Điền mã, tên và đơn vị. Ghi căn cứ, thêm ít nhất một hao phí, kiểm tra hệ số và các tỷ lệ chi phí khác. Để giới hạn gợi ý theo cấu kiện, nhập các lớp IFC cách nhau bằng dấu phẩy, chẳng hạn `IfcWall, IfcSlab`.
4. Mở **Chi tiết** để kiểm tra, thay nguồn giá, sửa hoặc xóa định mức. Dùng **Nhân bản** khi cần một biến thể. Nên ghi rõ quy cách hoặc căn cứ để phân biệt những dòng cùng mã.
5. Chọn **+ Công tác**, kiểm tra hạng mục, nhập khối lượng và lưu. Nếu dự án chưa có hạng mục, tạo hạng mục trước. Bỏ trống khối lượng sẽ để thành tiền ở trạng thái chưa xác định.

Khi nhập từ hạng mục, hệ thống bỏ qua công tác chưa có hao phí và gộp những dòng cùng bộ môn có cùng mã, tên, đơn vị, nguồn đầu vào, hao phí, hệ số và tỷ lệ. Các biến thể khác nhau được giữ riêng. Giới hạn mỗi dự án là 5.000 định mức, mỗi định mức có tối đa 500 hao phí và 16 lớp IFC.

Đơn giá trực tiếp tính theo giá hiện trường, hao phí, hệ số và tỷ lệ khác của từng nhóm nguồn lực. Giá đầu vào thay đổi sẽ tính lại cả định mức lẫn công tác dùng nguồn đó. Công tác đã tạo giữ bản sao hao phí ngay cả khi định mức gốc bị sửa hoặc xóa. Chỉ các công tác trong dự toán mới tham gia tổng hợp khối lượng và chi phí.

## Gán mã cho một cấu kiện

1. Với mô hình Revit, xuất IFC và đưa phiên bản cần tính lên dự án. Trong **BIM 5D → Khối lượng IFC**, chọn tệp và phiên bản rồi bấm **Bóc khối lượng**. Quản trị viên cần quyền xem mô hình tương ứng.
2. Mở **Đơn giá và ánh xạ IFC → Đơn giá → Lấy từ dự toán → Gợi ý mã theo cấu kiện Revit / IFC**. Chọn cấu kiện trong báo cáo đang xem. Có thể tìm theo lớp IFC, loại, vật liệu, tên, tầng hoặc GlobalId.
3. Chọn một gợi ý. Đối chiếu lý do khớp, nguồn giá, loại vật liệu, quy cách, đơn vị và khối lượng. Với đơn giá tính cho 100 m², hệ thống chia cho 100 rồi làm tròn đến đồng trên mỗi m².
4. Kiểm tra mã BOQ rồi bấm **Gán mã vào bản nháp**. Nếu mã dùng chung đã có giá, nguồn hoặc đơn vị khác, nhập mã mới. Chọn **Gán riêng** để rà lại trước khi **Lưu thiết lập**. Chọn **Hủy** để bỏ các thay đổi chưa lưu.

Mỗi GlobalId chỉ được gán một mã. Gán riêng có ưu tiên cao hơn quy tắc dùng chung và áp dụng cho cùng GlobalId trên các phiên bản của tệp. Để đổi mã đã gán riêng, mở **Gán riêng**. Để bỏ gán, chọn **Tự động**. Giá đã chuyển sang BOQ giữ nguyên cho đến khi người có quyền cập nhật. Xem thêm [phạm vi áp dụng và quy tắc IFC](NNI_BOQ.vi.md).

## Cách xếp hạng và giới hạn

- Hệ thống đối chiếu tại trình duyệt trên dữ liệu IFC đã lập chỉ mục, công tác dự toán và định mức của dự án. Tệp RVT cần được xuất sang IFC. Gợi ý dựa trên quy tắc, người phụ trách quyết định mã cuối cùng.
- Ưu tiên định mức đã khai báo đúng lớp IFC. Khi có khai báo, loại bỏ lớp không khớp. Khi để trống, hệ thống dùng từ khóa của các lớp phổ biến và đối chiếu loại cấu kiện, vật liệu, tên với mã và tên công tác. Chỉ trùng vật liệu chưa đủ để gợi ý.
- Bỏ qua GlobalId trùng, không hợp lệ hoặc đã gán riêng. Chỉ gợi ý đơn giá tính được cho cái, m, m², m³ hoặc bội số rõ ràng với số đo tương ứng lớn hơn 0. Với đơn vị cái, mỗi cấu kiện tính một cái. Hệ thống không tự suy ra khối lượng theo kg, tấn hay ca máy từ thể tích mô hình.
- Danh sách chọn hiển thị tối đa 300 kết quả mỗi lần. Lọc thêm để tìm các dòng khác. BOQ hỗ trợ tối đa 1.000 đơn giá dùng chung và 2.000 gán riêng trên một tệp.
