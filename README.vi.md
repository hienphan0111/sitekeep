# NNI-CDE · Môi trường dữ liệu chung cho dự án xây dựng

Bản tùy biến ngày 21/12/2026 từ [SiteKeep Community](https://github.com/sitekeephq/sitekeep/tree/153d2ce6eb9b30361b1dfa4f74d7ce3985d9f99d) theo [AGPL-3.0](LICENSE). [Nhánh vi-iso19650](https://github.com/hienphan0111/sitekeep/tree/vi-iso19650) sử dụng nhận diện NNI, mặc định tiếng Việt và có bốn mẫu dự án. Giữ nguyên định danh kỹ thuật của SiteKeep để tương thích với các gói, mô-đun và tích hợp sẵn có.

![Đăng nhập NNI-CDE](docs/images/nni-login.png)

![Màn hình Hồ sơ của dự án thử nghiệm](docs/images/ho-so-vi.png)

## BEP và quy định BIM

Trong từng dự án, chọn **BEP & quy định BIM** để soạn BEP, EIR, tiêu chuẩn thông tin và quy chế phối hợp từ mẫu hoặc tệp Word/PDF. Đối chiếu gợi ý với điều khoản gốc, trình duyệt và theo dõi mức độ tuân thủ trên dữ liệu dự án. Xem [hướng dẫn nhập văn bản, dùng Codex CLI hoặc Claude Code và theo dõi tuân thủ](docs/features/BEP.vi.md).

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

Để kiểm thử nội bộ với Docker, xem [PostgreSQL, HTTPS, sao lưu và khôi phục](tools/nni/README.vi.md). Bản này chạy tách biệt với dữ liệu PGlite, chỉ công bố cổng trên máy hiện tại. Dùng bản Windows ở trên khi cần thuê bao CLI cá nhân.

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
- Trong dữ liệu hồ sơ, CLI chỉ nhận câu hỏi, ngữ cảnh hỏi tiếp nếu có và nội dung các đoạn được đánh số trong khung xem trước. Hệ thống loại trừ lớp bảo mật cấm gửi ra ngoài và áp dụng bộ che thông tin cá nhân sẵn có. Bộ lọc có thể bỏ sót dữ liệu nhạy cảm. Hãy tự kiểm tra nội dung trước khi xác nhận. Tệp gốc, đường dẫn và tên hồ sơ không được đính kèm. Dịch vụ ngoài có chính sách lưu giữ dữ liệu riêng.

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

Mỗi loại phiếu có các ô gợi ý riêng, ví dụ nhà sản xuất và chứng từ cho MA, trình tự thi công và an toàn cho MS, thời gian kiểm tra cho IR. Giá trị đã nhập được gộp vào ghi chú có nhãn để người nhận đọc được cả trên phiên bản cũ.

- Trong **Điều hành hồ sơ**, chọn bộ lọc rồi bấm **Xuất Excel** hoặc **In / Lưu PDF**. Sổ gồm toàn bộ phiếu khớp bộ lọc mà bạn được xem. Trong cửa sổ in, chọn đích lưu PDF.
- Mở một phiếu để xuất danh sách tệp, phiên bản, kết quả và nhận xét. Để chuyển giao, chọn tệp trong mục Hồ sơ, tạo phiếu chuyển giao, chọn đơn vị nhận rồi kiểm tra trước khi gửi. Bản xuất phiếu chuyển giao có thông tin bên gửi, bên nhận và xác nhận đã nhận. Việc in hoặc xuất không làm thay đổi trạng thái.

### Tra cứu có trích dẫn

Nhập mã tệp hoặc cụm từ ngắn trong **Tra cứu hồ sơ**. Chờ hệ thống lập chỉ mục sau khi tải tệp mới. Kết quả gồm tối đa sáu tệp theo quyền của người hỏi. Nhấn tên tệp để mở hồ sơ. Nếu có nội dung trích xuất, hệ thống hiện đoạn trích và số trang PDF khi xác định được. Tệp chỉ có tên trùng khớp vẫn được liệt kê.

Khi chọn Ollama, máy chủ gửi câu hỏi và các đoạn trích được phép xem đến mô hình tại `127.0.0.1`. Khi chọn một trong hai CLI, ứng dụng yêu cầu xác nhận trước khi gửi đến dịch vụ bên ngoài. Ở chế độ trích dẫn, mô hình chọn đoạn liên quan nhất và ứng dụng hiện đoạn đó kèm số nguồn.

Với Codex CLI hoặc Claude Code, có thể chọn tổng hợp, soạn nháp RFI, biên bản, báo cáo, đối chiếu EIR với BEP hoặc đọc chữ trên bản vẽ. Thử nhập `EIR; BEP; IFC4` để tìm theo tối đa ba nhóm từ khóa. **Hỏi tiếp** đưa tối đa hai câu hỏi gần nhất vào lần xem trước tiếp theo. Hệ thống tìm lại nguồn theo quyền hiện tại và không chuyển câu trả lời cũ cho CLI. Đối chiếu số nguồn trước khi sử dụng bản nháp. Công cụ chỉ đọc các đoạn văn bản đã trích xuất, tối đa sáu đoạn. Công cụ chưa đo hình học, đọc đầy đủ ký hiệu bản vẽ hoặc xác nhận tuân thủ. Khi tắt AI ở hệ thống hoặc dự án, không có đoạn trích, hoặc mô hình không phản hồi, vẫn có thể tìm theo từ khóa.

### Ký số PDF

Mở thông tin tệp PDF có quyền tải xuống, chọn **Ký số PDF**, chọn chứng thư `.p12` hoặc `.pfx`, nhập mật khẩu rồi chọn thêm trang ký riêng, đặt dấu ở góc phải dưới trang đầu hoặc chỉ ký số. Kiểm tra vùng đặt dấu trước khi sử dụng bản sao. Dùng HTTPS hoặc localhost. Tệp chứng thư có giới hạn 2 MiB.

Ứng dụng dùng [LibPDF](https://libpdf.documenso.com/docs/guides/signatures) để ký trong trình duyệt ở mức B-B. Bản sao tải về có hậu tố `-signed.pdf`. Dấu hiển thị là nhãn NNI-CDE và phiên bản, không phải con dấu pháp nhân. Không dùng dịch vụ cấp dấu thời gian, USB token hay ký từ xa. Tệp đã ký hoặc được bảo vệ có thể bị từ chối. Mở bản sao bằng công cụ kiểm tra chữ ký và đối chiếu chứng thư trước khi phát hành. Nếu cần quản lý bản ký trên CDE, nộp lại đúng mã hồ sơ theo quy trình được duyệt. Thao tác ký không tự phê duyệt hay ghi đè tệp nguồn.

### NNI-CDE Publisher cho Revit

Tab **NNI-CDE** có mười một lệnh để kết nối, xuất RVT hoặc IFC4, xuất hàng loạt PDF và DWG, kiểm tra mã ISO 19650, cập nhật phiên bản từ máy lên CDE, gửi xét duyệt, theo dõi phiếu, tạo và xử lý vấn đề BCF, so sánh hai phiên bản IFC và mở trợ lý hồ sơ. Xem [hướng dẫn Publisher](tools/revit-nni/README.vi.md) để chọn bản dựng, thiết lập khóa và kiểm tra trước khi gửi.

Đóng Revit rồi chạy `.\tools\revit-nni\Install.ps1` để dựng và đăng ký cho các phiên bản đã cài trong nhóm 2022, 2024, 2025, 2026 và 2027. Dùng `-Years 2026` để chỉ chọn bản 2026. Dùng `-PrepareOnly` nếu chỉ cần dựng. Bản thử nghiệm chưa ký số. Không dùng chung khóa giữa người dùng.

Kiểm thử phía CDE bằng `npm test -w @sitekeep/server -- test/cde/iso19650-acceptance.test.ts` và giao thức .NET bằng `dotnet run --project tools/revit-nni/tests/Contract.csproj`. Sau khi dựng đủ năm bản DLL, thêm `-- --artifacts` vào lệnh .NET để kiểm tra tham chiếu API và các lớp lệnh. Các bài kiểm thử này không thay thế việc xuất thử trong Revit.

## Quyền mặc định trong bốn mẫu dự án

| Khu vực | Chủ đầu tư | Tư vấn | Thiết kế | Nhà thầu |
|---|---|---|---|---|
| WIP của nhóm mình | Sửa | Sửa | Sửa | Sửa |
| WIP nhóm khác | Ẩn | Ẩn | Ẩn | Ẩn |
| Shared | Xem, tải, ghi chú | Xem, tải, ghi chú | Xem, tải, ghi chú | Xem, tải, ghi chú |
| Published | Xem, tải | Xem, tải | Xem, tải | Xem, tải |
| Archived | Xem, tải | Chưa cấp | Chưa cấp | Chưa cấp |

Ma trận mô tả quyền cấp qua đơn vị khi đã gán đủ bốn bên. Quản trị viên dự án được xem WIP của các nhóm. Kiểm tra quyền riêng và quyền kế thừa trên từng thư mục khi cấu hình thay đổi. Shared và Published có bước kiểm soát chuyển trạng thái. Quyền xem không tự cấp quyền duyệt.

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

- Vào **Phối hợp → Chất lượng mô hình** để chấm điểm từng phiên bản IFC, cấu hình quy tắc BEP, xuất Excel/PDF và đặt ngưỡng xét duyệt. Dùng **Giao việc** để tạo vấn đề gắn với cấu kiện hoặc **Thiết lập theo dõi** để tự kiểm tra các phiên bản tiếp theo và thống kê khắc phục theo đơn vị. Xem [hướng dẫn kiểm tra chất lượng](docs/features/NNI_MODEL_QUALITY.vi.md).
- Vào **Phối hợp → Thay đổi IFC** để so sánh hai phiên bản của một tệp. Đối chiếu trước và sau trong 3D, xem khối lượng theo tầng và bộ môn, xuất Excel/PDF hoặc yêu cầu Codex CLI hay Claude Code phân tích sau khi xem trước. Trong Revit, chọn **NNI-CDE → Phối hợp → So sánh IFC** để định vị. Xem [hướng dẫn so sánh IFC](docs/features/NNI_MODEL_COMPARE.vi.md).
- Vào **Phối hợp → Phiếu thay đổi** để thiết lập cấp duyệt, theo dõi đơn vị thực hiện, chi phí dự kiến và tác động tiến độ. Từ kết quả so sánh IFC, chọn **Đề nghị thay đổi thiết kế**. Sau khi duyệt, kiểm tra cấu kiện trên phiên bản IFC mới nhất trước khi đóng phiếu. Xem [hướng dẫn quản lý thay đổi](docs/features/NNI_DESIGN_CHANGES.vi.md).
- Vào **BIM 4D** để nhập Excel hoặc Microsoft Project XML, gắn công việc với cấu kiện IFC, đối chiếu Gantt, mô phỏng thi công và xem đường cong S. Xem [hướng dẫn tiến độ](docs/features/NNI_TIMELINE.vi.md).
- Vào **BIM 5D → Giá đầu vào** để lưu và đọc báo giá Excel, PDF, nhập định mức và lập dự toán hạng mục. Xem [hướng dẫn dự toán](docs/features/NNI_ESTIMATE.vi.md).
- Xem [BIM 5D từ báo giá đến quyết toán](docs/features/NNI_COST_CONTROL.vi.md) để tính giá ca máy, so sánh nhà cung cấp, xem lịch sử giá theo tháng, dùng thư viện định mức, xuất Excel có công thức và chốt từng hồ sơ.
- Vào **BIM 5D → Thi công** để [theo dõi hợp đồng](docs/features/NNI_EXECUTION.vi.md), nghiệm thu, thanh toán, phát sinh, ngân sách và đối chiếu với tiến độ 4D.
- Trong **Thi công**, vào [Tài chính](docs/features/NNI_FINANCE_REGISTER.vi.md) để quản lý tạm ứng, bảo hành, giảm trừ và xuất hồ sơ đề nghị thanh toán. Chọn [Dòng tiền](docs/features/NNI_FORECAST.vi.md) để lập dự báo từ tiến độ IFC.
- Vào **BIM 5D → [Mua sắm & kho](docs/features/NNI_SUPPLY.vi.md)** để lập đề nghị từ dự toán hoặc BOQ, so sánh giá, đặt hàng, nhập xuất theo vị trí IFC, kiểm kê và đối chiếu thực chi.
- Vào **BIM 5D → [Tài chính dự án](docs/features/NNI_PORTFOLIO.vi.md)** để tổng hợp các hợp đồng đã chọn theo nhà thầu.
- Vào **BIM 5D → Khối lượng IFC** để bóc khối lượng theo mã công tác, dán đơn giá VND từ Excel, kiểm tra ngân sách và so sánh chi phí giữa các phiên bản IFC. Từ phiếu thay đổi, có thể tính riêng phần phát sinh của những cấu kiện đã chọn. Xem [hướng dẫn BIM 5D](docs/features/NNI_BOQ.vi.md).
- Vào **Phối hợp → Va chạm IFC** để kiểm tra giao cắt và khoảng hở giữa các bộ môn, mở cặp cấu kiện trong 3D và giao vấn đề. Trung tâm điều phối BIM hỗ trợ ma trận dung sai theo bộ môn, tự quét, gom cụm theo cấu kiện, giao nhóm hoặc tự giao cặp mới theo bộ môn, xác minh trên web và Revit, đối chiếu phiên bản, quyết định có lịch sử, gợi ý qua Codex CLI hoặc Claude Code khi được phép, KPI theo đơn vị và biên bản họp Excel hoặc PDF. Xem [hướng dẫn kiểm tra va chạm](docs/features/NNI_IFC_SCAN.vi.md).

- Tải tệp IFC hợp lệ vào thư mục WIP. Đợi chuyển đổi rồi mở **Trình xem mô hình**. Chọn mô hình, ghim vấn đề, lưu góc nhìn và giao người xử lý.
- Trong **Vấn đề**, thử **Xuất BCF** rồi **Nhập BCF** bằng tệp .bcfzip. Đối chiếu GUID, người phụ trách, ảnh và góc nhìn trên đúng mô hình. Các tính năng phụ thuộc mô-đun thương mại vẫn tuân theo giấy phép gốc.
- Vào **Kế hoạch chuyển giao**, chọn MIDP hoặc TIDP rồi xuất Excel hoặc CSV. Giữ nguyên tiêu đề cột khi nhập lại. Người dùng giao diện Anh hoặc Thổ Nhĩ Kỳ cũng nhập được các tiêu đề tiếng Việt của mẫu này.
- Khi nhập vị trí từ CSV, có thể dùng tiêu đề `Mã;Tên;Loại;Mã cha;Km bắt đầu;Km kết thúc;Thứ tự`. Ví dụ `A1;Khối A;Nhà;;1+000;1+500;2`. Lý trình được lưu theo km.

## Phạm vi Việt hóa và kiểm thử

Bản này có đủ 6.965 khóa web, 2.915 khóa máy chủ, 954 khóa dùng chung và 171 mục riêng trong trình xem BIM. Một phần được dịch máy cục bộ. Cần rà soát thêm thuật ngữ với người phụ trách nghiệp vụ. Dữ liệu cũ, nội dung do người dùng nhập, dịch vụ bên ngoài và mô-đun thương mại có thể dùng ngôn ngữ khác. OCR khung tên vẫn dùng các gói ngôn ngữ sẵn có của dự án gốc.

Khi chỉnh sửa bộ mẫu, cập nhật [mẫu chung](apps/server/templates/iso19650-vi.json) hoặc [cấu hình từng giai đoạn](apps/server/templates/src/iso19650-vi.mjs), sau đó chạy `node apps/server/templates/src/iso19650-vi.mjs` để tạo lại ba tệp JSON. Kiểm tra bằng các lệnh sau.

```powershell
node apps/server/templates/src/iso19650-vi.mjs --check
npm run i18n:status -w @sitekeep/web
npm run test:iso
npm test -w @sitekeep/web -- test/i18n test/projects
npm test -w @sitekeep/server -- test/i18n test/projects/templates.test.ts test/projects/template-v2.test.ts test/cde/delivery-plan.test.ts test/coordination/bcf test/coordination/model-api.test.ts
```

Bản dịch nằm trong `apps/web/src/i18n/locales/vi`, `apps/server/src/i18n/locales/vi` và `packages/shared/src/locales/vi`. Giữ nguyên mã nội bộ, biến nội suy và thẻ khi dịch. Xem [hướng dẫn ngôn ngữ](docs/architecture/i18n.md) và [đối chiếu quy trình, kiểm thử ISO](docs/compliance/ISO19650.md).
