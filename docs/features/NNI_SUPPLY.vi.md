# NNI-CDE · Mua sắm và kho công trường

Mở **BIM 5D → Mua sắm & kho**. Sổ theo dự án, dùng VND và đơn vị của từng vật tư hoặc thiết bị. Người phụ trách dự toán lập và sửa nháp. Quản trị dự án duyệt hoặc từ chối. Các tổng chỉ tính phiếu đã duyệt. Mỗi quyết định lưu người thực hiện, thời điểm và căn cứ.

## Từ nhu cầu đến thực chi

1. Trong **Giá đầu vào**, khai báo vật tư, thiết bị và giá nhà cung cấp. Chọn một dòng làm căn cứ hao phí cho mỗi công tác. Ví dụ, 100 m² tường dùng 80 viên/m² tạo nhu cầu 8.000 viên. Mỗi dòng giá có mã định danh riêng, kể cả khi nhiều dòng trùng mã vật tư.
2. [Lập đề nghị mua](NNI_PURCHASE.vi.md) từ hao phí hoặc chọn phiên bản IFC, dòng BOQ và hệ số quy đổi. Ví dụ, 33 m² tường nhân 80 viên/m² tương ứng 2.640 viên. Kiểm tra các đề nghị trước nếu khối lượng đã có trong dự toán.
3. Trong **Đơn đặt hàng**, so sánh đơn giá giao tận công trường. Mỗi đề nghị hoặc đơn theo dõi một vật tư hoặc thiết bị. Có thể chia một đề nghị thành nhiều đơn. Sau duyệt, xuất đơn ở đúng dòng. Ứng dụng không tự gửi đơn đến nhà cung cấp.
4. Vào [Kho công trường](NNI_STOCK.vi.md) để nhập hàng theo từng đợt, cấp phát theo tầng, khu vực, cấu kiện IFC và kiểm kê. Mỗi phiếu xuất ghi một vị trí. Đối chiếu tồn kho theo từng đơn và từng kho.
5. Vào **Chi trả nhà cung cấp → Ghi nhận chi**. Chọn số đơn, nhập ngày, mã chứng từ và số tiền nguyên đồng. Xem số đã đặt, giá trị hàng đã nhận, số dư và khoản còn lại sau khi chi. Lưu nháp. Quản trị dự án đối chiếu chứng từ rồi duyệt hoặc ghi lý do từ chối. Có thể trả nhiều lần, tối đa bằng số dư của đơn. Khoản ứng trước vượt giá trị hàng thực nhận có cảnh báo riêng.
6. Vào **Tổng quan**. Chọn **Khối lượng vật tư** hoặc **Chi phí theo vật tư**. Tìm theo mã, tên hoặc đơn vị, lọc các dòng có cảnh báo. Bảng dưới tổng hợp tiền và số đơn giao thiếu, giao trễ theo tên nhà cung cấp. Đơn chưa giao đủ và đã qua ngày hẹn được tính trễ theo ngày địa phương của máy xem.

## Đối chiếu số liệu

| Chỉ tiêu | Cách tính |
| --- | --- |
| Dự toán | Tổng nhu cầu theo hao phí nhân đơn giá đến công trường của từng dòng giá hiện hành. Không gồm nhân công, ca máy hay phụ phí tổng hợp ở cấp công tác. |
| Đã đặt | Tổng giá trị đơn được duyệt, lấy khối lượng nhân đơn giá cộng cước cho mỗi đơn vị, làm tròn từng đơn đến đồng. |
| Thực chi | Tổng phiếu chi nhà cung cấp đã duyệt. |
| Còn phải trả theo đơn | Đã đặt trừ thực chi, kể cả hàng chưa giao. Chỉ tiêu này chưa xác định kỳ hạn thanh toán theo hóa đơn. |
| Chênh lệch | Đã đặt trừ dự toán. Số dương thể hiện phần vượt dự toán. |
| Tồn | Tổng nhập trừ tổng xuất cộng điều chỉnh kiểm kê. Không cộng số lượng khác đơn vị. |

Giao dịch mua vật tư độc lập với [sổ tài chính hợp đồng](NNI_FINANCE_REGISTER.vi.md). Nếu nhà thầu đã bao gồm vật tư trong hợp đồng, cần đối chiếu phạm vi trước khi tổng hợp để tránh ghi nhận một khoản chi hai lần. Phần mềm lưu chứng từ nội bộ, chưa kết nối ngân hàng, ký số hay hạch toán kế toán.

Khi thiếu khối lượng hoặc giá, tổng dự toán hiển thị dấu gạch ngang. Bổ sung dữ liệu nguồn trước khi so sánh. Thay đổi đơn giá cập nhật dự toán hiện hành và các giao dịch mới. Đơn đã duyệt giữ giá lúc phát hành. Nếu đã duyệt mua, hãy tạo dòng mới khi cần đổi loại, mã, đơn vị hoặc tên vật tư chưa có mã. Có thể nhận và cấp phát đơn cũ ngay cả khi đã xóa dòng nguồn khỏi bảng giá.

## Kiểm soát và báo cáo

- Mã chứng từ duy nhất trong từng loại, kể cả phiếu đã từ chối. Ngày lập phải từ ngày chứng từ đã duyệt gần nhất của sổ. Chỉ duyệt sau khi kiểm tra kỹ vì phiếu đã xử lý không sửa được.
- Ghi giải trình khi vượt định mức, vượt dự toán, kiểm kê chênh lệch, chọn giá cao hơn giá thấp nhất hoặc nhập giá riêng. Không thể đặt quá số đã đề nghị, nhập vượt đơn hay xuất vượt tồn.
- Khi hai người sửa cùng lúc, làm mới sau thông báo xung đột. Nếu thay đổi số liệu dự toán, hãy kiểm tra và lưu lại nháp đề nghị hoặc đơn trước khi duyệt. Kiểm kê lại khi tồn thay đổi.
- Quyền dự toán nằm trong **Giá đầu vào → Phân quyền**. Quyền xem BOQ, mô hình IFC và tệp báo giá được kiểm tra riêng. Dòng mua vẫn hiển thị số lượng và vị trí ghi trên phiếu cho người có quyền dự toán. Thông tin liên kết mô hình bị ẩn khi thiếu quyền tương ứng.
- Nút **Xuất Excel** hoặc **In / Lưu PDF** đầu trang xuất toàn sổ, kể cả những dòng đã lọc khỏi màn hình. Báo cáo có chín phần gồm tổng quan, nhà cung cấp, khối lượng, chi phí, đề nghị, đơn, kho, vị trí và nhật ký. Nhật ký có cả nháp và phiếu từ chối. Giữ báo cáo nội bộ vì chứa giá, lý do và mã định danh mô hình.

## Cập nhật máy chủ

Sao lưu dữ liệu trước khi cập nhật. Migration `0098_supply` tạo bảng `nni_supply` và khóa ngoại theo dự án. Khi chưa phát sinh chứng từ, sổ có phiên bản 0. Nâng cấp đồng bộ máy chủ, giao diện và gói dùng chung. Không tự tạo giao dịch từ phiếu thi công đã có.
