# Kiểm tra va chạm IFC trong NNI-CDE

## Chạy kiểm tra

1. Trong **Hồ sơ**, tải ít nhất hai tệp `.ifc` của dự án lên CDE. Các mô hình cần cùng gốc tọa độ và hướng trục. Nên đối chiếu một trục và cao độ chuẩn trong trình xem 3D trước khi chạy.
2. Vào **Phối hợp → Va chạm IFC**. Chọn từ 2 đến 12 tệp khác nhau và phiên bản cần kiểm tra. Dùng **Thêm mô hình** để đưa thêm bộ môn vào cùng lần quét.
3. Kiểm tra gợi ý bộ môn. Ví dụ, tên `DA01-TK-ZZ-01-M3-A-0002.ifc` gợi ý Kiến trúc từ trường thứ sáu. Có thể đổi thành Kết cấu, Cơ điện hoặc bộ môn phù hợp với quy ước của dự án. Mỗi tệp được gán một bộ môn cho lần quét.
4. Chọn chế độ, ngưỡng và các cặp bộ môn cần kiểm tra trong ma trận rồi bấm **Chạy kiểm tra**. Máy chủ tự so sánh các cấu kiện giữa từng cặp tệp được bật, kể cả khi hai tệp cùng bộ môn. Có thể chuyển sang trang khác và mở lại báo cáo trong **Lịch sử kiểm tra**.

| Chế độ | Khi nào hệ thống báo kết quả |
| --- | --- |
| Giao cắt | Hai cấu kiện xuyên nhau sâu hơn ngưỡng bỏ qua. Chỉ tiếp xúc mặt không tạo kết quả ở chế độ này. Độ xuyên là giá trị ước tính từ lưới tam giác. |
| Khoảng hở | Khoảng cách nhỏ hơn mức yêu cầu. Ví dụ, đặt 50 mm sẽ báo khe hở 30 mm, hai mặt tiếp xúc và cả trường hợp xuyên nhau. |

Ngưỡng nhập bằng mm, tối đa 10.000 mm. Khoảng hở yêu cầu phải lớn hơn 0. Giá trị khởi đầu 0 mm cho giao cắt và 50 mm cho khoảng hở chỉ là gợi ý của phần mềm. Điều phối viên cần đối chiếu với BEP và yêu cầu kỹ thuật của dự án.

## Xử lý kết quả

- Chọn nhóm bộ môn, ví dụ **Kiến trúc × Cơ điện**. Mỗi kết quả có tên, lớp IFC, mã GlobalId của hai cấu kiện và tọa độ XYZ theo trục IFC, đơn vị mét.
- Bấm **Xem 3D** để mở đúng hai phiên bản, cô lập và tô màu cặp cấu kiện. Có thể bỏ chọn **Chỉ hiện hai cấu kiện này** để xem xung quanh. Bấm **Về báo cáo** để tiếp tục.
- Chọn **Tạo vấn đề**. Kiểm tra tiêu đề, mô tả, người phụ trách, hạn xử lý và mức ưu tiên trước khi bấm **Tạo**. Vấn đề lưu góc nhìn, hai phiên bản IFC và các GlobalId. Nội dung vấn đề được chia sẻ trong dự án và có thể phát sinh thông báo cho người nhận. Xóa chi tiết nhạy cảm khỏi mô tả trước khi gửi.
- Từ báo cáo, hệ thống nhận diện vấn đề đã tạo theo nhãn `NNI-IFC` cùng cặp mã tệp và GlobalId. Giữ nguyên nhãn và góc nhìn gốc để tái sử dụng liên kết qua các phiên bản. Nếu hai người cùng tạo một vấn đề, máy chủ trả về số vấn đề đã có cho người gửi sau. Mở lại báo cáo để kiểm tra. Trong Revit, dùng **NNI-CDE → Vấn đề BCF** để xem góc nhìn ban đầu.

## Theo dõi phiên bản và tiến độ

1. Quản trị viên dự án mở một lần kiểm tra thành công trên các phiên bản hiện hành rồi bấm **Tự quét khi có phiên bản mới**. Mỗi tổ hợp tệp, kiểu kiểm tra và ngưỡng chỉ có một cấu hình đang theo dõi. Chọn **Dừng tự quét** tại báo cáo gốc để dừng cho lần tiếp theo. Các lần đã chạy và các tác vụ đã xếp hàng vẫn được giữ.
2. Khi NNI-CDE lập chỉ mục thành công cho phiên bản IFC mới nhất của một tệp đang theo dõi, máy chủ dùng phiên bản hiện hành của tất cả tệp trong nhóm để chạy lại. Máy chủ giữ bộ môn, chế độ và ngưỡng của báo cáo gốc. Tài khoản bật theo dõi cần còn hoạt động, còn quyền quản trị và xem các tệp. Kiểm tra trạng thái lập chỉ mục và quyền nếu không thấy lần chạy mới. Trong **Lịch sử kiểm tra**, mở dòng **Tự động** rồi dùng liên kết **Cấu hình theo dõi** để về báo cáo gốc.
3. **So sánh với** mặc định chọn lần thành công gần nhất trước đó trong lịch sử có cùng tệp, kiểu kiểm tra và ngưỡng. Chọn một mốc khác hoặc **Xem riêng lần này**. Phần mềm so sánh theo cặp mã tệp và GlobalId, không phụ thuộc thứ tự nạp mô hình. Nếu phần mềm xuất IFC đổi GlobalId, một cấu kiện có thể được ghi nhận là cũ đã mất và mới phát sinh.
4. Bấm thẻ thay đổi hoặc tên bộ môn và đơn vị để lọc danh sách. Có thể kết hợp các điều kiện. Nút **Tất cả** bỏ bộ lọc. **Làm mới** cập nhật thông tin vấn đề sau khi giao việc hoặc đổi trạng thái.

| Nhóm | Ý nghĩa |
| --- | --- |
| Mới phát sinh | Chỉ có ở lần hiện tại. |
| Còn tồn tại | Có ở cả hai lần, kể cả khi độ xuyên hoặc khoảng hở thay đổi. |
| Không thấy ở lần quét này | Chỉ có ở mốc cũ. **Xem 3D bản cũ** mở lại hai phiên bản trước. Cần xác minh trước khi đóng vấn đề. |
| Mốc ban đầu | Đang xem riêng một lần kiểm tra. |

**Tiến độ xử lý** tính trên toàn bộ các cặp trong hai lần kiểm tra, mỗi cặp khớp chỉ tính một lần. Đơn vị lấy từ đơn vị được giao, sau đó từ đơn vị của người phụ trách. Quá hạn gồm vấn đề chưa đóng có hạn trước ngày hiện tại trên máy người xem. Việc biến mất khỏi mô hình không tự đóng vấn đề. Khi vấn đề đã đóng nhưng va chạm quay lại, hãy mở vấn đề cũ để quyết định xử lý tiếp.

**Xuất Excel** tải bảng chi tiết. **In / Lưu PDF** mở bản xem trước, bấm lần nữa và chọn lưu PDF trên khổ A4 ngang. Hai bản xuất đều chứa toàn bộ nhóm kể cả khi đang lọc. Trong bản in, số trong ngoặc vuông chỉ thứ tự tệp ở dòng hiện tại hoặc dòng so sánh. Chia báo cáo theo bộ môn nếu trình duyệt gặp khó khăn với nhiều nghìn dòng.

## Trung tâm điều phối BIM

### Ma trận và dung sai

Chọn **Đơn vị thiết kế** của từng mô hình để tính KPI. Nếu chưa biết đơn vị, giữ lựa chọn mặc định. Đơn vị thiết kế của tệp có thể khác đơn vị được giao xử lý vấn đề.

Trong **Ma trận kiểm tra bộ môn**, nhập ngưỡng theo mm ở ô có hộp nhập. Nửa còn lại hiển thị cùng giá trị. Ô trống dùng ngưỡng chung. Bỏ dấu chọn để loại cặp khỏi phạm vi quét. Phải giữ ít nhất một cặp. Chỉ có thể kiểm tra hai mô hình cùng bộ môn khi chúng là hai tệp khác nhau. Một lần quét dùng chung kiểu kiểm tra. Ngưỡng khoảng hở phải lớn hơn 0. Các ngưỡng tối đa 10.000 mm.

Ví dụ, chọn **Khoảng hở**, nhập 10 mm ở ngưỡng chung và 50 mm cho Kiến trúc × Cơ điện. Khoảng hở 30 mm của cặp này sẽ được ghi nhận. Đây là số liệu minh họa. Hãy dùng dung sai do dự án quy định. Tự quét giữ lại ma trận và đơn vị đã chọn. So sánh yêu cầu cùng tệp, chế độ, ngưỡng chung và ngưỡng áp dụng cho từng cặp tệp.

### Xét từng va chạm

- Mở **Xét va chạm** để xem lịch sử. Quản trị viên dự án có thể chọn **Chấp thuận**, **Loại trừ** hoặc chuyển lại **Cần xử lý**. Nhập lý do rồi chọn **Lưu quyết định**. Nếu một người khác đã lưu trước, hãy làm mới báo cáo và đọc lại lịch sử.
- Quyết định áp dụng cho cặp cấu kiện trong đúng lần quét. Nó không xóa kết quả hình học và không tự đóng vấn đề đã giao. Lần quét mới cần được xét lại. Bộ lọc **Quyết định** cho phép xem từng nhóm. Cặp không còn va chạm ở phiên bản hiện tại chỉ xuất hiện để đối chiếu.
- Khi cần gợi ý, chọn **Phân tích bằng AI** và chọn Codex CLI hoặc Claude Code đã đăng nhập trên máy chạy NNI-CDE. Chỉ dùng trên máy cá nhân chạy cục bộ với `.\tools\start-vi.ps1 -Cli`, đúng tài khoản quản trị đã cấu hình và có quyền gửi dữ liệu ra ngoài. Chính sách của hệ thống, dự án hoặc một trong hai tệp có thể chặn chức năng này.
- Đọc câu hỏi và thông tin cấu kiện tại **Xem trước**. Chỉ xác nhận khi được phép gửi nội dung đó cho nhà cung cấp. Đổi nhà cung cấp phải xem lại. Không gửi toàn bộ tệp IFC. Kỹ sư kiểm chứng nguyên nhân và biện pháp trong mô hình trước khi quyết định.

### KPI và biên bản

**Không cần xử lý (%)** bằng 100 × (số cấu kiện đã quét − số cấu kiện còn liên quan tới ít nhất một cặp cần xử lý) / số cấu kiện đã quét. Mỗi cấu kiện chỉ tính một lần trong từng tệp. Một cặp có thể được tính cho hai đơn vị. Chỉ xét mô hình có cặp bật kiểm tra. Dấu gạch ngang biểu thị thiếu số liệu, ví dụ báo cáo trước khi nâng cấp. Chỉ số phản ánh phạm vi phối hợp đã quét, không chứng nhận chất lượng toàn bộ mô hình hay mức tuân thủ ISO 19650.

Chọn **Biên bản họp phối hợp BIM**, kiểm tra ngày, nhập thành phần và kết luận. Bản dự thảo tự tổng hợp phiên bản, dung sai, KPI, các cặp, quyết định và lý do, vấn đề liên kết, người phụ trách và hạn xử lý. Chọn **Xuất Excel** hoặc **In / Lưu PDF** bên trong khung biên bản. Biên bản bao gồm tất cả các nhóm dù đang lọc. Các trường nhập cho cuộc họp chỉ giữ trên trang. Hãy xuất trước khi đổi mốc so sánh hoặc rời trang. Muốn lưu hành, tải bản đã rà soát lên **Hồ sơ** và trình duyệt theo quy trình dự án.

## Phân công và xác minh va chạm

### Giao ngay theo cụm

1. Chạy kiểm tra trên **phiên bản hiện hành** của từng tệp. Mở **Cụm theo cấu kiện** để xem các cặp nối với nhau qua một hoặc nhiều cấu kiện chung trong cùng cặp bộ môn. Ví dụ, một ống và một máng cáp cùng vướng một tường tạo thành một cụm gồm 2 cặp và 3 cấu kiện. GlobalId được đối chiếu riêng theo tệp. Số thứ tự cụm chỉ dùng trong báo cáo hiện tại.
2. Quản trị viên dự án chọn **Giao nhóm** ở dòng bộ môn cần xử lý. Danh sách xem trước lấy tối đa 50 cặp đang cần xử lý, chưa có vấn đề và thỏa bộ lọc. Chọn bên chịu trách nhiệm trong cặp bộ môn, thành viên đang hoạt động, ưu tiên và thời hạn từ 1 đến 365 ngày. Kiểm tra thông tin trước khi xác nhận. Thành viên dự án có thể xem nội dung vấn đề, người nhận có thể nhận thông báo.
3. Mỗi cặp tạo một vấn đề để giữ đúng hai mã cấu kiện và phiên bản nguồn. Ví dụ nhãn `NNI-MEP` chỉ bộ môn chịu trách nhiệm, còn đơn vị thống kê lấy theo thông tin giao việc. Máy chủ bỏ qua cặp đã có vấn đề, đã chấp thuận hoặc loại trừ trong lần quét này, thiếu mã duy nhất hoặc thiếu dữ liệu hình học. Dùng **Làm mới** sau khi người khác cập nhật báo cáo. Có thể tiếp tục giao các cặp còn lại.

### Tự giao khi tải lên phiên bản mới

- Bật **Tự quét khi có phiên bản mới** ở báo cáo gốc, chọn **Tự giao cặp mới** bên cạnh từng cặp bộ môn rồi **Lưu thiết lập**. Có thể đặt quy tắc cả khi chưa phát sinh va chạm. Mặc định chưa có quy tắc tự giao. Bộ lọc hiển thị chỉ giới hạn thao tác giao thủ công.
- Máy chủ theo dõi phiên bản tiếp theo của **cùng tệp**. Tệp mới có mã riêng cần được thêm vào lần quét mới. Khi lập chỉ mục xong, máy chủ dùng ma trận, phương pháp và ngưỡng đã lưu để kiểm tra phiên bản hiện hành của cả nhóm.
- Máy chủ chỉ tự giao cặp mới so với lần quét thành công trước của cấu hình theo dõi, tối đa 50 cặp trên toàn lần quét. Các cặp còn tồn tại vẫn giữ liên kết cũ. Vấn đề đã đóng cũng được giữ để người phụ trách xem lại. Quyết định chấp thuận hoặc loại trừ chỉ áp dụng cho từng lần quét.
- Để đổi quy tắc, vào **Cấu hình theo dõi → Sửa quy tắc**. **Tắt tự giao** dừng giao cho cặp đó. **Dừng tự quét** xóa mọi quy tắc giao của báo cáo gốc, vẫn giữ lịch sử và vấn đề. Nếu thay đổi quy tắc trong lúc đang quét, chỉ quy tắc không thay đổi từ lúc xếp hàng mới được thực hiện.
- Nếu tự giao chưa hoàn tất, kiểm tra quyền quản trị, quyền xem tệp, mô-đun vấn đề, tư cách thành viên và các trường bắt buộc. Kết quả hình học vẫn được giữ. Giao thủ công phần còn thiếu sau khi rà soát.

### Xác minh sau khi sửa

Chọn **Xác minh va chạm** trên dòng đã có vấn đề. Máy chủ tra lần quét thành công sử dụng các phiên bản hiện hành của cùng bộ tệp, cùng phương pháp và dung sai. Kết quả xác minh luôn dựa trên phiên bản hiện hành kể cả khi mở từ một báo cáo cũ. Hãy đối chiếu số phiên bản trong hộp thoại.

| Kết quả | Việc cần làm |
| --- | --- |
| Vẫn còn va chạm | Kiểm tra ngưỡng và khoảng cách. Giá trị âm biểu thị độ xuyên ước tính. |
| Không còn va chạm theo quy tắc đã quét | Cả hai cấu kiện vẫn có hình học, GlobalId duy nhất và lớp IFC phù hợp. Kỹ sư xem lại trước khi đóng vấn đề. |
| Chưa có kết quả | Chờ lập chỉ mục và quét xong hoặc chạy lại đúng bộ tệp và ma trận. |
| Cần xác minh | Kiểm tra GlobalId, lớp IFC và hình học bị thiếu hoặc trùng. Vấn đề cũ thiếu tham chiếu tới lần quét gốc cần được kiểm tra thủ công. |

Trong **NNI-CDE → Phối hợp → Vấn đề BCF** của Revit, bật **Chỉ hiện va chạm IFC** rồi chọn **Xem chi tiết → Xác minh va chạm**. Phần trên kiểm tra giao khối trên mô hình đang mở và các liên kết đã nạp. Phần dưới là kết quả IFC của CDE. Có thể thấy hai kết quả khác nhau khi chưa xuất lại IFC, liên kết chưa cập nhật hoặc dự án có yêu cầu khoảng hở. Xuất lại cùng tệp, chờ quét rồi đối chiếu trước khi đổi trạng thái. Xem thêm [hướng dẫn Publisher](../../tools/revit-nni/README.vi.md).

## Phạm vi và vận hành

- Tính năng đọc IFC có hình học và GlobalId. Chưa kiểm tra va chạm trong cùng một tệp, chưa tự ghép mô hình khác gốc bằng IfcMapConversion. Nên xuất cùng hệ tọa độ từ Revit. Tệp RVT cần xuất IFC trước.
- Mỗi lần quét giới hạn 100.000 cấu kiện, 5 triệu tam giác, 500.000 cặp cần tính chi tiết, 5.000 kết quả và 5 phút cho bộ tính. Khi vượt giới hạn, chia theo khu vực, tầng hoặc bộ môn rồi chạy lại. Lịch sử xét 100 lần kiểm tra gần nhất của dự án cùng các báo cáo gốc đang theo dõi và chỉ hiển thị báo cáo khi người dùng còn quyền xem toàn bộ tệp nguồn.
- Cập nhật cả máy chủ, thư viện dùng chung và web. Sao lưu cơ sở dữ liệu trước khi nâng cấp. Chạy `npm run build` và khởi động lại bằng `.\tools\start-vi.ps1` trên Windows. Lần khởi động đầu áp dụng migration `0087_nni_ifc_scans`, `0088_ifc_lifecycle`, `0089_ifc_center` và `0092_ifc_routing` nếu chưa có. Lần quét sau nâng cấp lưu lớp IFC theo mã cấu kiện có hình học của từng phiên bản để phục vụ xác minh. Việc theo dõi tự động mặc định tắt. Dùng cùng thư mục dữ liệu đã cấu hình cho máy chủ. Cập nhật Publisher để dùng lệnh xác minh ngay trong Revit.
