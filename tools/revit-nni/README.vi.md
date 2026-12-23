# NNI-CDE Publisher cho Revit

## Dùng trên máy đã cài

1. Mở Revit và một dự án. Bản thử nghiệm chưa ký số. Nếu Revit hỏi về **NNI-CDE Publisher**, kiểm tra nguồn và đường dẫn DLL. Chỉ chọn **Load Once** nếu bạn tin cậy bản dựng và muốn nạp cho lần chạy này.
2. Vào **NNI-CDE → Kết nối**. Mỗi phiên Revit mới dùng mặc định **NNI trực tuyến** tại [https://cde.nnibim.com](https://cde.nnibim.com). Bấm **Kiểm tra máy chủ** để xác minh ứng dụng qua HTTPS. Bước này không gửi khóa.
3. Chọn **Mở tài khoản** để đến [Tài khoản trên máy chủ NNI](https://cde.nnibim.com/account) hoặc trang tài khoản tương ứng với địa chỉ đang nhập. Đăng nhập trong trình duyệt và kiểm tra bạn đã có quyền vào dự án. Vào **Mã thông báo truy cập API** và tạo khóa cá nhân **Đọc + viết**, giới hạn theo dự án và thời hạn. Cần quản trị viên cho phép tạo khóa có quyền ghi. Sao chép khóa vừa tạo vào ô **Khóa API cá nhân** trong Revit. Không dùng mật khẩu đăng nhập hoặc khóa của máy chủ khác.
4. Bấm **Chọn dự án** và xác nhận đúng địa chỉ. Chọn dự án, chọn WIP rồi mở thư mục của nhóm bằng nút **Mở thư mục con**, phím Enter hoặc nhấp đúp. Kiểm tra đường dẫn rồi chọn **Dùng thư mục này**. Đổi dự án hoặc thư mục trên cùng máy chủ qua **Kết nối → Đổi thư mục**. Kiểm tra lại đích khi chuyển mô hình trong cùng phiên Revit.
5. Chọn **ISO 19650**. Nhập mã hồ sơ không có đuôi tệp. Ví dụ mô hình `DA01-TK-ZZ-01-M3-A-0002`, bản vẽ `DA01-TK-ZZ-01-DR-A-0001`. Đối chiếu với mã dự án và quy tắc thật. Trạng thái lấy từ thư mục. Ví dụ WIP trong mẫu NNI thường dùng S0 và P01.01. Kiểm tra lại từng lần phát hành.

### Đổi giữa máy chủ trực tuyến và cục bộ

Để dùng bản cục bộ, chạy `.\tools\start-vi.ps1` từ thư mục mã nguồn NNI-CDE đã dựng. Nếu dùng trợ lý Codex hoặc Claude trên máy, thêm `-Cli`. Giữ cửa sổ máy chủ mở. Chọn **Máy cục bộ** để điền [http://127.0.0.1:8787](http://127.0.0.1:8787) hoặc nhập địa chỉ và cổng khác. Với máy chủ từ xa, dùng HTTPS.

Đổi địa chỉ sẽ xóa khóa vừa nhập. Chọn **Kết nối mới** để chuyển máy chủ. Phiên đang hoạt động chỉ được thay thế sau khi chọn xong đích mới. Nếu hủy hoặc kết nối thất bại, hãy kiểm tra máy chủ và thư mục đang hoạt động trước khi gửi. Dùng **Ngắt kết nối** để bỏ khóa của phiên hiện tại. Không có khóa nào được Publisher lưu trên đĩa.

## Kiểm tra mô hình trước khi xuất

Khi chọn IFC hoặc RVT ở **ISO 19650** hoặc **Xuất mô hình**, xem phần **Kiểm tra mô hình trước khi xuất** trong cửa sổ xác nhận. Publisher đọc mô hình chính đang mở, hiển thị tọa độ chia sẻ của gốc nội bộ, góc hướng Bắc, số tầng, lưới trục và cảnh báo trùng từ Revit. Các tham chiếu này có thể khác hệ tọa độ được ghi trong IFC.

Nếu máy chủ đã lưu quy tắc BEP, Publisher đối chiếu nhãn trục, cao độ dự án và tìm tham số cùng tên trên cấu kiện hoặc kiểu. Kiểm tra tham số sơ bộ áp dụng cho tường, sàn, cửa đi, cửa sổ và yêu cầu chung `*` trên các phần tử thuộc nhóm mô hình độc lập với khung nhìn. Không quét mô hình liên kết. Danh sách chỉ trích một số ví dụ để định vị bằng ID. Ánh xạ tham số khi xuất có thể làm thay đổi kết quả.

Chọn **Hủy** để sửa hoặc **Xác nhận gửi** để tiếp tục. Kiểm tra sơ bộ không tự sửa và không chặn xuất vì điểm. Nếu dự án có ngưỡng, máy chủ kiểm tra bản IFC đã xuất khi trình duyệt. Khi bị từ chối, vào **Phối hợp → Chất lượng mô hình** trên web, kiểm tra đúng phiên bản, sửa nguồn và gửi phiên bản mới. Nếu chỉ gửi RVT thì không có điểm IFC.

## Trình duyệt ngay sau khi xuất

1. Dùng **Xuất mô hình**, **Xuất bản vẽ** hoặc **Đồng bộ**. Khi CDE xác nhận đủ tệp, kiểm tra tên, phiên bản, lần sửa đổi và mục đích sử dụng rồi chọn **Trình duyệt ngay**. Chọn **Đóng** nếu chỉ muốn lưu hồ sơ.
2. Chọn quy trình, nhập tên phiếu và bỏ chọn các tệp không cần duyệt. Phiếu chỉ liệt kê các phiên bản vừa gửi. Nếu người khác tải V2 lên sau khi bạn gửi V1, phiếu của bạn vẫn giữ V1. Với lô trên 500 tệp, tự chọn tối đa 500 tệp cho phiếu này.
3. Nếu quy trình yêu cầu, chọn thư mục nhận và mục đích sử dụng ở đích. Ví dụ, để chuyển từ WIP sang Shared, chọn quy trình kiểm tra nhóm, thư mục Shared và S2 nếu dự án cho phép.
4. Chọn **Xem trước phiếu**. Kiểm tra lại quy trình, đích và danh sách phiên bản rồi chọn **Gửi xét duyệt**. Hủy trước khi xác nhận vẫn giữ các tệp đã tải lên. Nếu mất kết nối lúc gửi phiếu, kiểm tra danh sách phiếu trên CDE trước khi thử lại.

Publisher dùng mã `versionId` máy chủ trả về cho từng tệp và đối chiếu lại khi xem trước và khi tạo phiếu. Nếu máy chủ cũ thiếu mã hoặc trả mã trùng, nút **Trình duyệt ngay** bị khóa. Nếu chỉ một phần lô được tải lên, kiểm tra kết quả trong **Hồ sơ**. Lệnh **Gửi xét duyệt** trên Ribbon đọc các phiên bản hiện tại của thư mục, vì vậy hãy đối chiếu số phiên bản khi dùng lệnh này sau đó.

## Theo dõi phiếu trong Revit

1. Khi đang mở dự án Revit, vào **NNI-CDE → Phối hợp → Theo dõi phiếu**. Kiểm tra máy chủ và tên dự án hiển thị. Danh sách gồm các phiếu bạn được phép xem trong toàn dự án, kể cả phiếu do thành viên khác tạo.
2. Nếu đã kết nối, lệnh dùng dự án hiện tại. Nếu chưa kết nối, bạn có thể dùng khóa **chỉ đọc** và chọn dự án mà không cần chọn thư mục. Phiên tạm này kết thúc khi đóng cửa sổ theo dõi.
3. Tìm theo số, mã hoặc tên phiếu. Chọn **Đến lượt tôi** để xem việc đang chờ bạn hoặc **Quá hạn** để xem các bước đã trễ hạn. Hạn xử lý hiển thị theo giờ trên máy. **Làm mới** tải lại dữ liệu và giữ bộ lọc.
4. Nhấp đúp hoặc chọn **Xem chi tiết** để kiểm tra quy trình, người gửi, thư mục nhận và kết quả từng phiên bản. Một phiếu đã hoàn tất vẫn có thể gồm tệp phải sửa và trình lại. Nếu báo **Lỗi sao chép**, kiểm tra thư mục nhận trên CDE trước khi phát hành.
5. Chọn **Mở phiếu trên web** để xem ý kiến hoặc xử lý theo quyền của bạn. Trình duyệt dùng phiên đăng nhập riêng. Đường dẫn chỉ chứa địa chỉ máy chủ, mã dự án và mã phiếu. Khóa API không được đưa vào đường dẫn.

## Tạo vấn đề từ góc nhìn 3D

1. Mở góc nhìn 3D của mô hình và chỉnh khung nhìn để thấy rõ vị trí cần xử lý. Chọn một hoặc nhiều cấu kiện rồi vào **NNI-CDE → Phối hợp → Tạo vấn đề**. Nếu chưa chọn, chọn các cấu kiện khi Revit yêu cầu rồi bấm **Finish**. Dùng **Esc** để hủy lượt chọn. Nếu có liên kết, dùng hộp thoại **Chọn cấu kiện phối hợp** như hướng dẫn dưới đây.
2. Kiểm tra dự án và tên khung nhìn. Khi chưa kết nối, nhập khóa có quyền ghi và chọn dự án. Muốn liên kết với mô hình trên web, dùng **Kết nối** trước để chọn thư mục chứa IFC.
3. Nhập tiêu đề, mô tả và mức ưu tiên. Chọn thành viên đã hoạt động trong dự án để giao việc. Đánh dấu ô **Hạn xử lý** rồi chọn ngày. Bỏ trống người nhận hoặc bỏ dấu chọn nếu chưa cần phân công hoặc đặt hạn.
4. Nếu thư mục có IFC, đánh dấu những tệp tương ứng với các bộ môn liên quan. Có thể gắn tối đa 100 tệp trong cùng thư mục. CDE giữ đúng mã phiên bản đang hiển thị khi chọn. Nếu để trống, ảnh và mã cấu kiện vẫn được gửi. Bạn có thể cần mở mô hình tương ứng trên web.
5. Chọn **Xem trước** để kiểm tra ảnh, số cấu kiện, dự án, phiên bản, người nhận và thời hạn. **Quay lại** để sửa. Nếu ảnh chưa đúng, hủy lệnh và điều chỉnh góc nhìn trong Revit. Chỉ khi chọn **Tạo trên CDE**, Publisher mới gửi dữ liệu vấn đề và có thể thông báo cho người được giao.
6. Sau khi có số vấn đề, chọn **Mở trên web** hoặc xem lại bằng **Vấn đề BCF**. Nếu bị ngắt kết nối khi gửi, kiểm tra danh sách trước khi tạo lại.

Ảnh PNG lấy từ vùng nhìn 3D trong Revit. Kiểm tra cả các đối tượng xung quanh trong ảnh trước khi gửi. Add-in không tải tệp RVT hoặc IFC lên trong lệnh này. Máy chủ nhận ảnh, mã IFC và thông số camera theo hệ tọa độ nội bộ Revit quy đổi sang mét. Nếu mô hình IFC xuất theo gốc tọa độ khác, góc nhìn trên web có thể lệch. Hãy đối chiếu ảnh và mã IFC.

### Phối hợp mô hình chính và Revit Link

1. Dùng máy chủ NNI-CDE và Publisher cùng bản có hỗ trợ Revit Link. Nếu máy chủ đang chạy bản cũ, cập nhật bản dựng và khởi động lại trước khi tạo vấn đề để lưu đủ thông tin vị trí.
2. Mở mô hình phối hợp. Kiểm tra các tệp kiến trúc, kết cấu và cơ điện trong **Manage Links**. Chỉ chọn cấu kiện trong mô hình chính hoặc liên kết trực tiếp đã nạp. Không hỗ trợ chú thích, cả tệp liên kết hay liên kết lồng nhau.
3. Trong **Tạo vấn đề**, chọn **Thêm từ mô hình chính** hoặc **Thêm từ Revit Link**. Chọn cấu kiện rồi bấm **Finish** sau mỗi lượt. Ví dụ, chọn dầm kết cấu ở lượt đầu và ống gió cơ điện ở lượt sau. Trên Revit 2022, luôn dùng **Thêm từ Revit Link** để chọn bên trong liên kết.
4. Kiểm tra danh sách và mã từng vị trí đặt. Nếu cần chọn lại, bấm **Bỏ chọn tất cả**. Chọn **Tiếp tục** khi đã đủ. Giới hạn 5.000 cấu kiện. Các cấu kiện trong cùng một vị trí phải có mã IFC khác nhau.
5. Mở lại đúng mô hình phối hợp để định vị. Publisher gửi mã IFC kèm mã định danh của từng lần đặt liên kết. Di chuyển hoặc xoay liên kết vẫn giữ định danh, nhưng xóa rồi đặt lại có thể tạo mã mới. BCF 2.1 và 3.0 lưu thông tin này trong `OriginatingSystem` và `AuthoringToolId`. Phần mềm khác có thể bỏ hai trường này khi xuất lại.

## Xử lý vấn đề IFC và BCF trong Revit

Với lỗi do NNI-CDE tạo từ kiểm tra IFC, bật **Chỉ hiện lỗi chất lượng mô hình** để lọc nhãn `NNI-QA`. Tìm theo số vấn đề, tên tham số như `FireRating` hoặc GlobalId. Đối chiếu tên tệp và phiên bản trong mô tả trước khi định vị. Sau khi sửa, xuất phiên bản mới của cùng tệp IFC rồi đối chiếu trên web ở **Phối hợp → Chất lượng mô hình → Theo dõi khắc phục**. Khi kiểm tra tự động chưa bật, chọn phiên bản mới và bấm **Kiểm tra mô hình**. Người kiểm tra xác nhận kết quả và cập nhật trạng thái vấn đề.

1. Mở mô hình nguồn rồi chọn **NNI-CDE → Phối hợp → Vấn đề BCF**. Nếu đang kết nối, lệnh mở dự án CDE hiện tại. Nếu chưa kết nối, có thể chọn dự án tạm mà không cần chọn thư mục tải lên.
2. Các vấn đề tạo trên CDE và các chủ đề BCF đã nhập vào dự án dùng chung danh sách. Để nhận tệp BCF từ bên ngoài, nhập tệp trên NNI-CDE web trước, sau đó chọn **Làm mới** trong Revit. Dùng **Chỉ xem việc của tôi**, bộ lọc trạng thái hoặc tìm theo số và tiêu đề.
3. Mở **Xem chi tiết** để đọc mô tả, thời hạn, người xử lý và trao đổi gần nhất. Dùng **Mở trên web** để xem ảnh và góc nhìn gốc. Trình duyệt sử dụng phiên đăng nhập riêng.
4. Mở góc nhìn **3D song song** rồi chọn **Định vị trong Revit**. Publisher tính vùng phóng theo vị trí và góc xoay hiện tại của liên kết. Revit 2024–2027 hỗ trợ tô chọn cấu kiện liên kết. Revit 2022 chỉ phóng tới vùng liên kết và vẫn tô chọn được cấu kiện của mô hình chính.
5. Lệnh đọc mã IFC từ điểm ghim, vùng chọn BCF hoặc góc nhìn chỉ cô lập một cấu kiện. Khi không có mã vị trí, chỉ mã IFC khớp duy nhất trong các mô hình đã nạp mới được chọn. Nếu thiếu liên kết, mã trùng hoặc vị trí đã thay đổi định danh, kiểm tra **Manage Links** và phiên bản mô hình. Nếu nút bị khóa, kiểm tra xem vấn đề có lưu mã cấu kiện hay chỉ chứa ảnh và camera.
6. Chọn **Phản hồi**, nhập nội dung rồi bấm **Gửi phản hồi**. Để cập nhật tiến độ, chọn **Đổi trạng thái**, chọn trạng thái mới rồi **Xác nhận thay đổi**. Các thao tác này được gửi riêng và có thể thông báo đến người theo dõi. Kiểm tra nội dung đã lưu trước khi thử lại nếu mất kết nối.

### Xác minh va chạm trong Revit

Trong **Vấn đề BCF**, bật **Chỉ hiện va chạm IFC** để lọc nhãn `NNI-IFC`. Có thể kết hợp với **Chỉ xem việc của tôi** và tìm theo số vấn đề hoặc GlobalId. Mở **Xem chi tiết → Xác minh va chạm**. Lệnh chỉ đọc, không sửa mô hình hoặc tự đóng vấn đề.

- **Mô hình Revit đang mở** tìm hai mã IFC khác nhau, mỗi mã khớp duy nhất trong mô hình chính và liên kết. Publisher đưa các khối đặc về hệ tọa độ mô hình chính, kể cả các biến đổi của liên kết và family, rồi kiểm tra giao thể tích. Trường hợp thiếu liên kết, trùng mã, hình học lưới, không đọc được khối, vượt 64 khối mỗi cấu kiện hoặc 256 cặp khối cần kiểm tra, hay phép giao thất bại đều cần xác minh thêm.
- **Kết quả quét IFC hiện hành trên CDE** đối chiếu các phiên bản hiện tại với quy tắc của lần quét gốc, bao gồm khoảng hở và dung sai. Mã truy cập chỉ đọc dùng được nếu tài khoản có quyền xem vấn đề và các tệp. Phiếu cũ thiếu liên kết tới lần quét gốc có thể hiện **Cần xác minh**.
- Nếu Revit đã hết giao khối, hai cấu kiện vẫn có thể chưa đủ khoảng hở. Xuất lại đúng tệp, chờ CDE quét xong và mở lại hộp thoại. Đối chiếu số phiên bản và GlobalId, ghi phản hồi rồi quyết định trạng thái.

Khóa chỉ đọc dùng được để xem và định vị. Gửi phản hồi hoặc đổi trạng thái cần khóa ghi và quyền tương ứng trên dự án. Nếu có người cập nhật trước, máy chủ có thể báo HTTP 409. Đọc lại thông tin mới rồi quyết định có cần thay đổi nữa hay không.

## So sánh IFC và định vị thay đổi

1. Cập nhật máy chủ và Publisher cùng phiên bản. Kết nối dự án có ít nhất hai phiên bản của một tệp IFC. Lệnh so sánh chỉ cần quyền đọc cả hai phiên bản trong dự án cho phép phối hợp.
2. Mở bản RVT tương ứng với IFC mới, chọn **NNI-CDE → Phối hợp → So sánh IFC**. Chọn tệp, bản mới, bản cũ và bấm **So sánh**. Máy chủ có thể cần thời gian lập lại chỉ mục cũ.
3. Lọc theo loại thay đổi hoặc tìm theo tên, lớp IFC, tầng, bộ môn hay GlobalId. Giữ **Ctrl** hoặc **Shift** để chọn nhiều dòng trên cùng trang rồi bấm **Định vị trong Revit**. Một cấu kiện có thể vừa đổi hình học, vừa đổi vị trí và thuộc tính.
4. Với các dòng đã xóa, mở bản RVT tương ứng với IFC cũ và chọn riêng nhóm này. Nếu mã bị trùng, thiếu hoặc không khớp mô hình đang mở, hãy đối chiếu GlobalId và nguồn xuất.
5. Trên web, vào **Phối hợp → Thay đổi IFC** để mở 3D, xem khối lượng, xuất Excel/PDF hoặc phân tích tác động bằng AI. Xem [hướng dẫn đầy đủ](https://github.com/hienphan0111/sitekeep/blob/vi-iso19650/docs/features/NNI_MODEL_COMPARE.vi.md).

## Giao diện trên màn hình có độ phóng đại cao

Hộp thoại tự đo chữ và xuống dòng theo chiều rộng màn hình. Khi chiều cao bị giới hạn, cuộn phần nội dung phía trên thanh nút để xem đầy đủ. Nút chính và nút Hủy vẫn hiển thị. Khi thay đổi màn hình, có thể đóng rồi mở lại lệnh để Revit nhận DPI của màn hình mới.

Khi tên dự án, quy trình hoặc tệp dài hơn ô chọn, xem nội dung đầy đủ ngay dưới ô. Danh sách tệp có thể cuộn. Khi chuyển giao xong, cửa sổ kết quả liệt kê các tệp và phiên bản đã nhận. Khi hủy trong lúc gửi, đợi thao tác dừng và kiểm tra lại các phiên bản đã có trên CDE.

Các hộp thoại do Publisher tạo dùng chung cách hiển thị. Cửa sổ chọn tệp của Windows, thông báo bảo mật và cảnh báo mô hình của Revit vẫn do hệ thống tương ứng quản lý.

Để kiểm tra bố cục khi phát triển trên Windows, từ thư mục mã nguồn chạy `dotnet run --project tools/revit-nni/tests/ui/Layout.csproj`. Bộ kiểm tra dựng các điều khiển WinForms với dữ liệu mẫu, không cần mở dự án hoặc nhập khóa. Các mức phóng đại mô phỏng gồm 100%, 125%, 150%, 175% và 200%. Bộ kiểm tra dùng 42 tình huống ở 3 kích thước vùng làm việc, tổng cộng 630 lượt kiểm tra. Ngoài ra còn kiểm tra kết quả khi tác vụ hoàn tất, gặp lỗi hoặc bị hủy.

## Nếu không kết nối được

1. Chọn **NNI trực tuyến** cho VPS hoặc dùng đúng địa chỉ trên cửa sổ máy chủ cục bộ. Ví dụ, nếu cổng là 18787 thì nhập `http://127.0.0.1:18787`. Không thêm đường dẫn dự án hoặc `/api/v1`.
2. Dùng **Kiểm tra máy chủ**. Có thể tự mở địa chỉ máy chủ kèm `/api/v1/app-info` trong trình duyệt. Kết quả phải có `"product":"NNI-CDE"`. Publisher cũng kiểm tra bước này trước khi gửi khóa và không tự đổi địa chỉ.
3. Khi báo từ chối kết nối, kiểm tra tiến trình máy chủ và cổng. Khi báo HTTPS, kiểm tra đúng giao thức và chứng chỉ của máy chủ. Không bỏ qua cảnh báo chứng chỉ.
4. HTTP 401 cho biết máy chủ không chấp nhận khóa. Kiểm tra đúng môi trường, thời hạn và trạng thái thu hồi. HTTP 403 yêu cầu kiểm tra quyền của tài khoản và phạm vi khóa. Khóa dùng cho máy chủ thử tạm sẽ không dùng được với cơ sở dữ liệu khác.
5. Nếu báo hết thời gian khi gửi tệp, mở danh sách phiên bản trong CDE trước khi thử lại. Khi báo lỗi cho hỗ trợ, chỉ cung cấp địa chỉ máy chủ, mã lỗi và phiên bản Revit. Giữ kín khóa API.

## Các lệnh trên Ribbon

| Lệnh | Cách dùng |
| --- | --- |
| Kết nối | Khóa chỉ dùng trong bộ nhớ của phiên Revit. Chọn **Ngắt kết nối** trước khi bàn giao máy. Thu hồi khóa trong CDE sau khi dùng xong. |
| Xuất mô hình | Chọn IFC4, RVT hoặc cả hai. IFC xuất từ mô hình đang mở. RVT là bản đã lưu trên đĩa. Hãy lưu trước khi gửi. Publisher đọc được tệp đang mở, tạo bản sao riêng và đối chiếu SHA-256 với tệp nguồn. Nếu nội dung thay đổi trong lúc sao chép, hãy chờ lưu xong rồi thử lại. Với mô hình chia sẻ công việc, chỉ dùng bản local. Không hỗ trợ RVT trên đám mây, Revit Server hay tệp trung tâm trực tiếp. |
| Xuất bản vẽ | Chọn các tờ in được và PDF, DWG hoặc cả hai. Sửa mã từng tờ trong bảng. Mỗi định dạng tạo một tệp cho mỗi tờ. DWG gộp view và dừng nếu cần gửi thêm tệp phụ, chẳng hạn ảnh liên kết. |
| ISO 19650 | Kiểm tra tên theo quy tắc đã cấu hình, trạng thái thư mục, Suitability và Revision. Nếu chưa cấu hình tiêu chuẩn đặt tên, phần tên chỉ được kiểm tra ký tự cơ bản. Máy chủ còn kiểm tra mã trùng, khóa tệp và thuộc tính bắt buộc khi nhận tệp. |
| Đồng bộ | Chọn phiên bản hiện tại và một tệp cùng tên trên máy. Nếu SHA-256 khác, xác nhận để tạo phiên bản mới trên CDE. Publisher dừng nếu tệp thay đổi sau khi so sánh. Với RVT chia sẻ công việc, chỉ chọn bản cục bộ. Lệnh không ghi đè tệp trên máy hay đồng bộ với Revit Central. |
| Gửi xét duyệt | Chọn quy trình, nhập tên phiếu, chọn các phiên bản. Nếu luồng yêu cầu, chọn thư mục đích và mã mục đích sử dụng. Xem trước rồi xác nhận. Ví dụ từ WIP chọn quy trình kiểm tra nhóm, đích Shared và S2 nếu dự án cho phép. |
| Theo dõi phiếu | Lọc phiếu theo trạng thái, xem bước hiện tại, hạn xử lý và kết quả từng phiên bản. Mở đúng phiếu trên web để xử lý. |
| Tạo vấn đề | Chọn cấu kiện trong mô hình 3D, kiểm tra ảnh, gán người xử lý và thời hạn rồi xác nhận gửi. |
| Vấn đề BCF | Tìm vấn đề, định vị cấu kiện IFC, xem và gửi phản hồi, cập nhật trạng thái, mở vấn đề trên web. |
| So sánh IFC | Chọn hai phiên bản của cùng tệp, lọc thay đổi và định vị theo GlobalId trong mô hình đang mở. |
| Trợ lý AI | Chọn Codex CLI, Claude Code, Ollama hoặc Từ khóa. Mở màn hình Tra cứu hồ sơ của cùng dự án trong trình duyệt. Không kèm khóa, câu hỏi hoặc mô hình. Với CLI, cần máy chủ cá nhân đã chạy với `-Cli`, đúng tài khoản quản trị dự án và xác nhận riêng cho từng lượt gửi. |

**Khi gửi nhiều tệp**, add-in chuẩn bị cả lô trước rồi gửi từng tệp. Nếu có sự cố, các phiên bản đã được máy chủ xác nhận vẫn còn. Kiểm tra **Hồ sơ** trước khi thử lại. Nếu CDE đã có phiên bản khác với lúc xem trước, tải lại danh sách trước khi gửi. Việc tải tệp lên WIP không tự chuyển sang trạng thái Published.

## Kiểm thử Publisher nội bộ

Trên Windows, mở PowerShell trong thư mục gốc của mã nguồn và chạy

```powershell
.\tools\revit-nni\Test-Publisher.ps1
```

Bộ kiểm thử cần SDK .NET 10, runtime .NET 8 và Windows Desktop .NET 10, bộ tham chiếu .NET Framework 4.8 và các gói phụ thuộc đã lưu trên máy. Bộ kiểm thử chỉ dùng mã nguồn sao chép vào thư mục tạm, tắt các nguồn gói NuGet, dùng dữ liệu mẫu và phản hồi HTTP giả lập. Không cần mở Revit, kết nối CDE hay nhập khóa. Lệnh không đăng ký add-in.

- Chế độ mặc định dựng riêng từng bản 2022, 2024, 2025, 2026, 2027. Cần API của từng bản trên máy. Riêng bản 2025 có thể dùng hai gói tham chiếu Nice3point 2025.4.60 từ bộ nhớ đệm NuGet. Kết quả xác nhận phiên bản API và 11 lớp lệnh trong mỗi DLL.
- Dùng `-HarnessOnly` trên máy thiếu API Revit. Chế độ này chỉ kiểm tra giao thức, dữ liệu mẫu và bố cục WinForms. Dùng `-KeepArtifacts` để giữ thư mục tạm phục vụ chẩn đoán.
- Kết quả đạt khi không có lỗi, đủ 630 lượt bố cục, kiểm tra hủy tác vụ và dòng cuối báo `Offline Publisher checks passed`. Khi có lỗi, xem bước đầu tiên thất bại trước khi thử lại.

Để kiểm tra riêng VPS từ máy phát triển, chạy `dotnet run -c Release --project tools/revit-nni/tests/Contract.csproj -- --probe-nni`. Lệnh chỉ gọi `/api/v1/app-info` qua HTTPS bằng mã kiểm tra của Publisher. Vẫn cần xác nhận quyền dự án bằng khóa cá nhân trong Revit.

### Nghiệm thu trong Revit

Chỉ thực hiện các bước dưới đây trong dự án thử, dùng bản sao mô hình và thư mục WIP dành riêng cho thử nghiệm. Ghi lại phiên bản Revit, phiên bản API, DPI và kết quả từng bước. Kết quả kiểm thử ngoại tuyến chỉ xác nhận khả năng biên dịch và hành vi với dữ liệu mẫu.

1. Xác nhận tab **NNI-CDE** có đủ 11 lệnh. Mở lại hộp thoại **Xuất mô hình** tại độ phóng đại thực tế. Đường dẫn, mã hồ sơ và nút xác nhận phải đọc được đầy đủ.
2. Xuất IFC4, RVT cục bộ và một tờ PDF/DWG. Đối chiếu tên tệp, số phiên bản và dung lượng trên CDE. Kiểm tra mô hình gốc không bị thay đổi sau khi xuất IFC.
3. Trong **Đồng bộ**, kiểm tra từ chối RVT trung tâm của mô hình mẫu. Đổi nội dung tệp thử sau bước so sánh và trước khi xác nhận. CDE phải giữ nguyên phiên bản cũ.
4. Sau khi gửi lô thử, chọn **Trình duyệt ngay**. Đối chiếu danh sách phiên bản trên phiếu với biên nhận. Nếu CDE từ chối bản cũ, kiểm tra Publisher không tự chọn bản mới hơn.
5. Đối chiếu một GlobalId đã biết trong **So sánh IFC** và **Vấn đề BCF**, gồm cấu kiện chính và liên kết. Kiểm tra ảnh, tọa độ và kết quả định vị. Ghi nhận riêng giới hạn tô chọn liên kết trong Revit 2022.

## Cài trên máy khác

Giải nén gói vào thư mục riêng và kiểm tra nguồn tải trước khi chạy. Mở PowerShell tại thư mục chứa `Install.ps1`.

**Gói mã nguồn** gồm `NniCde.csproj` và các tệp C#. Cần SDK .NET 10 và API của Revit đích. Chạy `.\Test-Publisher.ps1 -HarnessOnly` để kiểm tra giao thức và giao diện. Muốn dựng thử cho riêng Revit 2026, chạy `.\Install.ps1 -Years 2026 -PrepareOnly`. Khi đã sẵn sàng cài, đóng Revit và chạy `.\Install.ps1 -Years 2026`. Thay năm theo phiên bản đã cài trên máy.

**Gói dựng sẵn** có thư mục `bin\Release` chứa DLL đã biên dịch. Đóng Revit rồi chạy

```powershell
.\Install.ps1 -FromPackage
```

Trình cài đăng ký cho người dùng Windows hiện tại. Bổ sung `-Years 2026` để chỉ cài một bản. Dùng `.\Install.ps1 -Uninstall` khi đã đóng Revit để bỏ đăng ký. Lệnh gỡ chỉ xóa manifest NNI-CDE đúng định danh, giữ bản DLL trong thư mục cục bộ.

| Revit | Bản API dùng để dựng | Runtime |
| --- | --- | --- |
| 2022 | 22.0.0.0 | .NET Framework 4.8 |
| 2024 | 24.3.60.0 | .NET Framework 4.8 |
| 2025 | 25.4.60.0, tham chiếu Nice3point | .NET 8 |
| 2026 | 26.5.0.0 | .NET 10 |
| 2027 | 27.3.0.0 | .NET 10 |

Dùng bản cập nhật Revit và runtime tương ứng. Nếu môi trường khác, dựng lại từ mã nguồn với SDK .NET 10 và API của bản Revit đích. Từ thư mục mã nguồn NNI-CDE, chạy `.\tools\revit-nni\Install.ps1 -Years 2026`. Dùng `-PrepareOnly` để chỉ dựng và chuẩn bị manifest. Bản 2025 có thể dựng tham chiếu khi chưa cài Revit 2025. Không phát hành kèm thư viện của Autodesk.

Cần máy chủ NNI-CDE cùng phiên bản có hỗ trợ kiểm tra mã trước khi gửi và kiểm tra phiên bản cũ. Sau khi cập nhật mã nguồn, chạy `npm run build` và khởi động lại máy chủ. Thử trước trong dự án riêng với mô hình mẫu.

[Mã nguồn và hướng dẫn NNI-CDE](https://github.com/hienphan0111/sitekeep/tree/vi-iso19650) · [AGPL-3.0](https://github.com/hienphan0111/sitekeep/blob/vi-iso19650/LICENSE)
