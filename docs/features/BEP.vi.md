# BEP và quy định BIM trong NNI-CDE

Mở dự án, chọn **BEP & quy định BIM** ở menu bên trái. Mỗi dự án có bộ văn bản và quy tắc riêng. Việc cập nhật phần mềm không tự bật quy tắc cho các dự án hiện hữu.

## Nhập từ Word hoặc PDF

1. Chọn loại tài liệu. Khi chưa có bản nháp hoặc bản chờ duyệt, chọn **Nhập Word / PDF** → **Đọc và xem trước**. Muốn bổ sung một phụ lục vào bản nháp, mở **Sửa bản nháp** → **Thêm từ Word / PDF**.
2. Mở từng mục để đối chiếu với bản gốc, đặc biệt là số liệu, dấu thập phân và bảng. Chọn **Đưa vào bản nháp**. Sửa tên tài liệu, tiêu đề và nội dung. Thao tác nối thêm giữ nguyên các điều khoản và quy tắc đã có. Một bản nhập mới bắt đầu với danh sách quy tắc trống. Rà lại các yêu cầu cần giữ từ phiên bản cũ trước khi trình duyệt.
3. Chọn **Đề xuất quy tắc** hoặc tự thêm quy tắc tại từng điều khoản. Chọn **Lưu bản nháp** để ghi lại trong dự án. Nếu cần lưu cả tệp gốc, tải tệp đó vào thư mục hồ sơ thích hợp của dự án.

Tệp nhập được xử lý trên máy chủ để lấy nội dung. Chức năng nhập không tự lưu tệp gốc, thay thế tài liệu đã duyệt hay gửi tệp cho AI. Mỗi tệp tối đa 15 MiB, 240.000 ký tự, 120 trang PDF hoặc 8 MiB XML nội dung Word, tùy giới hạn nào đến trước. Cấu hình tải lên của máy chủ có thể giới hạn thấp hơn.

- **Word** đọc phần thân DOCX, gồm tiêu đề, đoạn văn và chữ trong ô bảng. Số thứ tự do Word sinh, đầu trang, chân trang, chú thích, hình vẽ và bố cục có thể không chuyển sang được. Hãy chuyển tệp DOC cũ sang DOCX trước.
- **PDF** giữ số trang gốc. Khi máy chủ và dự án cho phép, OCR tiếng Việt và tiếng Anh chạy tại máy chủ trên tối đa 4 trang quét, trong giới hạn 30 giây và giới hạn OCR của hệ thống. Nếu thiếu trang hoặc tệp chỉ có ảnh, hãy đối chiếu và bổ sung phần thiếu hoặc nhập lại PDF đã nhận dạng chữ.
- Tài liệu dài có thể được gộp mục hoặc chia đoạn để mỗi bản nháp có tối đa 40 điều khoản, mỗi điều khoản tối đa 20.000 ký tự.

## Từ câu văn đến quy tắc

**Nhận diện tại chỗ** tìm các yêu cầu rõ ràng bằng mẫu câu tiếng Việt và tiếng Anh trên trình duyệt. Có thể dùng khi AI bị tắt. Thử với câu “Điểm chất lượng IFC tối thiểu 90%.” hoặc “Khi phát hành, chỉ chấp nhận định dạng IFC và PDF.”. Với mỗi đề xuất, đối chiếu nguyên văn, điều khoản, bước áp dụng, đơn vị và giá trị. Chỉ đánh dấu các đề xuất đúng rồi chọn **Thêm vào bản nháp**. Có thể sửa hoặc gỡ trước khi lưu. Điều kiện đã có ở cùng bước không bị ghi đè.

**Codex CLI** và **Claude Code CLI** sử dụng thuê bao đã đăng nhập trên máy người dùng. Quản trị viên chỉ cấp quyền nếu được phép gửi dữ liệu dự án tới dịch vụ đã chọn.

1. Kiểm tra **Quản trị → Trung tâm quyền riêng tư → Tổng hợp → Chế độ AI toàn hệ thống**. Trên bản Community, quản trị viên hệ thống có thể chọn **Cho phép nhà cung cấp bên ngoài**, xem lại và xác nhận phạm vi tác động. Cài đặt này áp dụng cho toàn hệ thống. Công tắc chặn kết nối và chính sách của từng dự án vẫn có hiệu lực.
2. Quản trị viên dự án kiểm tra **BEP & quy định BIM → Quyền dùng AI của dự án**. Quyền gửi ra ngoài áp dụng cho cả dự án. Bản cài có mô-đun AI riêng quản lý quyền trong phần cài đặt AI. Có thể thu hồi quyền khi không cần nữa.
3. Trong bản nháp, mở **Đề xuất quy tắc**, chọn công cụ và nhóm điều khoản. Mỗi nhóm có tối đa 24.000 ký tự. Chọn **Xem trước nội dung gửi**. Bộ lọc có thể che một số dữ liệu cá nhân. Hãy đọc lại toàn bộ phần sẽ gửi, kể cả tên riêng, mã dự án và thông tin hợp đồng. Đóng hộp thoại nếu còn dữ liệu không được phép chia sẻ.
4. Khi truy cập bản VPS, chọn **Tải gói cho CLI**. Giữ hộp thoại này mở. Trong vòng 30 phút, kéo tệp JSON vừa tải vào [BEP-AI.cmd](../../tools/nni/BEP-AI.cmd) trong thư mục mã nguồn trên Windows. Công cụ cần Node.js 22 trở lên, các gói phụ thuộc và bản dựng shared, server trên máy. Kiểm tra nội dung và nhà cung cấp trong cửa sổ công cụ. Gõ `GUI CODEX` hoặc `GUI CLAUDE` đúng như hướng dẫn để gửi hoặc nhấn Enter để hủy.
5. Chọn tệp `.result.json` nằm cạnh tệp vừa tải. Giao diện đối chiếu mã gói, công cụ, câu trích dẫn và dữ liệu quy tắc. Đoạn trích đã bị che thông tin và không còn khớp với bản gốc có thể bị loại. Xem lại từng đề xuất và bổ sung thủ công nếu cần. Sau khi thêm vào bản nháp, mở lại **Đề xuất quy tắc** để xử lý nhóm tiếp theo. Hai tệp JSON có thể chứa dữ liệu dự án. Bảo quản và dọn chúng theo quy định nội bộ. Thu hồi quyền trên máy chủ không thu hồi các gói đã tải.

Khi chạy NNI-CDE ngay trên máy cá nhân với tùy chọn `-Cli`, tài khoản quản trị viên và kết nối đáp ứng [điều kiện sử dụng CLI](NNI_ASSISTANT.vi.md) có thể gửi trực tiếp sau khi xem trước. Máy chủ VPS không cần nhận khóa thuê bao hay mật khẩu của máy cá nhân. Nếu bản cài có mô-đun AI riêng, có thể chọn **AI của dự án** để sử dụng mô hình đã cấu hình.

Mọi gợi ý đều cần người có trách nhiệm đối chiếu. Hệ thống chỉ nhận các loại quy tắc được hỗ trợ và có trích dẫn trong điều khoản. Những yêu cầu không nhận diện được, có ngoại lệ hoặc mâu thuẫn cần xem xét thủ công. Không dùng kết quả AI để kết luận dự án đáp ứng tiêu chuẩn.

## Theo dõi tuân thủ

Quản trị viên dự án mở **BEP & quy định BIM → Theo dõi tuân thủ**. Dùng **Làm mới** sau khi thay đổi hồ sơ. Lọc theo bước và kết quả, mở ví dụ để tìm hồ sơ cần xử lý, nhấn tên văn bản để xem đúng phiên bản và điều khoản. Các ô tổng hợp đếm quy tắc, từng dòng đếm đối tượng được kiểm tra. Có tối đa 5 ví dụ trên mỗi dòng.

- **Chưa đạt** có ít nhất một vi phạm. **Đạt** có dữ liệu, đủ bằng chứng và không phát hiện vi phạm.
- **Thiếu bằng chứng** có thể do chưa chạy kiểm tra IFC theo phiên bản và cấu hình hiện tại, thiếu nhật ký chuyển trạng thái hoặc mô-đun liên quan đang tắt. **Chưa có dữ liệu** nghĩa là chưa có đối tượng phù hợp. **Khi thao tác** dành cho việc kiểm tra tính độc lập tại thời điểm quyết định phê duyệt.
- Báo cáo đánh giá dữ liệu hiện tại theo các quy tắc đã duyệt, trong phạm vi người xem được phép truy cập. Bước tải lên xét bản hiện tại, bước trình duyệt xét đúng phiên bản trong đợt đang mở. Bảng 4D xét công việc trên mô hình hiện tại, bảng 5D xét cả dòng dự toán trong bản nháp, bước bàn giao xét các đợt duyệt. Hồ sơ cũ có thể chưa đạt quy định mới. Báo cáo không tự sửa hoặc thu hồi hồ sơ.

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
