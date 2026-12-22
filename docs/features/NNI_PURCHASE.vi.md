# NNI-CDE · Đề nghị mua vật tư và phát hành đơn đặt hàng

Vào **BIM 5D → Mua sắm & kho** trong dự án. Người được phân quyền dự toán có thể lập và sửa bản nháp. Quản trị dự án kiểm tra, duyệt hoặc từ chối. Từng phiếu theo dõi một vật tư hoặc thiết bị, dùng VND và đơn vị của dòng giá đầu vào.

## Chuẩn bị

- Nhập vật tư, thiết bị và báo giá vào **Giá đầu vào**. Khai báo mã, quy cách, đơn vị, tên nhà cung cấp, giá và cước theo một đơn vị. Gắn dòng giá dự toán vào hao phí của công tác. Có thể thêm các báo giá khác mà không đưa tất cả vào hao phí.
- Kiểm tra từng phiên bản báo giá và cơ sở tính thuế. **Giá giao** bằng đơn giá cộng cước, phụ phí mỗi đơn vị. Phần mềm không tự cộng thêm thuế khi lập đơn.
- Mỗi loại phiếu trong dự án dùng mã riêng, kể cả phiếu đã từ chối. Ngày lập phải từ ngày chứng từ được duyệt gần nhất của sổ trở đi. Ngày cần hàng và ngày hẹn giao phải từ ngày lập phiếu trở đi.

## Lập đề nghị

Chọn **Đề nghị mua → Lập đề nghị mua**. Nhập số chứng từ, ngày lập và ngày cần hàng. Chọn vật tư theo đúng đơn vị và dòng dự toán, sau đó chọn nguồn khối lượng.

| Nguồn | Cách xác định khối lượng |
| --- | --- |
| Hao phí dự toán | Tính tổng khối lượng công tác nhân hao phí và hệ số. Ô khối lượng gợi ý phần còn lại sau khi trừ các đề nghị đã duyệt của dòng giá. Có thể nhập riêng lượng cần mua đợt này. |
| Khối lượng IFC | Chọn phiên bản mô hình, dòng BOQ đã đo được và nhập mức hao phí cho một đơn vị của dòng đó. Lượng đề nghị bằng khối lượng BOQ nhân hao phí, làm tròn đến sáu chữ số thập phân. |

Ví dụ, BOQ có 40 m² tường, định mức 80 viên gạch/m². Phần mềm tính 3.200 viên. Hệ số khởi tạo là 1. Kiểm tra đúng công tác và hệ số trước khi lưu. Khi dùng BOQ, kết quả tính trên cả dòng được chọn. Đối chiếu các đề nghị trước để tránh mua trùng. Nếu cần chia việc mua theo đợt, lập nhiều đơn từ cùng một đề nghị đã duyệt.

Nhập số lượng dương, tối đa sáu chữ số thập phân, dùng dấu phẩy hoặc dấu chấm làm dấu thập phân và bỏ dấu phân cách hàng nghìn. Với đầu vào thiếu đơn giá hoặc chưa có nhu cầu dự toán đầy đủ, kiểm tra cảnh báo và bổ sung căn cứ trước khi duyệt. Ghi giải trình khi vượt định mức. Bấm **Lưu bản nháp**.

## Chọn nhà cung cấp và lập đơn

1. Sau khi duyệt đề nghị, mở **Đơn đặt hàng → Lập đơn đặt hàng**. Chọn đề nghị và nhập lượng của đợt đặt hàng. Tổng lượng đã duyệt của các đơn không được vượt lượng đã duyệt trên đề nghị.
2. Bảng so sánh xếp giá giao từ thấp đến cao, kèm giá gốc, cước và chênh lệch theo đơn vị. Đối chiếu nhóm vật tư hoặc thiết bị, mã và đơn vị. Với vật tư thiếu mã, phần mềm đối chiếu tên giữa các dòng cùng thiếu mã. Kiểm tra quy cách thực tế, hiệu lực, thuế và điều kiện giao hàng trước khi chọn.
3. Chọn một dòng báo giá hoặc **Nhập giá thỏa thuận riêng**. Khi nhập tay, điền nhà cung cấp, giá và cước. Cần giải trình khi nhập tay, chọn giá cao hơn mức thấp nhất hoặc vượt dự toán. Giá của đề nghị lúc duyệt và giá của dự toán hiện hành được hiển thị riêng.
4. Ghi địa điểm giao, điều khoản và nội dung cần thông báo cho nhà cung cấp vào **Địa điểm giao và điều kiện đặt hàng**. Ghi chú và giải trình nội bộ chỉ dùng để đối chiếu trong dự án.
5. Lưu nháp. Quản trị dự án chọn **Duyệt**, kiểm tra số liệu, đánh dấu xác nhận rồi bấm **Duyệt và phát hành**. Khi từ chối phải nêu lý do.

## Xuất đơn và theo dõi

Trên dòng đơn đã duyệt, chọn **Xuất Excel** hoặc **In / Lưu PDF**. Hồ sơ gồm giá trị dòng hàng, điều kiện đặt hàng và thông tin duyệt. Bản in có chỗ ký cho hai bên. Phần mềm không tự gửi đơn, ký số hoặc chuyển tiền. Kiểm tra bản xuất và thực hiện quy trình phát hành của dự án.

Chỉ chứng từ đã duyệt cập nhật số liệu. Dùng **Kho công trường** để nhận hàng theo đơn, **Chi trả nhà cung cấp** để ghi thực chi. **Tổng quan** tổng hợp các cam kết và đối chiếu dự toán. Bấm **Chi tiết** để xem giá và phiên bản tại lúc duyệt. Liên kết BOQ mở bảng hiện hành của phiên bản IFC đã chọn, có thể khác bản BOQ được ghi trên phiếu.

Nếu sổ, dự toán hoặc BOQ vừa thay đổi, làm mới và kiểm tra lại bản nháp. Chọn lại báo giá hoặc nguồn BOQ khi cần, lưu nháp rồi mới duyệt. Quyền xem phiên bản mô hình, BOQ và tệp báo giá được kiểm tra riêng.
