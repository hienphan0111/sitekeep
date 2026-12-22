# NNI-CDE · Phiếu thay đổi thiết kế

Ví dụ, tường T-01 đổi mức chịu lửa từ REI60 ở V1 lên REI90 ở V2. Nhóm thiết kế lập phiếu từ V1 và V2. Sau khi duyệt, nhóm kiểm tra xem V3 có giữ thay đổi đó hay không.

## Thiết lập cấp duyệt

1. Quản trị viên dự án vào **Phối hợp → Phiếu thay đổi → Thiết lập cấp duyệt**.
2. Chọn 1–5 thành viên theo thứ tự xử lý, mỗi người một cấp. Người lập phiếu phải nằm ngoài danh sách duyệt.
3. Bấm **Lưu quy trình**. Thay đổi chỉ áp dụng cho các phiếu gửi sau đó.

Chỉ người lập, người phụ trách, các cấp duyệt và quản trị viên dự án được xem phiếu. Mỗi người cần duy trì quyền xem IFC và mọi bản vẽ liên quan. Mất quyền xem một tệp sẽ làm ẩn cả phiếu. Thông báo chỉ gửi trong ứng dụng.

## Lập và gửi phiếu

Người lập cần quyền tải lên thư mục IFC hoặc quyền quản trị dự án.

1. Vào **Phối hợp → Thay đổi IFC**. Chọn [hai phiên bản của cùng tệp](NNI_MODEL_COMPARE.vi.md), lấy bản hiện hành làm bản mới rồi bấm **So sánh → Đề nghị thay đổi thiết kế**.
2. Chọn 1–200 cấu kiện có GlobalId hợp lệ và duy nhất. Dùng **Chỉ hiện mục đã chọn** để rà soát. Xác nhận ít nhất một bộ môn bị ảnh hưởng. Có thể chọn tối đa 30 bản vẽ hiện hành dạng PDF, DWG, DXF, DWF hoặc DGN.
3. Nhập tiêu đề, lý do, người phụ trách, hạn thực hiện và đánh giá tác động. Nêu cơ sở ước tính và rủi ro cần phối hợp.
4. Nhập chênh lệch chi phí theo VND và tiến độ theo ngày bằng số nguyên. Dùng số âm khi giảm chi phí hoặc rút ngắn thời gian, `0` khi không thay đổi. Để trống nếu chưa ước tính.
5. Bấm **Kiểm tra trước khi gửi** rồi **Gửi phê duyệt**. Phiếu đã gửi giữ nguyên nội dung, ước tính, thứ tự duyệt và các phiên bản đã chọn.

## Xét duyệt và theo dõi trách nhiệm

Trong **Phối hợp → Phiếu thay đổi**, lọc **Chờ tôi duyệt** hoặc tìm theo mã phiếu, người hay đơn vị. Mở **Xem phiếu** để đọc **Phạm vi và tác động** cùng **Lịch sử xử lý**. Mỗi quyết định cần **Ý kiến xử lý** và **Xác nhận**.

- Người đến lượt chọn **Phê duyệt** để chuyển cấp hoặc **Từ chối** để kết thúc xét duyệt.
- Khi đang xét duyệt, người lập hoặc quản trị viên có thể **Rút phiếu**. Nếu cần sửa nội dung, lập phiếu mới.
- Sau cấp cuối, phiếu chuyển sang **Đã duyệt**. Phát hành hồ sơ theo ISO 19650 vẫn cần quy trình xét duyệt hồ sơ riêng.

## Kiểm tra IFC và đóng phiếu

Xuất phiên bản mới hơn vào **cùng tệp IFC**, giữ nguyên GlobalId. Sau khi máy chủ lập chỉ mục, người phụ trách hoặc quản trị viên chọn **Kiểm tra IFC** để đối chiếu với bản đã duyệt.

| Kết quả | Cách xử lý |
| --- | --- |
| Khớp | Cấu kiện thêm hoặc sửa vẫn giữ đặc điểm đã duyệt. Cấu kiện đã xóa vẫn vắng mặt và mô hình đủ dữ liệu đối chiếu. |
| Khác bản duyệt | Rà lại cấu kiện bị sửa tiếp hoặc xuất hiện lại. Sửa mô hình rồi xuất và kiểm tra lại. |
| Cần xác minh | Kiểm tra tệp, mã thiếu hoặc trùng, hình học và chỉ mục. Đổi hàng loạt GlobalId có thể làm mất căn cứ xác nhận việc xóa. |

Nhóm dự án cần kiểm tra riêng bản vẽ, chi phí và tiến độ thực tế. Phiếu không tự đóng. Khi mọi cấu kiện đã chọn đều khớp trên phiên bản mới nhất, **người duyệt cấp cuối hoặc quản trị viên** chọn **Đóng phiếu**. Nếu có bản mới trước khi đóng, hãy kiểm tra lại.

## Đối chiếu chi phí

Mở **Chi phí BIM 5D → Tính theo phiếu** để [bóc khối lượng cho các cấu kiện trên phiếu](NNI_BOQ.vi.md). Quản trị viên được lưu kết quả cho phiếu đang xét duyệt hoặc đã duyệt. Các bản lưu nằm trong mục **Chi phí BIM 5D**, tách biệt với ước tính ban đầu. Quyền xem chi phí BIM 5D được cấp riêng. Khi cần xuất chi tiết đơn giá và khối lượng, dùng nút xuất ở trang BIM 5D.

## Xuất hồ sơ

- Trong **Phiếu thay đổi**, chọn **Xuất Excel** hoặc **In / Lưu PDF** để tổng hợp toàn bộ phiếu bạn có quyền xem. Các bộ lọc trên màn hình không giới hạn nội dung xuất.
- Trong từng phiếu, dùng hai nút trên để lưu phạm vi, bản vẽ, ý kiến của từng cấp và kết quả các lần kiểm tra IFC. Excel gồm bốn trang tính. Trong hộp thoại in, chọn lưu PDF để tạo bản điện tử.
- Chỉ chia sẻ báo cáo với người có quyền xem dữ liệu chi phí và hồ sơ liên quan. Tệp đã xuất không tự cập nhật khi quyền trên CDE thay đổi.

## Nâng cấp máy chủ

Sao lưu cơ sở dữ liệu và kho tệp trước khi khởi động bản mới. Với PGlite cục bộ, dừng máy chủ rồi sao lưu toàn bộ thư mục `apps/server/data-dev-vi`. Máy chủ tự áp dụng migration `0093_design_changes` khi mở cơ sở dữ liệu.
