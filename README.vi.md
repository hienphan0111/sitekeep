# SiteKeep Community · Tiếng Việt

Bản tùy biến cộng đồng ngày 21/12/2026 từ [SiteKeep Community](https://github.com/sitekeephq/sitekeep/tree/153d2ce6eb9b30361b1dfa4f74d7ce3985d9f99d) theo [AGPL-3.0](LICENSE). Nhánh `vi-iso19650` bổ sung giao diện Việt, mẫu dự án bốn bên, nhập tiêu đề kế hoạch bằng tiếng Việt và hỗ trợ chạy bộ kiểm thử ISO trên Windows.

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

1. Dùng **Tạo dự án → Thiết lập từng bước → Tiếng Việt**. Chọn **ISO 19650 – Quản lý hồ sơ và BIM (Việt Nam)**. Có thể chuyển ngôn ngữ giao diện bằng nút VI, EN hoặc TR. Ngôn ngữ giao diện không đổi tên thư mục của dự án đã tạo.
2. Tại **Các bên và nhóm thực hiện**, gán đơn vị thật cho chủ đầu tư, tư vấn, đơn vị thiết kế và nhà thầu. Đặt mã mỗi đơn vị. Chọn bên nhận nhiệm vụ chính theo phân công dự án. Tại **Nhân sự và vai trò**, thêm thành viên.
3. Kiểm tra **Cấu trúc thư mục**, **Mã hồ sơ**, **Quy trình** và **Quy tắc ISO 19650**. Xác nhận người duyệt từng bước rồi tạo dự án. Kiểm tra lại bằng tài khoản thành viên thường của từng bên.
4. **Tạo nhanh** tiện để xem cấu trúc mẫu. Nếu chưa gán đơn vị, quyền thư mục có thể bị bỏ qua và bước xét duyệt có thể được giao cho quản trị viên dự án. Cần kiểm tra phân quyền và quy trình trước khi dùng cho dự án thật.

## Thử trình duyệt hồ sơ

| Khu vực | Việc cần làm | Kết quả cần kiểm tra |
|---|---|---|
| 01-WIP · Đang thực hiện | Đơn vị thiết kế tải lên tệp hợp lệ trong thư mục của mình | Nhóm khác không xem được WIP trừ khi có quyền ngoại lệ. Mẫu cho phép quản trị viên dự án xem toàn bộ WIP |
| 02-SHARED · Đã chia sẻ | Chọn tệp → Bắt đầu xét duyệt → Kiểm tra nội bộ trước khi chia sẻ. Chọn sao chép bản đã duyệt sang thư mục chia sẻ | Quản trị viên dự án kiểm tra. Hồ sơ được chia sẻ sau khi đạt yêu cầu |
| 03-PUBLISHED · Đã phát hành | Trình bản đã chia sẻ qua Tư vấn xem xét → Chủ đầu tư chấp thuận. Chọn đích là khu vực phát hành | Không cho tải thẳng vào khu vực phát hành. Kiểm tra bản được duyệt và nhật ký |
| 04-ARCHIVED · Lưu trữ | Phát hành lần sửa đổi mới cùng mã | Bản phát hành trước được lưu trữ và đánh dấu đã bị thay thế |

**Ví dụ** với mã dự án DA01 và đơn vị lập TK, có thể thử `DA01-TK-ZZ-01-DR-A-0001.pdf` cho bản vẽ hoặc `DA01-TK-ZZ-01-M3-S-0002.ifc` cho mô hình. Bảy trường lần lượt là dự án, đơn vị lập, khu vực, tầng, loại thông tin, bộ môn và số thứ tự. Mục đích sử dụng và lần sửa đổi được lưu theo từng phiên bản. Một luồng mẫu dùng S0 / P01.01, sau đó S1 / P01 và A1 / C01.

[Mẫu dự án](apps/server/templates/iso19650-vi.json) kế thừa bộ mã `iso_uk_na` và dùng thời hạn mẫu 5 ngày kiểm tra nội bộ, 15 ngày tư vấn xem xét và 30 ngày chủ đầu tư chấp thuận. Các mốc 90, 180, 365 và 540 ngày cũng là ví dụ. Điều chỉnh theo yêu cầu trao đổi thông tin (EIR), kế hoạch thực hiện BIM (BEP), hợp đồng và phân quyền của dự án. Đây là bản thử nghiệm hỗ trợ quy trình ISO 19650, chưa có đánh giá tuân thủ độc lập.

## Thử IFC, BCF và kế hoạch chuyển giao

- Tải tệp IFC hợp lệ vào thư mục WIP. Đợi chuyển đổi rồi mở **Trình xem mô hình**. Chọn mô hình, ghim vấn đề, lưu góc nhìn và giao người xử lý.
- Trong **Vấn đề**, thử **Xuất BCF** rồi **Nhập BCF** bằng tệp .bcfzip. Đối chiếu GUID, người phụ trách, ảnh và góc nhìn trên đúng mô hình. Các tính năng phụ thuộc mô-đun thương mại vẫn tuân theo giấy phép gốc.
- Vào **Kế hoạch chuyển giao**, chọn MIDP hoặc TIDP rồi xuất Excel hoặc CSV. Giữ nguyên tiêu đề cột khi nhập lại. Người dùng giao diện Anh hoặc Thổ Nhĩ Kỳ cũng nhập được các tiêu đề tiếng Việt của mẫu này.

## Phạm vi bản beta

Đã có bản dịch cho toàn bộ khóa web của CDE, xét duyệt, dự án và thao tác chung. Phần hồ sơ và phối hợp mô hình đã dịch các thao tác chính. Một số màn hình quản trị, thông báo máy chủ, trợ giúp và trình xem vẫn hiển thị tiếng Anh. Tỷ lệ khóa có bản dịch không phản ánh mức kiểm thử nghiệp vụ.

```powershell
npm run i18n:status -w @sitekeep/web
npm run test:iso
npm test -w @sitekeep/web -- test/i18n test/projects
npm test -w @sitekeep/server -- test/i18n test/projects/templates.test.ts test/projects/template-v2.test.ts test/cde/delivery-plan.test.ts test/coordination/bcf test/coordination/model-api.test.ts
```

Bản dịch nằm trong `apps/web/src/i18n/locales/vi`, `apps/server/src/i18n/locales/vi` và `packages/shared/src/locales/vi`. Giữ nguyên mã nội bộ, biến nội suy và thẻ khi dịch. Xem [hướng dẫn ngôn ngữ](docs/architecture/i18n.md) và [đối chiếu quy trình, kiểm thử ISO](docs/compliance/ISO19650.md).
