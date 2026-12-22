# BIM 5D · Giá đầu vào và lập dự toán

Chọn **BIM 5D** trên menu bên trái của dự án. Có thể lập dự toán trước khi có mô hình IFC.

## Bắt đầu

1. Quản trị viên chọn **Phân quyền**, đánh dấu người phụ trách và lưu. Người được chọn có thể xem, nhập và sửa giá, dự toán và tải các báo giá trong dự án. Việc rời dự án thu hồi quyền này. Quyền xem bảng chi phí IFC được cấp riêng.
2. Trong **Giá đầu vào**, bấm **Nhập PDF / Excel**, chọn tệp và bấm **Lưu tệp và đọc giá**. Dùng PDF, XLS hoặc XLSX tối đa 25 MB mỗi tệp. Máy chủ có thể đặt giới hạn thấp hơn.
3. Xem lại từng dòng, đặc biệt là đơn vị, tiền tệ, dấu thập phân, giá trước thuế và quy cách. Điền nhà cung cấp hoặc căn cứ và ngày áp dụng. Đổi nhóm hay lọc dòng nếu cần. Chọn **Ghi … dòng giá** để lưu.
4. Chọn **+ Thêm giá** để nhập đơn giá từ định mức, nhập tay hoặc gắn tệp đã có. Trong **Chi tiết** có thể sửa đơn giá, cước, nguồn và ghi chú. Dòng thiếu giá hiện dấu “—”. Chỉ nhập 0 khi xác nhận giá bằng 0 đồng.
5. Mở **Đơn giá chi tiết** để lập hạng mục, công tác và hao phí. Mở **Tổng hợp vật tư** để kiểm tra nhu cầu đầu vào và **Dự toán hạng mục** để kiểm tra chi phí.

## Tệp báo giá

- Hệ thống lưu tệp trong **Dự toán → Báo giá** tại gốc hồ sơ dự án ngay khi bấm đọc. Đóng bản xem trước vẫn giữ tệp. Vào **Báo giá** để tải đúng phiên bản hoặc đọc lại. Tệp cùng tên và cùng nội dung với bản mới nhất dùng lại phiên bản đó. Khi nội dung thay đổi, hệ thống tạo bản mới.
- Quyền thư mục báo giá được quản lý riêng. Nếu thư mục cũ đã có hồ sơ, thư mục con hoặc cấu hình quyền, quản trị viên cần kiểm tra trước. Hệ thống tránh tự nhận quản lý thư mục này. Khôi phục đúng vị trí nếu đã di chuyển hoặc đổi tên thư mục được quản lý.
- Ưu tiên bảng có các cột mã, tên, đơn vị và đơn giá. Với Excel khác mẫu, chọn **Tự chọn trang tính và cột Excel**, nhập tên trang tính, hàng đầu, hàng cuối và các chữ cột. Phần mềm dùng giá trị lưu sẵn trong tệp. Hãy tính lại công thức và lưu Excel trước khi nhập. Không chạy macro hoặc cập nhật liên kết ngoài.
- Với PDF có chữ, phần mềm nhận diện cột dựa vào vị trí. Với PDF quét, máy chủ thử OCR tiếng Việt và tiếng Anh cục bộ trên tối đa bốn trang thiếu lớp chữ đầu tiên. Cần bật nhận dạng tài liệu trên máy chủ và trong dự án. Tách bản quét dài thành từng tệp nhỏ. Nếu OCR đọc sai, chỉnh lại khi xem trước hoặc thêm giá thủ công và gắn tệp nguồn. Luôn đối chiếu giá với báo giá gốc.
- Cùng mã vật tư có thể có nhiều tên, nhà cung cấp, quy cách và đơn giá. Hệ thống giữ từng dòng riêng. Khi có giá mới, mở **Hao phí** của công tác và chọn nguồn cùng nhóm, cùng đơn vị. Kiểm tra tên hàng và giá trị sau đổi. Chỉnh sửa trực tiếp giá đang dùng sẽ tính lại mọi công tác có tham chiếu đến dòng đó.

## Nhập dự toán Excel theo mẫu

Nếu tệp có cùng bố cục được hỗ trợ, **Nhập cả dự toán** xuất hiện sau khi phần mềm khớp từng công tác và tổng hạng mục. Chọn tùy chọn này ngay khi nhập tệp lần đầu nếu cần cả định mức và dự toán. Khi đã sửa giá trên bản xem trước, bấm **Đọc lại tệp** để lấy lại số gốc.

| Trang tính | Cách sử dụng |
|---|---|
| Giá tháng | Nhận mã, tên, đơn vị, giá trước VAT và ghi chú. Giữ riêng vật liệu, nhân công và ca máy. Thiết bị có thể được phân nhóm khi nhập báo giá. |
| Nhân công và Máy | Dùng giá đã tính trong Giá tháng. Có thể nhập riêng bảng lương hoặc ca máy theo định mức khi cần. |
| Đơn giá chi tiết | Lấy định mức, hệ số, dòng vật tư theo tham chiếu và tỷ lệ vật liệu hoặc máy khác. |
| Giá tổng hợp | Lấy mã, tên, đơn vị và khối lượng công tác. Kiểm tra thành tiền trực tiếp theo từng dòng. |
| THKP hạng mục và HSXL | Tách hạng mục, lấy các hệ số, đối chiếu tổng trực tiếp và tổng sau thuế đã làm tròn đến đồng. |

Các mẫu khác có thể chỉ nhận được bảng giá. Nếu chỉ báo nhận giá, kiểm tra dòng báo sai khác, giá hiện trường, công thức tùy chỉnh và hệ số. Không tự dùng hệ số minh họa cho dự án mới.

## Kiểm tra chi phí

- **Giá hiện trường** bằng đơn giá trước thuế cộng cước, phụ phí của một đơn vị. Với mỗi hao phí, nhân giá hiện trường với định mức và hệ số. Cộng theo nhóm, sau đó cộng tỷ lệ khác của từng nhóm. Đơn giá công tác là tổng bốn nhóm vật tư, thiết bị, nhân công và ca máy.
- Nhân đơn giá công tác với khối lượng theo đúng đơn vị. Ví dụ, một công tác có đơn vị 100 m và khối lượng 2,5 tương ứng 250 m thực tế. Hệ thống giữ độ chính xác khi tính rồi mới làm tròn thành tiền hiển thị.
- **Tổng hợp vật tư** cộng khối lượng công tác × định mức × hệ số theo từng dòng đầu vào. Khoản tính theo tỷ lệ không có khối lượng vật lý riêng.
- Chi phí chung và chi phí công việc chưa xác định khối lượng tính trên chi phí trực tiếp. Thu nhập chịu thuế tính trước áp dụng cho tổng trực tiếp và gián tiếp. Cộng thuế GTGT, sau đó tính nhà tạm trên chi phí sau thuế. Sửa tỷ lệ theo hồ sơ đã duyệt của từng hạng mục. Hạng mục mới mặc định 0% cho đến khi nhập.
- Khi thiếu khối lượng, đơn giá hoặc hao phí, hệ thống để trống tổng liên quan. Nếu người khác vừa lưu, hãy tải lại để đối chiếu. **Xuất Excel** tạo bốn trang gồm tổng hợp hạng mục, giá đầu vào, giá tổng hợp và hao phí. Kiểm soát quyền chia sẻ tệp đã xuất.

## Kết nối mô hình và tiến độ

Trong [Khối lượng IFC](NNI_BOQ.vi.md), quản trị viên mở **Đơn giá và ánh xạ IFC → Lấy từ dự toán** rồi chọn một giá đầu vào hoặc đơn giá trực tiếp của công tác. Kiểm tra đơn vị quy đổi, mã công tác và giá làm tròn theo đồng, áp dụng rồi **Lưu thiết lập**. Đơn vị không quy đổi được sẽ bị chặn. Khi thay đổi dự toán, chọn lại giá cần chuyển sang BOQ. Các bản đã lưu trên phiếu thay đổi giữ nguyên.

[BIM 4D](NNI_TIMELINE.vi.md) dùng bảng giá của mô hình và phiên bản IFC tương ứng để phân bổ chi phí theo công việc. Tổng hạng mục gồm thuế và các khoản gián tiếp có thể khác tổng trực tiếp của các cấu kiện đã ánh xạ.

## Từ báo giá đến quyết toán

[Xem quy trình BIM 5D mở rộng](NNI_COST_CONTROL.vi.md) để tính giá ca máy, lập thư viện định mức, so sánh giá theo tháng, xuất bảng tính liên kết và chốt hồ sơ chi phí.

## Cập nhật máy chủ

Dừng máy chủ, sao lưu cơ sở dữ liệu và kho tệp trước khi cập nhật. Cài các phụ thuộc theo tệp khóa để có dữ liệu tiếng Việt phục vụ nhận dạng. Máy chủ áp dụng các migration `0095_estimates` và `0096_cost_control` khi khởi động. Thử trên bản sao trước khi dùng dữ liệu dự án.
