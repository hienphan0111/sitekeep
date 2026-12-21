# NNI-CDE · Môi trường dữ liệu chung cho dự án xây dựng

Bản tùy biến ngày 21/12/2026 từ [SiteKeep Community](https://github.com/sitekeephq/sitekeep/tree/153d2ce6eb9b30361b1dfa4f74d7ce3985d9f99d) theo [AGPL-3.0](LICENSE). [Nhánh vi-iso19650](https://github.com/hienphan0111/sitekeep/tree/vi-iso19650) sử dụng nhận diện NNI, mặc định tiếng Việt và có bốn mẫu dự án. Giữ nguyên định danh kỹ thuật của SiteKeep để tương thích với các gói, mô-đun và tích hợp sẵn có.

![Đăng nhập NNI-CDE](docs/images/nni-login.png)

![Màn hình Hồ sơ của dự án thử nghiệm](docs/images/ho-so-vi.png)

## Chạy trên Windows

Dùng Node.js 22 trở lên và PowerShell. Nếu vừa tải mã nguồn về, chạy một lần tại thư mục gốc, sau đó chạy lại khi đổi mã nguồn hoặc bản dịch.

```powershell
npm ci
npm run build
```

Để mở bản chạy trên máy cá nhân, dùng lệnh sau tại thư mục gốc.

```powershell
.\tools\start-vi.ps1
```

Lần đầu, nhập email và tự đặt mật khẩu quản trị viên có ít nhất 10 ký tự. Mở [http://127.0.0.1:8787](http://127.0.0.1:8787) sau khi máy chủ sẵn sàng. Nếu cổng bận, thêm `-Port 8788`. Nhấn Ctrl+C để dừng. Nếu lần khởi tạo đầu tiên thất bại trước khi tạo tài khoản, dùng `.\tools\start-vi.ps1 -KhoiTao`. Tham số này không đặt lại mật khẩu của tài khoản đã có.

Dữ liệu thử nghiệm dùng PGlite và tệp cục bộ tại `apps/server/data-dev-vi`, đã được Git bỏ qua. Dừng dịch vụ trước khi sao lưu toàn bộ thư mục này. Script chỉ mở cổng trên máy cá nhân. Không đưa tệp dữ liệu, token, mật khẩu hay mô hình thật vào kho công khai.

Nếu triển khai với Docker, xem [hướng dẫn gốc](README.md#quick-start-docker) và dùng cả `docker-compose.yml` lẫn `docker-compose.build.yml` để dựng từ mã nguồn của nhánh này. Ảnh dựng sẵn của dự án gốc chưa có bản Việt hóa.

## Chọn Codex CLI hoặc Claude Code trên máy cá nhân

Mở PowerShell bằng tài khoản Windows đã đăng nhập CLI. Kiểm tra bằng `codex login status` hoặc `claude auth status`. Nếu cần đăng nhập, dùng `codex login` rồi chọn ChatGPT, hoặc `claude auth login` rồi chọn gói Claude của bạn. Chỉ cần cài CLI muốn dùng. Bản đã thử trên Windows dùng Codex CLI 0.177.4 và Claude Code 2.1.353.

```powershell
.\tools\start-vi.ps1 -Cli
```

1. Nhập email **tài khoản NNI-CDE của chính bạn** khi được hỏi. Lần khởi tạo đầu tiên dùng email quản trị viên vừa tạo. Có thể truyền trước bằng `-CliEmail`. Nếu muốn dùng cả Ollama đã chạy ở cổng 11434, dùng `-Cli -TroLy`.
2. Mở [NNI-CDE](http://127.0.0.1:8787) trên máy đó. Trong dự án, vào **Hôm nay → Tra cứu hồ sơ** và chọn **Codex CLI**, **Claude Code**, **Ollama** hoặc **Từ khóa**. Trình duyệt nhớ lựa chọn theo tài khoản và dự án.
3. Với CLI, nhập câu hỏi có từ khóa rồi chọn **Xem trước**. Kiểm tra chính xác câu hỏi và đoạn trích hiển thị trong khung. Chỉ nhấn **Gửi qua…** khi được phép chia sẻ các nội dung này với dịch vụ tương ứng. Chọn **Hủy** để dừng. Sau 10 phút hoặc khi nội dung thay đổi, hệ thống yêu cầu xem lại.
4. Nếu không thấy trạng thái đã đăng nhập, kiểm tra phiên CLI và tải lại trang. Sau khi cài CLI, khởi động lại máy chủ. Nếu hết hạn mức hoặc dịch vụ gặp lỗi, có thể chủ động chuyển về **Từ khóa**.

### Phạm vi sử dụng và dữ liệu

- Mỗi người tự đăng nhập CLI trên máy cá nhân. Chỉ phiên trình duyệt của tài khoản được chỉ định có quyền quản trị dự án mới dùng được CLI. Giữ máy chủ ở địa chỉ 127.0.0.1. Không chia sẻ thuê bao qua máy chủ chung, proxy hoặc API. Không nhập khóa, mật khẩu hay mã đăng nhập của nhà cung cấp vào NNI-CDE.
- NNI-CDE gọi tệp thực thi CLI chính thức, kiểm tra kiểu đăng nhập trước mỗi lượt và không tự chuyển sang API key hay dịch vụ khác. Lượt hỏi dùng hạn mức theo [chính sách Codex](https://developers.openai.com/codex/auth) và [chính sách Claude Code](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan). Xem thêm [điều kiện sử dụng Claude Code](https://code.claude.com/docs/en/legal-and-compliance).
- Khi chưa có chính sách riêng, `-Cli` cho phép tài khoản trên bật gửi ra ngoài theo từng lượt xác nhận trong lần chạy này. Không sửa cấu hình AI của hệ thống hoặc dự án. Các thiết lập chặn AI, chỉ dùng nội bộ, cấm gửi ra ngoài của dự án, công tắc chặn toàn bộ và công tắc từng CLI trong phần quản trị quyền riêng tư đều có hiệu lực.
- Trong dữ liệu hồ sơ, CLI chỉ nhận câu hỏi và nội dung các đoạn được đánh số trong khung xem trước. Hệ thống loại trừ lớp bảo mật cấm gửi ra ngoài và áp dụng bộ che thông tin cá nhân sẵn có. Bộ lọc có thể bỏ sót dữ liệu nhạy cảm. Hãy tự kiểm tra nội dung trước khi xác nhận. Tệp gốc, đường dẫn và tên hồ sơ không được đính kèm. Dịch vụ ngoài có chính sách lưu giữ dữ liệu riêng.

## Bật trợ lý cục bộ trên máy Windows đã chuẩn bị

Bản chạy tại máy dùng Ollama v0.40.25 và [Qwen3 0.6B](https://ollama.com/library/qwen3%3A0.6b). Thư mục `NNI-CDE-local` đặt cạnh thư mục mã nguồn, chứa `ollama.exe`, `lib` và `models`. Các tệp này nằm ngoài Git. Tại thư mục mã nguồn, chạy lệnh sau trong cửa sổ PowerShell thứ nhất và giữ cửa sổ mở.

```powershell
.\tools\ollama-vi.ps1
```

Trong cửa sổ thứ hai, cũng từ thư mục mã nguồn, chạy lệnh sau.

```powershell
.\tools\start-vi.ps1 -TroLy
```

Dừng bằng Ctrl+C trong từng cửa sổ. Nếu không cần AI, chỉ chạy `start-vi.ps1` như trên. Khi cài trên máy khác, có thể dùng Ollama đã cài, tải mô hình bằng `ollama pull qwen3:0.6b` rồi khởi động dịch vụ cục bộ ở cổng 11434 và dùng `-TroLy`. Không mở cổng dịch vụ mô hình ra Internet. Tùy chọn `-TroLy` yêu cầu mô hình đã có. Khi vận hành máy chủ trực tiếp, tên mô hình do quản trị viên đặt trong biến `NNI_OLLAMA_MODEL`.

## Tạo dự án

1. Dùng **Tạo dự án → Thiết lập từng bước → Tiếng Việt**. Chọn một trong bốn mẫu tiếng Việt dưới đây. Có thể chuyển ngôn ngữ giao diện bằng nút VI, EN hoặc TR. Ngôn ngữ giao diện không đổi tên thư mục của dự án đã tạo.
2. Tại **Các bên và nhóm thực hiện**, gán đơn vị thật cho chủ đầu tư, tư vấn, đơn vị thiết kế và nhà thầu. Đặt mã mỗi đơn vị. Chọn bên nhận nhiệm vụ chính theo phân công dự án. Tại **Nhân sự và vai trò**, thêm thành viên.
3. Kiểm tra **Cấu trúc thư mục**, **Mã hồ sơ**, **Quy trình** và **Quy tắc ISO 19650**. Xác nhận người duyệt từng bước rồi tạo dự án. Kiểm tra lại bằng tài khoản thành viên thường của từng bên.
4. **Tạo nhanh** tiện để xem cấu trúc mẫu. Nếu chưa gán đơn vị, quyền thư mục có thể bị bỏ qua và bước xét duyệt có thể được giao cho quản trị viên dự án. Cần kiểm tra phân quyền và quy trình trước khi dùng cho dự án thật.

## Chọn mẫu theo nhu cầu

Mỗi mẫu dùng bốn nhóm thực hiện và bốn trạng thái CDE. Ba mẫu theo giai đoạn bổ sung thư mục nghiệp vụ, kiểm tra tên trong WIP và có ba mốc chuyển giao riêng. Mỗi dòng dưới đây là một lựa chọn khi tạo dự án mới. Hệ thống không tự chuyển mẫu khi đổi giai đoạn.

| Mẫu | Nội dung chính | Ví dụ tên tệp | Số ngày kiểm tra nội bộ / tư vấn / chủ đầu tư |
|---|---|---|---|
| [Quản lý hồ sơ và BIM](apps/server/templates/iso19650-vi.json) | Khởi tạo dự án chung | `DA01-TK-ZZ-01-DR-A-0001.pdf` | 5 / 15 / 30 |
| [NNI · Thiết kế](apps/server/templates/iso19650-vi-thiet-ke.json) | Phối hợp bộ môn, mô hình, tính toán và bản vẽ | `DA01-TK-A1-01-CA-S-0001.pdf` | 3 / 7 / 10 |
| [NNI · Thi công](apps/server/templates/iso19650-vi-thi-cong.json) | Bản vẽ triển khai, vật liệu, biện pháp và nghiệm thu | `DA01-NT-A1-02-SD-M-0001.pdf` | 2 / 5 / 7 |
| [NNI · Hoàn công và bàn giao](apps/server/templates/iso19650-vi-ban-giao.json) | Hoàn công, tài sản, vận hành và bảo trì | `DA01-NT-A1-02-AB-A-0001.pdf` | 5 / 10 / 15 |

Các ví dụ giả định dự án mang mã `DA01`, đơn vị thiết kế mang mã `TK` và nhà thầu mang mã `NT`. Thay mã theo đơn vị đã gán và thống nhất bộ mã trong BEP trước khi áp dụng. Nhóm thiết kế được đề xuất làm đầu mối ở mẫu thiết kế, nhà thầu ở hai mẫu còn lại.

Tham khảo [tài liệu hướng dẫn TCVN 14177-1 và 14177-2 của VSQI](https://tieuchuan.vsqi.gov.vn/tai-lieu-huong-dan-ap-dung-tcvn-14177-12024-tcvn-14177-22024-to-chuc-va-so-hoa-thong-tin-ve-cong-trinh-xay-dung-bao-gom-mo-hinh-thong-tin-cong-trinh-bim--quan-ly-thong-tin-su-dung-mo-hinh-thong-tin-cong-trinh-t659.html) và [hướng dẫn BIM của Bộ Xây dựng, phần quy ước đặt tên](https://kinhtexaydung.gov.vn/wp-content/uploads/2026/11/Huong-dan-chung-ap-dung-chung-Mo-hinh-thong-tin-cong-trinh-BIM-kem-QD-1986-QD-BXD-ngay-18-11-2026.pdf#page=150). Mã loại tài liệu, thời hạn và cách giao việc trong NNI-CDE là ví dụ có thể điều chỉnh.

## Điều hành hồ sơ

![Bảng điều hành hồ sơ trên dữ liệu minh họa](docs/images/nni-desk.png)

Trong **Hôm nay → Điều hành hồ sơ**, bảng trên cùng đếm các tệp người dùng được phép xem theo trạng thái thư mục. Năm ô bên dưới đếm phiếu xét duyệt. Bấm một ô để lọc rồi chọn loại phiếu hoặc tìm theo mã, tên. Có thể tìm không dấu. Phiếu quá hạn và phiếu chờ tôi xử lý là các tập con của phiếu đang xét duyệt. Chỉ số đã kết thúc bao gồm cả phiếu bị từ chối. Mở phiếu để đọc kết quả từng tệp và lịch sử.

Bấm **Tạo phiếu từ hồ sơ**, chọn tệp được phép trình và bấm **Bắt đầu xét duyệt**. Chọn quy trình, nhập tiêu đề, vị trí, căn cứ và câu hỏi cần giải quyết. Hệ thống ghim phiên bản hiện tại của từng tệp. Người xử lý ghi phản hồi trong nhận xét của tệp và chọn kết quả của bước. Dùng bản đã chia sẻ cho các phiếu liên đơn vị. Khi cần chuyển trạng thái CDE, dùng quy trình chuyển trạng thái riêng được cấu hình cho dự án.

| Mã phiếu | Mục đích | Bước 1 | Bước 2 |
|---|---|---|---|
| RFI | Yêu cầu thông tin | Thiết kế trả lời trong 3 ngày | Tư vấn xác nhận trong 2 ngày |
| MA | Vật liệu | Tư vấn kiểm tra trong 5 ngày | Chủ đầu tư chấp thuận trong 3 ngày |
| MS | Biện pháp thi công | Tư vấn xem xét trong 5 ngày | Chủ đầu tư chấp thuận trong 5 ngày |
| IR | Nghiệm thu | Tư vấn kiểm tra trong 2 ngày | Chủ đầu tư xác nhận trong 2 ngày |

Đây là các mẫu xét duyệt hồ sơ của bản Community. Chọn người phụ trách và chỉnh thời hạn trong phần quy trình dự án theo phân công thực tế. Bốn mẫu áp dụng cho dự án tạo mới. Dự án cũ cần quản trị viên thêm quy trình tương ứng, giữ tiền tố `[RFI]`, `[MA]`, `[MS]`, `[IR]` để bộ lọc nhận diện. Không có thao tác tự thay đổi quy trình đã chạy.

### Tra cứu có trích dẫn

Nhập mã tệp hoặc cụm từ ngắn trong **Tra cứu hồ sơ**. Chờ hệ thống lập chỉ mục sau khi tải tệp mới. Kết quả gồm tối đa sáu tệp theo quyền của người hỏi. Nhấn tên tệp để mở hồ sơ. Nếu có nội dung trích xuất, hệ thống hiện đoạn trích và số trang PDF khi xác định được. Tệp chỉ có tên trùng khớp vẫn được liệt kê.

Khi chọn Ollama, máy chủ gửi câu hỏi và các đoạn trích được phép xem đến mô hình tại `127.0.0.1`. Khi chọn một trong hai CLI, ứng dụng yêu cầu xác nhận trước khi gửi đến dịch vụ bên ngoài. Mô hình chọn đoạn liên quan nhất và ứng dụng hiện đoạn đó kèm số nguồn. Tính năng này chưa hỗ trợ trò chuyện nhiều lượt hay tổng hợp toàn bộ tài liệu. Khi tắt AI ở hệ thống hoặc dự án, không có đoạn trích, hoặc mô hình không phản hồi, vẫn có thể tìm theo từ khóa.

### Ký số PDF

Mở thông tin tệp PDF có quyền tải xuống, chọn **Ký số PDF**, chọn chứng thư `.p12` hoặc `.pfx`, nhập mật khẩu rồi chọn thêm trang ký riêng, đặt dấu ở góc phải dưới trang đầu hoặc chỉ ký số. Kiểm tra vùng đặt dấu trước khi sử dụng bản sao. Dùng HTTPS hoặc localhost. Tệp chứng thư có giới hạn 2 MiB.

Ứng dụng dùng [LibPDF](https://libpdf.documenso.com/docs/guides/signatures) để ký trong trình duyệt ở mức B-B. Bản sao tải về có hậu tố `-signed.pdf`. Dấu hiển thị là nhãn NNI-CDE và phiên bản, không phải con dấu pháp nhân. Không dùng dịch vụ cấp dấu thời gian, USB token hay ký từ xa. Tệp đã ký hoặc được bảo vệ có thể bị từ chối. Mở bản sao bằng công cụ kiểm tra chữ ký và đối chiếu chứng thư trước khi phát hành. Nếu cần quản lý bản ký trên CDE, nộp lại đúng mã hồ sơ theo quy trình được duyệt. Thao tác ký không tự phê duyệt hay ghi đè tệp nguồn.

### Kết nối Revit 2026

Lệnh [Publish IFC4](tools/revit-nni/Publish.cs) xuất mô hình dự án đang mở theo [API xuất IFC của Autodesk](https://help.autodesk.com/cloudhelp/2026/ENU/Revit-API-MainReference/files/html/7efa4eb3-8d94-b8e7-f608-3dbae751331d.htm) và gửi tệp qua API tải lên của CDE. Phiên bản thử nghiệm được biên dịch với Revit 2026.5 và .NET 10. Cần Revit có bộ xuất IFC và SDK .NET tương ứng. Để chuẩn bị DLL và tệp khai báo mà chưa kích hoạt lệnh, chạy `.\tools\revit-nni\Install.ps1 -PrepareOnly`.

1. Đóng Revit rồi chạy `.\tools\revit-nni\Install.ps1` để đăng ký lệnh trong `%APPDATA%\Autodesk\Revit\Addins\2026` của người dùng hiện tại. Giữ nguyên vị trí mã nguồn sau khi đăng ký.
2. Quản trị viên cho phép khóa API có quyền ghi nếu phù hợp. Tạo khóa cá nhân giới hạn theo dự án và thời hạn. Vào Hồ sơ, mở thư mục WIP của nhóm được quyền tải lên và sao chép URL dạng `/projects/<id>/files/<id>`.
3. Trong **Add-Ins → External Tools → NNI-CDE - Publish IFC4**, dán URL đầy đủ, nhập mã chưa có đuôi tệp như `DA01-TK-ZZ-01-M3-A-0002`, nhập khóa rồi xác nhận đúng máy chủ. Tên trùng sẽ tạo phiên bản mới. Kiểm tra kết quả ở Hồ sơ trước khi gửi lại nếu kết nối bị ngắt.
4. Để gỡ, đóng Revit và bỏ riêng tệp `NNI-CDE.addin` trong thư mục đăng ký. Thu hồi khóa khi không còn dùng.

Đã thử lớp truyền tệp bằng IFC mẫu với máy chủ cục bộ. Cần thử xuất từ mô hình Revit thực tế trước khi đưa vào vận hành. Lệnh hiện truyền IFC một chiều và không đồng bộ tệp RVT.

## Thử quy trình xét duyệt hồ sơ

| Khu vực | Việc cần làm | Kết quả cần kiểm tra |
|---|---|---|
| 01-WIP · Đang thực hiện | Đơn vị thiết kế tải lên tệp hợp lệ trong thư mục của mình | Nhóm khác không xem được WIP trừ khi có quyền ngoại lệ. Mẫu cho phép quản trị viên dự án xem toàn bộ WIP |
| 02-SHARED · Đã chia sẻ | Chọn tệp → Bắt đầu xét duyệt → Kiểm tra nội bộ trước khi chia sẻ. Chọn sao chép bản đã duyệt sang thư mục chia sẻ | Quản trị viên dự án kiểm tra. Hồ sơ được chia sẻ sau khi đạt yêu cầu |
| 03-PUBLISHED · Đã phát hành | Trình bản đã chia sẻ qua Tư vấn xem xét → Chủ đầu tư chấp thuận. Chọn đích là khu vực phát hành | Không cho tải thẳng vào khu vực phát hành. Kiểm tra bản được duyệt và nhật ký |
| 04-ARCHIVED · Lưu trữ | Phát hành lần sửa đổi mới cùng mã | Bản phát hành trước được lưu trữ và đánh dấu đã bị thay thế |

**Ví dụ** với mã dự án DA01 và đơn vị lập TK, có thể thử `DA01-TK-ZZ-01-DR-A-0001.pdf` cho bản vẽ hoặc `DA01-TK-ZZ-01-M3-S-0002.ifc` cho mô hình. Bảy trường lần lượt là dự án, đơn vị lập, khu vực, tầng, loại thông tin, bộ môn và số thứ tự. Mục đích sử dụng và lần sửa đổi được lưu theo từng phiên bản. Một luồng mẫu dùng S0 / P01.01, sau đó S1 / P01 và A1 / C01.

Cả bốn mẫu kế thừa bộ mã mục đích sử dụng và lần sửa đổi `iso_uk_na`. Các mốc chuyển giao tính từ ngày bắt đầu dự án chỉ dùng để minh họa. Điều chỉnh theo yêu cầu trao đổi thông tin (EIR), kế hoạch thực hiện BIM (BEP), hợp đồng và phân quyền của dự án. Đây là bản thử nghiệm hỗ trợ quy trình ISO 19650, chưa có đánh giá tuân thủ độc lập.

## Thử IFC, BCF và kế hoạch chuyển giao

- Tải tệp IFC hợp lệ vào thư mục WIP. Đợi chuyển đổi rồi mở **Trình xem mô hình**. Chọn mô hình, ghim vấn đề, lưu góc nhìn và giao người xử lý.
- Trong **Vấn đề**, thử **Xuất BCF** rồi **Nhập BCF** bằng tệp .bcfzip. Đối chiếu GUID, người phụ trách, ảnh và góc nhìn trên đúng mô hình. Các tính năng phụ thuộc mô-đun thương mại vẫn tuân theo giấy phép gốc.
- Vào **Kế hoạch chuyển giao**, chọn MIDP hoặc TIDP rồi xuất Excel hoặc CSV. Giữ nguyên tiêu đề cột khi nhập lại. Người dùng giao diện Anh hoặc Thổ Nhĩ Kỳ cũng nhập được các tiêu đề tiếng Việt của mẫu này.
- Khi nhập vị trí từ CSV, có thể dùng tiêu đề `Mã;Tên;Loại;Mã cha;Km bắt đầu;Km kết thúc;Thứ tự`. Ví dụ `A1;Khối A;Nhà;;1+000;1+500;2`. Lý trình được lưu theo km.

## Phạm vi Việt hóa và kiểm thử

Bản này có đủ 6.914 khóa web, 2.909 khóa máy chủ, 954 khóa dùng chung và 171 mục riêng trong trình xem BIM. Một phần được dịch máy cục bộ. Cần rà soát thêm thuật ngữ với người phụ trách nghiệp vụ. Dữ liệu cũ, nội dung do người dùng nhập, dịch vụ bên ngoài và mô-đun thương mại có thể dùng ngôn ngữ khác. OCR khung tên vẫn dùng các gói ngôn ngữ sẵn có của dự án gốc.

Khi chỉnh sửa bộ mẫu, cập nhật [mẫu chung](apps/server/templates/iso19650-vi.json) hoặc [cấu hình từng giai đoạn](apps/server/templates/src/iso19650-vi.mjs), sau đó chạy `node apps/server/templates/src/iso19650-vi.mjs` để tạo lại ba tệp JSON. Kiểm tra bằng các lệnh sau.

```powershell
node apps/server/templates/src/iso19650-vi.mjs --check
npm run i18n:status -w @sitekeep/web
npm run test:iso
npm test -w @sitekeep/web -- test/i18n test/projects
npm test -w @sitekeep/server -- test/i18n test/projects/templates.test.ts test/projects/template-v2.test.ts test/cde/delivery-plan.test.ts test/coordination/bcf test/coordination/model-api.test.ts
```

Bản dịch nằm trong `apps/web/src/i18n/locales/vi`, `apps/server/src/i18n/locales/vi` và `packages/shared/src/locales/vi`. Giữ nguyên mã nội bộ, biến nội suy và thẻ khi dịch. Xem [hướng dẫn ngôn ngữ](docs/architecture/i18n.md) và [đối chiếu quy trình, kiểm thử ISO](docs/compliance/ISO19650.md).
