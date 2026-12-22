# NNI-CDE · Kho công trường

Vào **BIM 5D → Mua sắm & kho → Kho công trường**. Mỗi dòng tồn kho theo dõi một [đơn đặt hàng](NNI_PURCHASE.vi.md) đã duyệt tại một kho. Nếu cùng vật tư thuộc hai đơn, chọn đúng đơn khi nhận, xuất hoặc đếm. Nhập số lượng theo đơn vị của dòng đặt hàng, tối đa sáu chữ số thập phân. Dùng dấu phẩy hoặc dấu chấm cho phần thập phân và bỏ dấu phân cách hàng nghìn.

## Nhận hàng

1. Chọn **Nhập kho**, nhập mã phiếu và ngày thực nhận. Chọn đơn còn hàng chưa giao.
2. Đối chiếu nhà cung cấp, vật tư, đơn vị và số lượng còn được nhận. Chọn tên kho đã có hoặc nhập tên kho mới. Dùng tên nhất quán để tránh chia nhầm số dư. Hệ thống gộp tên khác nhau về chữ hoa, chữ thường và khoảng trắng, đồng thời phân biệt dấu tiếng Việt.
3. Ghi số lượng thực nhận. Dùng phiếu riêng cho từng đợt giao hoặc từng kho. Tổng nhập ở mọi kho của đơn phải nằm trong số lượng đặt.
4. Kiểm tra tồn trước và sau phiếu, điền ghi chú và chọn **Lưu bản nháp**. Chỉ phiếu đã duyệt mới thay đổi tồn kho.

## Cấp vật tư theo tầng, khu vực và cấu kiện

- Chọn **Xuất kho**, nhập mã phiếu, ngày, đơn, kho và số lượng. Số lượng xuất phải nằm trong tồn hiện có của đúng đơn tại kho đã chọn.
- Với vị trí thủ công, ghi **Tầng** và **Khu vực**. Có thể ghi tên cao độ hoặc khu vực thi công phù hợp với quy ước công trường.
- Để gắn vật tư với mô hình, chọn **Phiên bản IFC**. Kiểm tra tên tệp, đường dẫn và số phiên bản. Tìm theo tên, loại, tầng hoặc GUID. Danh sách hiện tối đa 100 kết quả cùng cấu kiện đang chọn. Dán GUID đầy đủ để khớp chính xác chữ hoa và chữ thường.
- Chọn một cấu kiện. Nếu mô hình có thông tin tầng, phiếu dùng đúng tầng đó. Nếu thiếu, tự nhập tầng. Điền khu vực thi công và chọn **Xem trên mô hình** để đối chiếu. Tách thành nhiều phiếu khi cấp vật tư cho nhiều cấu kiện.
- Ghi rõ căn cứ nếu số lượng xuất lũy kế vượt định mức. Kiểm tra phiếu trước khi trình duyệt. Việc liên kết cần quyền truy cập phiên bản IFC tương ứng. Khi mô hình đang lập chỉ mục, chờ danh sách cập nhật.

## Kiểm kê

Chọn **Kiểm kê**, nhập mã phiếu, ngày, đơn đã nhận hàng và kho. Ghi **tổng số lượng đếm được** tại kho của riêng đơn đó. Có thể nhập 0 nếu đã hết hàng. Hệ thống lấy số đếm thực tế trừ tồn trước phiếu để xác định chênh lệch. Nếu có chênh lệch, nhập căn cứ giải trình.

Ví dụ, đơn đặt 100 kg đã giao 70 kg vào kho A và 20 kg vào kho B. Sau khi xuất 12 kg từ kho A, sổ của kho A còn 58 kg. Nếu đếm được 56 kg, nhập 56. Khi duyệt kiểm kê, kho A giảm 2 kg, kho B vẫn có 20 kg và đơn còn được nhận 10 kg. Chênh lệch kiểm kê không làm thay đổi số lượng nhà cung cấp đã giao hay khoản chi trả.

## Phê duyệt và tra cứu

Người có quyền dự toán có thể lập và sửa phiếu nháp. Quản trị dự án kiểm tra chi tiết, đánh dấu xác nhận khi duyệt hoặc ghi lý do từ chối. Mã phiếu phải duy nhất trong từng loại nghiệp vụ. Ngày phiếu phải từ ngày gần nhất đã duyệt trong sổ mua sắm trở đi. Nếu số tồn thay đổi trong lúc chờ duyệt kiểm kê, hãy đếm lại và cập nhật bản nháp. Phiếu đã xử lý được giữ nguyên.

| Bảng | Cách đọc |
| --- | --- |
| **Nhập, xuất và tồn kho** | Tồn bằng tổng nhập trừ tổng xuất cộng chênh lệch kiểm kê đã duyệt. Tìm theo đơn, vật tư, nhà cung cấp và lọc kho. |
| **Vật tư đã xuất theo vị trí** | Tổng hợp phiếu xuất đã duyệt theo đơn, kho, tầng, khu vực, phiên bản IFC và GUID. Chọn liên kết để mở đúng phiên bản và cấu kiện. |
| **Lịch sử phiếu kho** | Lọc loại phiếu và trạng thái. Mở **Chi tiết** để tra người lập, quyết định và số dư ghi trên phiếu. |

Bộ lọc kho và ô tìm kiếm đầu trang áp dụng cho cả ba bảng. Bộ lọc vị trí chỉ giới hạn bảng phân bổ và lịch sử phiếu. Xóa bộ lọc này để xem lại cả phiếu nhập và kiểm kê.
