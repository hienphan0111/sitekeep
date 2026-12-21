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

Bản này có đủ 6.844 khóa web, 2.909 khóa máy chủ, 954 khóa dùng chung và 171 mục riêng trong trình xem BIM. Một phần được dịch máy cục bộ. Cần rà soát thêm thuật ngữ với người phụ trách nghiệp vụ. Dữ liệu cũ, nội dung do người dùng nhập, dịch vụ bên ngoài và mô-đun thương mại có thể dùng ngôn ngữ khác. OCR khung tên vẫn dùng các gói ngôn ngữ sẵn có của dự án gốc.

Khi chỉnh sửa bộ mẫu, cập nhật [mẫu chung](apps/server/templates/iso19650-vi.json) hoặc [cấu hình từng giai đoạn](apps/server/templates/src/iso19650-vi.mjs), sau đó chạy `node apps/server/templates/src/iso19650-vi.mjs` để tạo lại ba tệp JSON. Kiểm tra bằng các lệnh sau.

```powershell
node apps/server/templates/src/iso19650-vi.mjs --check
npm run i18n:status -w @sitekeep/web
npm run test:iso
npm test -w @sitekeep/web -- test/i18n test/projects
npm test -w @sitekeep/server -- test/i18n test/projects/templates.test.ts test/projects/template-v2.test.ts test/cde/delivery-plan.test.ts test/coordination/bcf test/coordination/model-api.test.ts
```

Bản dịch nằm trong `apps/web/src/i18n/locales/vi`, `apps/server/src/i18n/locales/vi` và `packages/shared/src/locales/vi`. Giữ nguyên mã nội bộ, biến nội suy và thẻ khi dịch. Xem [hướng dẫn ngôn ngữ](docs/architecture/i18n.md) và [đối chiếu quy trình, kiểm thử ISO](docs/compliance/ISO19650.md).
