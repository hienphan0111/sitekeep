# BEP và quy định BIM trong NNI-CDE

Mở dự án, chọn **BEP & quy định BIM** ở menu bên trái. Mỗi dự án có bộ văn bản và quy tắc riêng. Việc cập nhật phần mềm không tự bật quy tắc cho các dự án hiện hữu.

## Soạn và phê duyệt

1. Chọn **Kế hoạch thực hiện BIM** (BEP), **Yêu cầu trao đổi thông tin** (EIR), **Tiêu chuẩn thông tin dự án** hoặc **Quy chế phối hợp BIM**. Chọn **Soạn từ mẫu**. Đặt tên tài liệu theo dự án, thay các lời gợi ý bằng nội dung thống nhất với các bên, thêm hoặc sắp xếp điều khoản.
2. Với điều khoản cần kiểm tra tự động, chọn **Thêm quy tắc**, chọn điều kiện, bước kiểm tra và giá trị nếu có. Phần mềm áp dụng các điều kiện đã chọn. Các câu diễn giải, phân công, mốc họp và yêu cầu khác trong phần nội dung cần người có trách nhiệm kiểm tra.
3. Chọn **Xem trước**, **Lưu bản nháp**, sau đó **Trình duyệt**. Sau khi trình, nội dung được khóa. Nếu máy báo xung đột do người khác đã lưu trước, sao chép phần vừa sửa và mở lại phiên bản mới nhất.
4. Quản trị viên dự án chưa tham gia soạn, chỉnh sửa hoặc trình phiên bản đó mở bản chờ duyệt để phê duyệt hoặc từ chối. Khi từ chối phải ghi lý do. Việc phê duyệt trong NNI-CDE là quyết định nội bộ được ghi vào nhật ký.
5. Vào **Quy tắc đang áp dụng** và lọc theo bước. Nhấn tên tài liệu để đọc điều khoản gốc. Có thể dùng **In / Lưu PDF** cho một phiên bản đã lưu.

Mỗi loại có tối đa một bản nháp hoặc chờ duyệt tại một thời điểm. Chọn **Tạo phiên bản mới** để kế thừa nội dung đang xem. Bản đã duyệt vẫn có hiệu lực trong thời gian sửa và khi bản mới bị từ chối. Sau khi duyệt phiên bản thay thế, có thể xem bản cũ trong **Lịch sử phiên bản**. Để bỏ một quy tắc, gỡ nó trong phiên bản mới và trình duyệt lại. Không xóa điều khoản đang gắn quy tắc.

Quản trị viên dự án và thành viên được sửa mục BEP, có quyền chỉnh sửa ít nhất một thư mục, có thể tạo bản nháp. Tác giả và quản trị viên dự án có thể sửa, trình bản nháp. Nếu dự án chỉ có một quản trị viên, nên để thành viên có quyền chỉnh sửa soạn và trình để quản trị viên đó có thể phê duyệt độc lập.

## Phạm vi kiểm tra

| Bước | Điều kiện có thể cấu hình |
| --- | --- |
| Tải lên, trình duyệt, chia sẻ, phát hành, lưu trữ | Có mã hồ sơ, mã lần sửa đổi, mã mục đích sử dụng, danh sách đuôi tệp và dung lượng tối đa mỗi tệp |
| Chia sẻ, phát hành, lưu trữ | Chỉ chuyển qua xét duyệt, chặn chuyển trực tiếp |
| Trình duyệt mô hình IFC | Điểm kiểm tra tối thiểu từ 1 đến 100. Các phép đo và thuộc tính cụ thể được thiết lập tại phần kiểm tra chất lượng IFC |
| Phê duyệt hồ sơ | Người phê duyệt độc lập với người tải lên và người trình, gồm cả trường hợp ủy quyền |
| Lưu tiến độ 4D | Mỗi công việc phải được liên kết với ít nhất một cấu kiện IFC |
| Chốt hồ sơ 5D | Mỗi dòng phải có khối lượng và đơn giá lớn hơn 0 |
| Bàn giao và đóng dự án | Các đợt xét duyệt hồ sơ phải kết thúc |

Quy tắc tại mỗi bước có hiệu lực trong phạm vi cả dự án và cộng dồn với quyền, tiêu chuẩn đặt tên và quy trình CDE đã thiết lập. Ngưỡng điểm IFC cao hơn và giới hạn dung lượng thấp hơn được ưu tiên. Định dạng tệp phải được tất cả văn bản liên quan cho phép ở bước đó. Hệ thống từ chối phê duyệt nếu không còn định dạng chung ở cùng bước.

**Ví dụ với mô hình và bản vẽ**. Nếu hồ sơ phát hành chỉ gồm IFC và PDF, thêm quy tắc đuôi tệp ở bước **Phát hành** với giá trị `ifc,pdf`. Bản làm việc RVT vẫn có thể được tải lên WIP nếu các thiết lập khác cho phép. Áp dụng danh sách đó tại bước **Tải lên** sẽ chặn cả RVT và bảng tính báo giá trong dự án. Quy tắc mã hồ sơ cần thư mục có tiêu chuẩn đặt tên phù hợp. Hãy thử trên một dự án mẫu trước khi phê duyệt yêu cầu áp dụng rộng.

**Ví dụ với điểm chất lượng**. Nếu BEP đặt ngưỡng 90% và cấu hình IFC của dự án là 80%, cần đạt ít nhất 90%. Revit Publisher nhận thông tin kiểm tra trước khi gửi qua API kiểm tra tên khi có mã sửa đổi và mục đích sử dụng. Máy chủ tính lại dung lượng khi nhận tệp và đánh giá IFC trên chính phiên bản trình duyệt. Nếu duyệt xong nhưng bản sao không thỏa điều kiện thư mục đích, kết quả sao chép ghi rõ lỗi và không tạo bản phát hành vi phạm. Kiểm tra cả kết quả phát hành trước khi bàn giao.

## Truy vết và bàn giao

Thông báo vi phạm ghi loại văn bản, phiên bản và số điều khoản, chẳng hạn `BEP v2 · §6`. Liên kết điều khoản trong giao diện mở đúng phiên bản để đối chiếu. Quy tắc áp dụng cho thao tác mới, không tự sửa tệp cũ. Khi chuẩn bị gói ZIP bàn giao, phần mềm lưu các bản được duyệt đang có hiệu lực tại `BIM/` dưới dạng văn bản UTF-8 và JSON, kèm mục trong `manifest.json` và mã kiểm tra SHA-256. Nếu phiên bản có hiệu lực thay đổi trong lúc đóng gói, hãy tạo lại gói. Bản sao cơ sở dữ liệu đầy đủ lưu cả lịch sử. Việc nhập ZIP dự án không tự cấp lại quyền phê duyệt hoặc kích hoạt quy tắc ở dự án mới.

## Tài liệu tham khảo để hoàn thiện mẫu

Đối chiếu phạm vi và trách nhiệm với [hướng dẫn áp dụng BIM của Bộ Xây dựng](https://moc.gov.vn/vn/Pages/ChiTietVanBan.aspx?TypeVB=1&vID=5138). Khi hoàn thiện BEP và quản lý các thay đổi, có thể tham khảo [UK BIM Framework, Guidance Part 2, mục 5.4](https://ukbimframework.org/wp-content/uploads/2020/05/ISO19650-2Edition4.pdf#page=87). Các mẫu trong phần mềm là gợi ý soạn thảo. Người phụ trách dự án cần đối chiếu hồ sơ hợp đồng và tiêu chuẩn áp dụng trước khi trình.
