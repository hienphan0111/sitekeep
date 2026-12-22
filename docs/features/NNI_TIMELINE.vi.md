# NNI-CDE · BIM 4D và kiểm soát tiến độ

## Lập tiến độ

1. Vào **BIM 4D** ở menu trái rồi chọn mô hình và phiên bản IFC. Mỗi phiên bản có lịch riêng. Khi chọn phiên bản khác, hãy kiểm tra lại GlobalId của các cấu kiện.
2. Quản trị viên dự án đặt **Ngày báo cáo** và **Thêm công việc** hoặc **Nhập Excel hoặc XML**. Có thể cập nhật một công việc bằng cách bấm vào dòng tương ứng trên biểu đồ Gantt.
3. Trong cửa sổ công việc, nhập mã, tên, ngày bắt đầu, ngày kết thúc, tỷ lệ đã hoàn thành và ngày thực tế nếu có. Ngày thực tế không được sau ngày báo cáo. Khi có ngày kết thúc thực tế, cần có ngày bắt đầu thực tế và tiến độ phải là 100%.
4. Tìm theo tên cấu kiện, lớp IFC, tầng hoặc GlobalId. Đánh dấu từng dòng hoặc bấm **Chọn kết quả chưa gắn** để gắn toàn bộ kết quả lọc còn trống. Cấu kiện đã thuộc công việc khác sẽ hiển thị mã công việc đó. Gỡ liên kết cũ trước khi chuyển sang công việc mới.
5. Bấm **Áp dụng** để xem lại bản nháp rồi **Lưu tiến độ**. Nếu quản trị viên khác vừa lưu, hãy tải lại lịch mới nhất và đối chiếu trước khi chỉnh sửa. Hãy lưu trước khi rời trang.

Thành viên có quyền xem phiên bản IFC được mở tiến độ đã lưu. Chỉ quản trị viên dự án được thay đổi và lưu lịch. Dòng tiền cần thêm quyền xem chi phí BIM 5D.

## Nhập lịch từ Excel và Microsoft Project

Mở **Nhập Excel hoặc XML → Tải mẫu Excel**. Bốn cột bắt buộc là mã, tên, ngày bắt đầu và kết thúc. Đặt tiêu đề trong 40 dòng đầu của một trang tính. Dùng ngày Excel, `dd/mm/yyyy` hoặc `yyyy-mm-dd`. Giữ mã công việc dạng văn bản để bảo toàn số 0 ở đầu.

| Cột trong mẫu | Ý nghĩa |
|---|---|
| WBS | Mã duy nhất cho mỗi công việc |
| Task Name | Tên công việc |
| Start, Finish | Ngày kế hoạch |
| Progress | Phần trăm hoàn thành từ 0 đến 100 hoặc ô Excel định dạng phần trăm |
| Actual Start, Actual Finish | Ngày bắt đầu, kết thúc thực tế |
| Status Date | Ngày báo cáo dùng chung cho cả lịch |
| GlobalId | Các mã cấu kiện cách nhau bằng dấu phẩy, dấu cách, chấm phẩy hoặc xuống dòng |

Với **Microsoft Project**, lưu dưới dạng XML. Ứng dụng dùng mã WBS, tiếp đến UID hoặc ID nếu thiếu. Khi có đủ ngày ở kế hoạch gốc số 0, ứng dụng ưu tiên các ngày đó. Các dòng tổng hợp, dòng trống được đánh dấu và công việc không hoạt động được bỏ qua. Phần mềm nhập ngày và tỷ lệ hoàn thành, chưa tính lại quan hệ phụ thuộc, lịch nghỉ hoặc đường găng.

**Áp dụng tệp mới sẽ thay toàn bộ bản nháp.** Nếu không có cột GlobalId, các liên kết đang có được giữ theo mã công việc trùng khớp. Nếu có cột GlobalId nhưng ô để trống, liên kết của công việc đó sẽ bị gỡ. Chỉ dữ liệu tiến độ sau khi bấm lưu được gửi lên máy chủ. Giới hạn nhập là 8 MB, 2.000 công việc và 100.000 liên kết cho một phiên bản.

## Theo dõi tiến độ

- **Biểu đồ Gantt** cho phép tìm theo mã hoặc tên, lọc công việc chậm và công việc chưa gắn, phóng to thang thời gian. Thanh trên là khoảng ngày dự kiến. Thanh dưới là khoảng đã thực hiện từ ngày bắt đầu thực tế tới ngày kết thúc thực tế hoặc ngày báo cáo. Tỷ lệ hoàn thành hiển thị bên cạnh tên công việc.
- **Chậm tiến độ** được xác định bằng cách so sánh phần trăm đã báo với mức dự kiến đến hết ngày báo cáo, phân bổ đều theo ngày lịch kể cả hai ngày đầu và cuối. Công việc hoàn tất muộn được đánh dấu riêng.
- **Mô phỏng 4D** hiển thị mô hình IFC thật và tô màu cấu kiện theo trạng thái. Chọn **Kế hoạch** hoặc **Thực tế**, kéo thanh thời gian hoặc bấm **Phát**. Các mức 1×, 7× và 30× tương ứng với số ngày đi qua mỗi bước. Thực tế chỉ hiển thị đến ngày báo cáo, được nội suy từ tỷ lệ đã nhập. Nếu thiếu ngày bắt đầu thực tế, giá trị hoàn thành chỉ được ghi nhận tại ngày báo cáo.
- **Rà soát bằng AI** đọc bản đã lưu. Quản trị viên xem trước thống kê số lượng công việc và độ trễ trước khi xác nhận gửi tới Codex CLI hoặc Claude Code. Dữ liệu gửi đi không có tên công việc, mã công việc, GlobalId, tệp IFC hoặc khoản tiền.

## Đối chiếu với BIM 5D

Trong **Dòng tiền và đường cong S**, mở **Xem BIM 5D** để kiểm tra [khối lượng và chi phí](NNI_BOQ.vi.md) của phiên bản đang chọn. Khi thiếu tổng hợp lệ, hãy bổ sung ánh xạ, số đo hoặc đơn giá trước.

Ứng dụng phân bổ số tiền từng mã công tác theo tỷ trọng khối lượng của từng cấu kiện. Phần đồng lẻ sau làm tròn được chia cho những cấu kiện có phần dư lớn nhất để bảo toàn tổng. Một cấu kiện chỉ được gắn vào một công việc. Phần chưa gắn được hiển thị riêng và chưa đưa vào đường cong.

Ví dụ, sàn trị giá 34.000.000 đồng đã hoàn thành. Tường có giá trị 6.600.000 đồng, kế hoạch từ 07/02 đến 12/02 và đã thực hiện 50% vào 10/02. Đến hết ngày báo cáo, giá trị kế hoạch của phần tường là 4/6 × 6.600.000 = 4.400.000 đồng. Giá trị hoàn thành là 3.300.000 đồng. Tổng kế hoạch lũy kế là 38.400.000 đồng, giá trị hoàn thành lũy kế là 37.300.000 đồng, chênh lệch âm 1.100.000 đồng.

Số liệu ví dụ chỉ để minh họa. Dòng tiền dự kiến dùng phân bổ tuyến tính theo lịch công việc. Đường giá trị hoàn thành thể hiện khối lượng đã báo quy đổi theo bảng giá. Cần đối chiếu sổ thanh toán riêng khi muốn xác định tiền đã chi thực tế.
