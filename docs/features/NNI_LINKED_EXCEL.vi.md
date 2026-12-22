# BIM 5D · Xuất dự toán Excel có công thức

Trong **BIM 5D**, chọn **Excel có công thức** sau khi lưu dữ liệu. Tên tệp gồm mã dự án và số bản dự toán. Mở trang **TH chi phí XD** để đối chiếu tổng dự toán với màn hình NNI-CDE. Các giá trị tiền tính bằng đồng Việt Nam.

## Thay đổi một phương án

1. Sửa các ô chữ xanh dương trên nền xanh nhạt. Nếu cần thử giá khác, nhập giá trước VAT ở cột F của **Giá tháng** và cước ở cột E. Giá hiện trường ở cột G bằng tổng hai khoản. Với ca máy có công thức, sửa thông số ở **Máy**.
2. Kiểm tra đơn vị, hao phí và hệ số ở **HaoPhiVatTu**. Mỗi dòng liên kết với một dòng đầu vào riêng, kể cả khi trùng mã. Nhập khối lượng công tác ở cột E của **Giá tổng hợp**.
3. Kiểm tra tỷ lệ bổ sung ở **Đơn giá chi tiết** và các hệ số ở **HSXL**. Tại **HSXL**, gõ `5%`. Tại **Máy** và **Đơn giá chi tiết**, gõ `5` cho mức năm phần trăm.
4. Xem lại trang **THKP hạng mục** rồi đối chiếu **TH chi phí XD**. Tổng dự toán được làm tròn một lần sau khi cộng các hạng mục chưa làm tròn. Cộng thủ công các hạng mục đã làm tròn có thể lệch vài đồng.

| Trang tính | Nội dung |
|---|---|
| TH chi phí XD | Chi phí từng hạng mục và tổng dự toán toàn dự án |
| THKP hạng mục | Chi phí trực tiếp, chi phí chung, chi phí khác, thu nhập chịu thuế tính trước, VAT và chi phí lán trại |
| Giá tổng hợp | Khối lượng, đơn giá và thành tiền công tác theo vật liệu, thiết bị, nhân công và ca máy |
| Đơn giá chi tiết | Hao phí nhân hệ số và giá hiện trường, cộng chi phí bổ sung theo nhóm |
| HaoPhiVatTu | Khối lượng công tác nhân định mức và hệ số tiêu hao |
| Tổng hợp VT | Nhu cầu và giá trị theo từng dòng giá, chưa bao gồm khoản bổ sung theo tỷ lệ |
| Giá tháng | Mã, quy cách, đơn vị, cước, đơn giá, nhóm, nhà cung cấp, ngày giá, nguồn và ghi chú |
| Máy | Giá ca máy làm tròn đến đồng từ khấu hao, sửa chữa, chi phí khác, nhiên liệu và nhân công vận hành |
| HSXL | Tỷ lệ chi phí, cơ sở tính và thuế suất của từng hạng mục |

**Ô trống và số 0 có ý nghĩa khác nhau.** Nếu một công tác thiếu giá, thiếu khối lượng hoặc chưa có thành phần hao phí, thành tiền và tổng liên quan để trống. Chỉ nhập số 0 khi đã xác nhận giá trị bằng 0. Bổ sung hạng mục, dòng giá và thành phần hao phí trong NNI-CDE rồi xuất lại để giữ đúng liên kết.

## Nhập lại và bảo vệ dữ liệu

- Tệp được tạo trong trình duyệt. Tệp có chứa giá, tên nhà cung cấp và ghi chú. Chỉ chia sẻ cho người có quyền xem thông tin đó. Bản xuất không kèm tệp báo giá gốc, tài khoản thành viên, khóa kết nối hay đường dẫn tải nội bộ.
- Thay đổi trong Excel chỉ tác động đến bản tải xuống. Khi cần nhập lại, giữ nguyên tên trang tính, tiêu đề cột, thứ tự hàng và công thức. Cho Excel tính lại toàn bộ rồi lưu dưới dạng XLSX. Trong **Giá đầu vào**, dùng **Nhập PDF / Excel** và kiểm tra bản xem trước. Phần mềm đọc giá trị đã lưu trong tệp.
- **Nhập cả dự toán** chỉ khả dụng khi phần mềm đối chiếu được các công tác và tổng hạng mục của bản đủ dữ liệu. Nếu không khớp, kiểm tra các ô trống, cước và liên kết định mức. Chỉ ghi các dòng giá đã kiểm tra. Với ca máy, phần mềm giữ bộ thông số khi tính lại khớp với giá đã lưu.
- Nhập lại tạo dữ liệu bổ sung và lấy tệp Excel đã nhập làm nguồn. Để thử phương án mà không cộng trùng chi phí, dùng một dự án thử trống. Để trống nhà cung cấp và ngày áp dụng chung khi muốn giữ thông tin riêng từng dòng trong tệp.
- Giới hạn bộ đọc báo giá là 25 MB mỗi tệp, 30.000 hàng mỗi trang tính, 256 cột và 600.000 ô dữ liệu cho cả tệp. Máy chủ có thể áp dụng giới hạn thấp hơn. Bản xuất là ảnh chụp dự toán tại lần lưu được chọn, không bao gồm thư viện định mức chưa dùng, lịch sử giá hoặc hồ sơ hợp đồng.
