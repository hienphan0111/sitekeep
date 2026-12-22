# NNI-CDE · Chất lượng mô hình IFC

Vào **Phối hợp → Chất lượng mô hình**, chọn tệp và phiên bản rồi bấm **Kiểm tra mô hình**. Bấm nhóm có phát hiện để lọc, đối chiếu GlobalId, mã STEP và trường thiếu trong bảng. Dùng **Xuất Excel** hoặc **In / Lưu PDF** để lưu kết quả trước khi rời trang. Người xem phải có quyền xem tệp.

## Thiết lập BEP

Quản trị viên mở **Quy tắc BEP của dự án** và nhập các yêu cầu trong kế hoạch thực hiện BIM đã được thống nhất. Các thay đổi áp dụng cho cả dự án. Bấm **Lưu quy tắc** và kiểm tra lại mô hình. Nếu hai người đồng thời chỉnh sửa, người lưu sau cần tải lại để tránh ghi đè. Ví dụ thử nghiệm dưới đây không phải bộ tiêu chí bắt buộc của ISO 19650.

| Trường | Cách sử dụng |
| --- | --- |
| Điểm tối thiểu | Số nguyên từ 0 đến 100. Mặc định 0, chỉ chấm điểm khi được yêu cầu. Đặt 100 nếu muốn mọi phép kiểm áp dụng đều đạt. |
| Thông tin bắt buộc | Mỗi dòng một yêu cầu. Ví dụ `IFCWALL:Pset_WallCommon.FireRating` cho lớp IFCWALL, `*:BEP.Code` cho mọi lớp trong phạm vi. Tối đa 60 dòng khác nhau. |
| Mã phân loại | Khi bật, yêu cầu mã trên tham chiếu phân loại IFC liên kết với cấu kiện hoặc kiểu. Không kiểm định mã với từ điển phân loại bên ngoài. |
| Trục, cao độ | Mỗi dòng một nhãn trục hoặc một cao độ theo mét. Ví dụ `A` và `1` ở hai dòng. Dùng dấu chấm trong số thập phân. Mỗi danh sách tối đa 200 dòng. |
| Gốc, hướng, dung sai | Ví dụ `0 0 0` theo mét, góc trục X 0 độ, dung sai 5 mm. Có thể bỏ trống các mốc chưa quy định. |

**Kiểm tra mức độ thông tin (LOI)** xét sự hiện diện của giá trị trong nhóm thuộc tính hoặc đại lượng. Tên nhóm và tham số phải khớp chữ hoa, chữ thường. Giá trị 0 và boolean false là dữ liệu hợp lệ. Ưu tiên giá trị trên cấu kiện khi ghi đè giá trị từ kiểu. Phạm vi lớp khớp đúng tên lớp IFC, không tự mở rộng sang lớp con. Lớp không có trong mô hình không phát sinh phép kiểm. Khi cần kiểm tra giá trị theo danh mục, kiểu dữ liệu hoặc số lượng tối thiểu của một lớp, dùng thêm chức năng kiểm tra IDS của dự án.

## Đọc kết quả

| Nhóm | Phạm vi |
| --- | --- |
| Tên hồ sơ | Dùng quy tắc đặt tên được gán hoặc kế thừa từ thư mục CDE. Thư mục chưa cấu hình sẽ không có điểm cho nhóm này. |
| Tên và GlobalId | Kiểm tra tên, định dạng và tính duy nhất của GlobalId trong các cấu kiện của tệp. |
| Thuộc tính và phân loại | Theo cấu hình BEP bên trên. |
| Nghi trùng | Cùng lớp, cùng biểu diễn hình học và vị trí theo cấu trúc STEP. Xem lại cặp mã STEP trước khi sửa. Phương pháp này có thể bỏ sót hai hình giống nhau được biểu diễn bằng cấu trúc khác. |
| Gốc và hướng trục | Đọc WorldCoordinateSystem của ngữ cảnh 3D IFC. Kiểm tra trục Z hướng lên, gốc theo từng thành phần XYZ và hướng X với dung sai góc 0,01°. Không áp dụng IfcMapConversion hay xác minh mốc trắc địa ngoài thực địa. |
| Cao độ và trục | Đọc IfcBuildingStorey.Elevation theo đơn vị của tệp, tìm cao độ yêu cầu trong dung sai. Kiểm tra nhãn trục trống, trùng trong từng lưới và nhãn yêu cầu. Chưa so sánh hình học đường trục. |

Mỗi nhóm có phép kiểm được tính trọng số bằng nhau. Lấy trung bình tỷ lệ đạt của các nhóm rồi làm tròn xuống thang 100. Các nhóm không áp dụng không tham gia phép tính. Nếu đặt ngưỡng dưới 100, mô hình vẫn có thể đạt dù còn lỗi. Điểm phản ánh quy tắc đang áp dụng và không chứng nhận tuân thủ ISO 19650.

**Giới hạn** gồm tệp IFC tối đa 512 MiB, 100.000 cấu kiện, mã STEP tối đa 20 triệu và khoảng 2 phút xử lý mỗi lần đọc. Máy chủ chạy tối đa hai bộ đọc chất lượng đồng thời. Báo cáo liệt kê tối đa 500 phát hiện và trình bày 200 cao độ, 200 nhãn trục đầu tiên. Thống kê và điểm dùng toàn bộ kết quả. Kết quả đọc IFC được tái sử dụng trong bộ nhớ tối đa 5 phút theo phiên bản và quy tắc. Mỗi lần kiểm tra trên trang hoặc theo lịch tự động lưu điểm, số lỗi và danh sách phát hiện giới hạn theo phiên bản và bộ quy tắc. Lịch sử lấy tối đa 200 mốc gần nhất của dự án rồi chỉ hiển thị các tệp được phép xem.

## Từ Revit đến xét duyệt

1. **NNI-CDE → ISO 19650** hoặc **Xuất mô hình** hiển thị kiểm tra sơ bộ trước khi tạo tệp IFC hoặc gửi RVT. Có thể hủy để chỉnh sửa. Xem chi tiết trong hướng dẫn Publisher.
2. Sau khi xuất, chọn **Trình duyệt ngay** hoặc tạo phiếu trên web. Khi điểm tối thiểu lớn hơn 0, máy chủ kiểm tra đúng các phiên bản IFC trong phiếu. Tệp dưới ngưỡng hoặc không đọc được sẽ ngăn tạo phiếu. Áp dụng cả với quy trình tự động và khi thêm tệp vào phiếu đang chạy. Các tệp khác, kể cả RVT, không được chấm điểm IFC.
3. Nếu bị chặn, mở **Chất lượng mô hình**, chọn đúng phiên bản, xử lý các phát hiện trên mô hình nguồn, xuất phiên bản mới và trình đúng phiên bản mới. Tệp đã tải lên vẫn còn trong CDE. Không thay thế nội dung của phiên bản cũ.

## Giao việc và kiểm tra sau khi sửa

1. Mở kết quả của **phiên bản hiện hành**. Chọn một nhóm như **Thuộc tính bắt buộc** rồi bấm **Giao việc** ở từng dòng hoặc **Giao lỗi chưa liên kết** để lấy tối đa 50 phát hiện đầu tiên chưa có vấn đề trong nhóm đang lọc. Kiểm tra danh sách trong hộp thoại, chọn người phụ trách, ưu tiên và hạn xử lý rồi xác nhận. Người nhận phải là thành viên đang hoạt động. Mỗi phát hiện tạo một vấn đề có nhãn `NNI-QA`. Thành viên dự án có thể thấy tên tệp, phiên bản, mô tả và mã cấu kiện trong vấn đề. Kiểm tra phạm vi chia sẻ trước khi giao.
2. Chọn **Xem 3D** trên dòng kết quả để tô màu cấu kiện trong phiên bản đang kiểm tra. **Xem nhóm trong 3D** dùng các GlobalId xác định được trong nhóm. Bấm số vấn đề để xem người xử lý và phản hồi. Góc nhìn của vấn đề giữ phiên bản tại thời điểm giao. Lỗi cấp tệp và lỗi thiếu GlobalId duy nhất vẫn có thể giao thủ công nhưng không có điểm định vị.
3. Trong Revit, mở đúng mô hình nguồn, vào **NNI-CDE → Phối hợp → Vấn đề BCF**, bật **Chỉ hiện lỗi chất lượng mô hình**, tìm số vấn đề hoặc tham số rồi chọn **Định vị trong Revit**. Nếu có nhiều cấu kiện trùng mã, đối chiếu phiên bản và các liên kết đã nạp. Sau khi sửa, xuất IFC thành phiên bản tiếp theo **của cùng tệp**.
4. Chọn **Phân tích bằng AI** để tham khảo cách sửa. Trên máy cá nhân đã đăng nhập CLI, khởi động bằng `.\tools\start-vi.ps1 -Cli` và dùng phiên trình duyệt của quản trị viên dự án đã chỉ định. Chọn Codex CLI hoặc Claude Code rồi xem trước câu hỏi và đoạn mô tả gồm nhóm lỗi, lớp IFC, chi tiết và số phiên bản. Chỉ xác nhận khi được phép gửi dữ liệu đó ra ngoài. Hệ thống kiểm tra chính sách dự án và lớp bảo mật, không đính kèm tệp IFC. Đổi nhà cung cấp sẽ xóa bản xem trước. AI chỉ đề xuất thao tác, kỹ sư thực hiện và xác minh.
5. Mở **Theo dõi khắc phục**, bấm **Làm mới**, chọn phiên bản trong lịch sử để kiểm tra lại theo BEP hiện tại. Mở phần **Đã khắc phục** hoặc **Cần xác minh** để đối chiếu với vấn đề đã giao. Người kiểm tra quyết định đóng hoặc mở lại vấn đề. Việc kiểm tra IFC không tự thay đổi trạng thái vấn đề.

### Tự động theo từng tệp

Quản trị viên chọn **Thiết lập theo dõi**, gán đơn vị thiết kế và bật **Tự kiểm tra phiên bản IFC mới**. Có thể bật thêm **Tự giao lỗi mới ở các phiên bản tiếp theo**, chọn người phụ trách, ưu tiên và số ngày xử lý từ 1 đến 365. Hai tùy chọn mặc định tắt. Sau khi lưu, các lỗi của phiên bản hiện tại vẫn cần giao thủ công.

Máy chủ kiểm tra phiên bản mới nhất sau khi lập chỉ mục nếu người bật theo dõi vẫn có quyền quản trị và xem tệp. Mỗi lần tự giao xử lý tối đa 50 phát hiện chưa liên kết, bỏ qua lỗi cấu kiện không định vị được. Lỗi còn tồn tại giữ liên kết cũ, kể cả khi vấn đề đã đóng. Thay đổi BEP hoặc quy tắc đặt tên sẽ tạm dừng tự giao cho đến khi kiểm tra và lưu lại thiết lập. Nếu thấy lỗi chưa được giao, kiểm tra quyền, trạng thái thành viên, các trường bắt buộc của vấn đề và giới hạn số lượng.

### Đọc bảng theo dõi

- Mỗi mốc đối chiếu với phiên bản trước gần nhất đã kiểm tra bằng cùng bộ quy tắc trên cùng tệp. Hệ thống đối chiếu loại lỗi, lớp IFC, GlobalId và nội dung yêu cầu. Mã STEP có thể thay đổi sau mỗi lần xuất.
- **Đã khắc phục** gồm lỗi cấp tệp không còn xuất hiện và lỗi đã hết trên cấu kiện vẫn nhận diện được. Cấu kiện bị xóa, đổi mã hoặc trùng mã có thể vào **Cần xác minh**. Nếu danh sách vượt giới hạn 500, đối chiếu chỉ mang tính tham khảo.
- Bảng đơn vị dùng các tệp hiện hành với bản BEP hiện tại trong phạm vi lịch sử hiển thị. Tỷ lệ khắc phục bằng tổng lỗi đã khắc phục chia cho tổng lỗi ở các mốc trước, bao gồm lỗi cần xác minh. Lỗi mới tính riêng. Bỏ qua các lần đối chiếu thiếu dữ liệu. Dấu “—” nghĩa là chưa có mẫu số để tính. Bấm tên đơn vị để lọc lịch sử.
- Ví dụ V1 có 7 lỗi. V2 sửa 1 lỗi và phát sinh 1 lỗi mới. V2 vẫn có 7 lỗi, gồm 6 lỗi cũ và 1 lỗi mới. Tỷ lệ khắc phục là 1/7, tương đương 14,3%.

## Nâng cấp nội bộ

Sao lưu dữ liệu của máy chủ trước khi nâng cấp. Dựng mã nguồn bằng `npm run build` từ thư mục gốc rồi khởi động lại bằng `.\tools\start-vi.ps1` với cấu hình dữ liệu hiện có. Máy chủ áp dụng migration `0090_model_quality` để lưu bộ quy tắc và `0091_quality_followup` để lưu mốc chất lượng, thiết lập theo dõi và liên kết vấn đề. Nâng cấp Publisher khi đã đóng Revit. Việc cài Publisher không tự thay đổi dữ liệu hay bật ngưỡng của bất kỳ dự án nào.
