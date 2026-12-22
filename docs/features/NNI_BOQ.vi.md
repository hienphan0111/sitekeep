# NNI-CDE · Bóc khối lượng và tính chi phí BIM 5D

## Mở báo cáo

1. Vào **BIM 5D → Khối lượng IFC**. Chọn tệp IFC và **Phiên bản** cần tính.
2. Chọn **Chỉ bản đang chọn** ở mục **So với** khi bóc riêng một phiên bản. Để tính chênh lệch, chọn phiên bản cũ hơn của cùng tệp ở **So với**.
3. Bấm **Bóc khối lượng**. Nếu máy chủ đang lập lại chỉ mục IFC, trang sẽ thử lại tự động trong vài phút.

Quản trị viên dự án có thể cấu hình đơn giá, cấp quyền xem và lưu kết quả vào phiếu. Thành viên cần được cấp quyền xem chi phí trong dự án. Khi thành viên rời dự án, hệ thống thu hồi quyền này. Nếu họ tham gia lại, quản trị viên cần cấp lại quyền xem chi phí. Mọi người đều cần quyền xem tệp IFC trong thư mục tương ứng.

## Nhập đơn giá và ánh xạ IFC

Quản trị viên mở **Đơn giá và ánh xạ IFC**. Bấm **Lấy từ dự toán** để chuyển giá từ [dự toán và báo giá](NNI_ESTIMATE.vi.md). Danh mục công tác, quy tắc IFC và danh sách người xem dùng chung cho dự án. **Ngân sách và các gán riêng chỉ áp dụng cho các phiên bản của tệp IFC đang chọn.**

1. Trong **Đơn giá**, chọn **Thêm công tác** hoặc **Tạo mã từ lớp IFC**. Rà lại tên, đơn vị và mã được gợi ý. Nhập nguồn để người kiểm tra có thể đối chiếu.
2. Trong **Quy tắc IFC**, chọn mã công tác cho từng lớp. Có thể giới hạn theo loại cấu kiện, vật liệu hoặc cả hai. Quy tắc có nhiều điều kiện khớp hơn được ưu tiên.
3. Trong **Gán riêng**, tìm cấu kiện theo tên, tầng hoặc GlobalId. Mã gán riêng ưu tiên hơn mọi quy tắc và áp dụng cho cùng GlobalId qua các phiên bản. Chọn **Tự động** để gỡ gán riêng.
4. Trong **Ngân sách và quyền xem**, nhập ngân sách của tệp bằng VND nếu có và chọn thành viên được xem chi phí dự án.
5. Bấm **Lưu thiết lập**. Bảng khối lượng sẽ tự tính lại. Nếu người khác vừa lưu, tải lại thiết lập mới nhất và đối chiếu trước khi nhập lại thay đổi. Muốn xóa mã, hãy gỡ các quy tắc và gán riêng còn dùng mã đó, kể cả ở tệp khác.

**Mỗi cấu kiện chỉ được tính theo một mã công tác.** Nếu hai quy tắc cùng mức ưu tiên dẫn tới hai mã khác nhau, hãy bổ sung điều kiện hoặc gán riêng. Chẳng hạn, một tường vừa khớp quy tắc theo loại vừa khớp quy tắc theo vật liệu có thể cần quy tắc kết hợp cả hai.

### Dán bảng từ Excel

Trong **Đơn giá → Dán từ Excel**, sao chép các dòng dữ liệu, bỏ hàng tiêu đề và giữ đúng thứ tự cột như ví dụ sau.

| Mã | Tên | Đơn vị | Đơn giá | Nguồn | Lớp IFC | Loại | Vật liệu |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TUONG | Tường | m³ | 1000000 | Minh họa | IfcWall | | |
| SAN | Sàn | m³ | 2000000 | Minh họa | IfcSlab | | |

- Dùng phím Tab để phân cột nếu nhập bằng tay. Giữ ít nhất bốn cột đầu. Bốn cột cuối có thể để trống. Muốn tạo quy tắc theo loại hoặc vật liệu thì cần điền cả lớp IFC.
- Mã có 1–40 ký tự, bắt đầu bằng chữ hoặc số, dùng chữ A–Z, số 0–9 và các dấu `.`, `-`, `_`. Hệ thống coi hai mã chỉ khác chữ hoa và chữ thường là trùng nhau.
- Chọn **cái**, **m**, **m²** hoặc **m³**. Nhập đơn giá nguyên từ 0 đến 1.000.000.000.000 VND. **Để trống khi chưa biết giá. Nhập 0 khi xác nhận giá bằng 0 đồng.**
- Bấm **Thêm vào danh mục**, kiểm tra các dòng và quy tắc vừa thêm rồi **Lưu thiết lập**.

## Đọc kết quả và kiểm tra sai lệch

Biểu đồ **Giá trị theo mã** hiển thị tối đa sáu công tác có thành tiền lớn nhất. Trong **Bảng khối lượng**, đối chiếu khối lượng, đơn giá và thành tiền từng công tác. Bấm vào mã để xem các cấu kiện tương ứng. Trong **Cấu kiện**, chọn phiên bản, tìm theo tên hoặc GlobalId và đánh dấu **Cần kiểm tra** để xem riêng các dòng có lỗi. Xem thêm [cách đối chiếu hai phiên bản IFC](NNI_MODEL_COMPARE.vi.md) để kiểm tra hình học và vị trí.

- Mỗi cấu kiện tính theo cái có số lượng bằng 1. Thể tích cần lưới hình học kín. Diện tích là diện tích một mặt lưới. Chiều dài lấy theo trục hoặc đường quét IFC, nên với tường đùn đứng có thể là chiều cao. Kiểm tra cách đo trước khi áp đơn giá.
- Hệ thống làm tròn khối lượng từng cấu kiện đến 6 chữ số thập phân, cộng theo mã rồi nhân đơn giá và làm tròn thành tiền từng mã đến đồng. Hai phiên bản dùng cùng một bảng giá. **Chênh lệch bằng giá trị sau trừ giá trị trước**.
- Nếu một cấu kiện thiếu số đo cần thiết, cả mã có thể thiếu thành tiền. Khi thiếu mã, thiếu giá, có quy tắc xung đột, chỉ mục chưa đủ hoặc số liệu vượt giới hạn tính toán, hãy kiểm tra các dòng lỗi. Phần đã tính chỉ gồm các mã đủ dữ liệu. Khi một phiên bản chưa có tổng đầy đủ, hệ thống tạm ẩn chênh lệch.
- [Kiểm tra GlobalId](NNI_MODEL_QUALITY.vi.md) khi có cấu kiện thiếu hoặc trùng mã định danh. GlobalId trùng hoặc không hợp lệ ở một phiên bản bị loại trên cả hai phía. Đừng thay số đo thiếu bằng 0.
- Ngân sách được đối chiếu với tổng đầy đủ của phiên bản đang xét trên toàn tệp. Khi chi phí cao hơn ngân sách, hệ thống hiển thị số tiền vượt và chuyển thanh ngân sách sang màu đỏ.

Bấm **Xuất Excel** để đối chiếu số liệu hoặc **In / Lưu PDF** để lưu báo cáo. Bản xuất gồm toàn bộ phạm vi đang tính, kể cả các dòng đang ẩn do lọc. Excel có bảng khối lượng, tổng hợp và một trang cấu kiện cho từng phiên bản. Chỉ chia sẻ bản xuất với người được phép xem chi phí. Đơn giá do dự án nhập. Các số liệu trong ví dụ chỉ dùng để minh họa cách tính. NNI-CDE không cung cấp đơn giá chính thức. Cần kiểm tra lại trước khi dùng kết quả cho dự toán, nghiệm thu hoặc thanh toán.

## Lưu chi phí vào phiếu thay đổi

1. Vào **Phối hợp → Phiếu thay đổi**, mở [phiếu cần đối chiếu](NNI_DESIGN_CHANGES.vi.md) rồi chọn **Chi phí BIM 5D → Tính theo phiếu**. Ngoài quyền xem chi phí, bạn cần quyền xem phiếu, tệp IFC và mọi bản vẽ liên quan.
2. Kiểm tra đúng cặp phiên bản ghi trên phiếu. Báo cáo chỉ tính các GlobalId đã chọn trên phiếu, kể cả cấu kiện được thêm hoặc xóa. Ngân sách toàn tệp không áp dụng ở đây.
3. Khi có đủ tổng trước, tổng sau và chênh lệch, quản trị viên dự án có thể bấm **Lưu vào phiếu** nếu phiếu đang xét duyệt hoặc đã duyệt. Nếu phiếu hoặc bảng giá vừa thay đổi, mở lại phiếu và tính lại.

Ví dụ, với đơn giá minh họa ở trên, tường tăng 0,6 m³ và sàn tăng 1 m³ làm giá trị toàn tệp tăng 2.600.000 đồng. Nếu phiếu chỉ chọn tường đó, chênh lệch trên phiếu là **600.000 đồng**.

Mỗi phiên bản bảng giá chỉ lưu được một lần trên mỗi phiếu. Bản đã lưu giữ nguyên khối lượng, nguồn giá, đơn giá và thành tiền theo mã. Khi cần cập nhật, lưu thiết lập mới rồi tính và lưu thêm một bản. Thao tác này giữ nguyên ước tính ban đầu, số tiền đã duyệt và quyết định phê duyệt.

## Rà soát bằng AI

Trên máy cá nhân đã đăng nhập **Codex CLI** hoặc **Claude Code**, khởi động NNI-CDE bằng `.\tools\start-vi.ps1 -Cli`. Dùng phiên trình duyệt trên chính máy đó với tài khoản quản trị viên dự án đã chỉ định. Chọn **Rà soát bằng AI**, chọn công cụ và đọc bản xem trước.

**Chỉ xác nhận khi được phép gửi dữ liệu ra ngoài.** CLI chuyển câu hỏi, phạm vi tính, số lượng cấu kiện, thống kê lỗi và tổng khối lượng theo đơn vị đến nhà cung cấp AI. Ứng dụng loại trừ tệp IFC, tên, GlobalId, mã công tác, đơn giá và các khoản tiền. Sau 10 phút hoặc khi đổi công cụ, phạm vi, phiên bản IFC hay bảng giá, cần xem trước và xác nhận lại. Chính sách bảo mật của hệ thống, dự án hoặc tệp có thể chặn chức năng này.

AI chỉ hỗ trợ tìm biến động và dữ liệu thiếu. Đối chiếu gợi ý với mô hình và hồ sơ dự án. Kết quả không thay thế tư vấn tài chính hay quyết định phê duyệt.

## Trước khi nâng cấp máy chủ

Trước lần khởi động áp dụng bản cập nhật cơ sở dữ liệu `0094_boq`, dừng máy chủ và sao lưu cơ sở dữ liệu cùng kho tệp. Nếu chạy cục bộ theo cấu hình mặc định của `start-vi.ps1`, sao lưu toàn bộ thư mục `apps/server/data-dev-vi`.
