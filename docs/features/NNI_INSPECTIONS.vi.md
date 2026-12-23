# Kế hoạch ITP và phiếu nghiệm thu IR, MIR

Mở **QA/QC** trong dự án. Người có quyền xem dùng **Chi tiết**, tìm kiếm, lọc và xuất phiếu. Người được phân quyền cập nhật QA/QC và quản trị viên lập, sửa, trình hồ sơ. Quản trị viên duyệt hoặc trả lại hồ sơ đã trình.

## 1. Lập kế hoạch

Trong **Kế hoạch ITP**, chọn **Tạo ITP**. Nhập mã, tên, ngày lập, công việc và tiêu chuẩn áp dụng. Mã phải duy nhất trong từng loại hồ sơ của dự án. Chọn điểm kiểm soát theo kế hoạch của dự án.

| Ký hiệu | Điểm kiểm soát |
| --- | --- |
| H | Điểm dừng |
| W | Điểm chứng kiến |
| R | Xem xét hồ sơ |

Thêm từ 1 đến 80 tiêu chí khác nhau theo thứ tự kiểm tra tại hiện trường. Ví dụ, với một lô vật tư có thể lập hai tiêu chí “Đối chiếu số lô với phiếu giao hàng” và “Đối chiếu kích thước với hồ sơ được duyệt”. Chọn **Lưu nháp**, sau đó **Trình duyệt**, đọc lại nội dung và xác nhận. Chỉ ITP đã duyệt mới dùng được để lập phiếu.

## 2. Kiểm tra công việc và vật liệu

- **Nghiệm thu IR** dùng để ghi nhận kết quả kiểm tra công việc tại một vị trí cụ thể.
- **Vật liệu MIR** bổ sung vật liệu hoặc thiết bị, nhà cung cấp và số lô. Nếu có quyền truy cập dữ liệu 5D, có thể liên kết với phiếu nhập kho. Kiểm tra lại thông tin được điền từ phiếu và nhập số lô thực tế.

Chọn ITP phù hợp trước khi ghi kết quả. Hệ thống dùng đúng thứ tự tiêu chí của ITP đã chọn. Ngày nghiệm thu phải từ ngày lập ITP trở đi. Có thể kèm ảnh, liên kết cấu kiện theo GUID hoặc công tác trong tiến độ 4D để truy xuất khi kiểm tra.

| Kết quả | Quy tắc xử lý |
| --- | --- |
| Chưa kiểm tra | Cho phép lưu nháp. Cần hoàn thành trước khi trình. |
| Đạt | Đã kiểm tra và đáp ứng tiêu chí. |
| Không đạt | Được trình để ghi nhận sai lệch. Quản trị viên cần trả lại để khắc phục và kiểm tra lại trước khi duyệt. |
| Không áp dụng | Ghi lý do cho từng mục. Toàn phiếu phải có ít nhất một tiêu chí đạt hoặc không đạt. |

## 3. Duyệt, trả lại và kiểm tra lại

1. Người lập lưu nháp, chọn **Trình duyệt**, kiểm tra bảng kết quả và xác nhận.
2. Quản trị viên mở **Chi tiết** để đối chiếu hồ sơ. Khi chọn **Trả lại**, phải ghi rõ lý do. Chọn **Phê duyệt** khi hồ sơ đáp ứng yêu cầu và xác nhận quyết định.
3. Người lập mở **Chỉnh sửa** trên phiếu bị trả lại, xem lý do, sửa kết quả, bổ sung bằng chứng rồi lưu nháp và trình lại. Mục **Lịch sử và kết quả từng lần trình** vẫn giữ kết quả và nhận xét đã trình trước đó.
4. Nếu phát sinh NCR liên kết đang mở hoặc đang chờ xác nhận khắc phục, việc phê duyệt bị chặn. Một NCR phát sinh hoặc mở lại sau khi duyệt làm tạm ngưng hiệu lực nghiệm thu. Hồ sơ vẫn ghi nhận quyết định duyệt ban đầu. Sau khi tất cả NCR liên quan được đóng, phiếu đã duyệt có hiệu lực trở lại.

Nếu có người cập nhật dữ liệu trong khi mở hộp thoại, hãy kiểm tra thay đổi mới nhất trước khi nhập lại. Hệ thống từ chối ghi đè bản mới hơn.

## 4. Tra cứu và xuất hồ sơ

Tìm bằng mã, tên, vị trí, số lô hoặc nhà cung cấp. Có thể nhập tiếng Việt không dấu. Lọc theo trạng thái để xem danh sách cần xử lý. Chọn mã ITP trên dòng IR hoặc MIR để đến kế hoạch liên quan. Hồ sơ được mở từ mục khác sẽ được đưa lên đầu danh sách và tô nền.

Mỗi dòng có nút xuất Excel và in. Tệp Excel gồm ba trang tính cho thông tin hồ sơ, bảng kiểm và lịch sử xử lý. Để lưu PDF, mở bản in rồi chọn đích lưu PDF trong trình duyệt. Bản xuất ghi nhận trạng thái tại thời điểm xuất và mã tham chiếu của ảnh. Xem ảnh trong **Chi tiết**. Khi sử dụng bản in để nghiệm thu, kiểm tra lại trạng thái duyệt và hiệu lực hiện tại trên hệ thống.
