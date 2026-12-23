# Quản lý dung lượng và bản sao NNI-CDE

## Chọn nơi lưu

- Trên Windows, mở **NNI-CDE Backup** trên Desktop. Chọn **Chọn thư mục…**, chọn thư mục riêng trên máy, ổ rời, ổ mạng hoặc đường dẫn UNC đến NAS. Bấm **Lưu thay đổi** rồi **Đồng bộ ngay**. Tiện ích kiểm tra quyền ghi trước khi lưu. Bản cũ vẫn ở thư mục cũ.
- Trên web, quản trị viên hệ thống mở **Quản trị → Lưu trữ → Cài đặt sao lưu → Chọn nơi lưu…** để tải một bản mã hóa. Nếu trình duyệt thiếu bộ chọn, dùng **Tải bản mã hóa**. Đối chiếu SHA-256 với giá trị trên màn hình. Tải thủ công không thay đổi đích tự động hoặc xác nhận đã giải mã.
- Máy chủ tạo bản đầy đủ khi khởi động và sau mỗi 24 giờ. Máy Windows kiểm tra khi đăng nhập và mỗi giờ trong phiên đăng nhập. Khi mở máy lại, tiện ích lấy bản mã hóa **mới nhất**. Nếu bỏ lỡ nhiều đợt, các bản trung gian trên VPS vẫn chịu thời hạn của máy chủ.

## Thời hạn lưu tự động

Hai nơi có cài đặt riêng. Thay đổi thời hạn không xóa ngay. Khi bật hoặc rút ngắn thời hạn, hãy xem lại lựa chọn và xác nhận vì bản hết hạn sẽ bị xóa vĩnh viễn. Có thể tắt để giữ tất cả. Khoảng thời gian hợp lệ từ 1 đến 3650 ngày, mỗi ngày 24 giờ. Tác vụ giữ ít nhất 3 bản gần nhất nếu đã có đủ. Bản đúng mốc thời hạn vẫn được giữ.

| Nơi lưu | Cách thay đổi | Khi nào dọn |
| --- | --- | --- |
| VPS | **Quản trị → Lưu trữ → Cài đặt sao lưu → Thời gian giữ bản sao trên VPS**. Xem số bản có thể hết hạn rồi chọn **Lưu cài đặt VPS**. | Sau lần sao lưu thành công tiếp theo, kể cả thủ công, khi mã băm, danh mục PostgreSQL, nội dung gói tệp và bước tạo bản mã hóa đã qua kiểm tra. |
| Windows | Mở **NNI-CDE Backup** trên Desktop, chọn số ngày hoặc tắt tự động xóa, bấm **Lưu thay đổi**. | Sau khi máy nhận xác minh bản sao và máy chủ ghi nhận. Mốc tính là thời gian UTC của bản mới nhất đã nhận. Nếu máy tắt hoặc mất mạng, các bản cũ sẽ được giữ lâu hơn. |

Trên VPS, bản đã phục hồi riêng, thư mục tạm, tệp lạ, bản hỏng và liên kết được giữ lại. Nếu chưa từng lưu trên web, dịch vụ dùng `NNI_RETENTION_DAYS` trong Environment của Dokploy (ví dụ `30`, mặc định `off`). Cấu hình lưu trên web trong volume `backup-control` được ưu tiên, kể cả khi chọn tắt.

Trên Windows, tiện ích chỉ quản lý các bản đã xác minh và ghi nhận tại thư mục hiện hành. Đổi thư mục không dọn thư mục cũ. Các tệp tải thủ công chưa được ghi nhận, tệp khóa và dữ liệu khác không nằm trong danh sách tự dọn. Nếu hỏng một trong ba bản mới nhất, tiện ích dừng dọn. Xem kết quả ngay dưới lần đồng bộ gần nhất. Máy mới cài giữ tất cả cho tới khi bật thời hạn.

Hai thời hạn độc lập. VPS có thể dọn trước khi Windows kịp nhận nếu máy nhận ngoại tuyến lâu. Hãy kiểm tra trạng thái xác minh ngoài máy chủ thường xuyên.

## Quản trị trên web

- Hạn mức mặc định của từng dự án là **Không giới hạn**. Bỏ chọn để nhập GiB, chấp nhận dấu phẩy hoặc chấm. Đếm tổng kích thước logic của các phiên bản hồ sơ còn giữ, gồm thùng rác và cả các bản dùng chung tệp. Bộ đệm, ảnh xem trước, cơ sở dữ liệu và bản sao lưu không tính vào hạn mức dự án. Hạ hạn mức xuống dưới dung lượng đã dùng vẫn giữ nguyên hồ sơ. Khi nhận phiên bản vượt hạn mức, cơ sở dữ liệu từ chối ghi.
- Trang hiển thị cảnh báo ở 80% và 95%, khi báo cáo tác vụ quá hạn hoặc khi bản sao gần nhất quá 30 giờ. Dung lượng ổ đĩa đo tại volume `backups`. Nếu tách RustFS sang ổ vật lý khác, cần giám sát ổ đó riêng.
- Danh sách gồm tối đa 365 bản gần nhất. **Sao lưu ngay** tạo bản mới. **Kiểm tra** đọc lại hai tệp, so khớp SHA-256 và kiểm tra danh mục PostgreSQL. Cần chờ mỗi tác vụ hoàn tất trước khi bắt đầu tác vụ mới. Một bản sao vừa tạo có thể hiển thị **Chưa kiểm tra** cho tới lần kiểm tra độc lập.
- **Khôi phục bản sao** cần nhập đúng mã UTC của bản sao. Dịch vụ kiểm tra tệp, khôi phục vào PostgreSQL 17 tách biệt chỉ dùng Unix socket, đối chiếu từng phiên bản, tắt PostgreSQL thử và giữ `pgdata`, `storage` tại `/backups/.recovery/<mã>`. Mỗi lần chỉ giữ một bản phục hồi. Sau gián đoạn, kiểm tra cả thư mục `.pending-*` trước khi di chuyển bản phục hồi đi nơi khác.
- Khôi phục để kiểm tra không đổi dữ liệu đang chạy. Khi cần chuyển sang dữ liệu đã phục hồi, dùng cửa sổ bảo trì, dừng ghi, tạo bản sao hiện trạng và làm theo [quy trình phục hồi](RustFS.vi.md#sao-lưu-và-phục-hồi). Không kết nối PostgreSQL thử với RustFS đang hoạt động.

## Ghép nối máy Windows

Yêu cầu Windows x64, Node.js 22 trở lên và PowerShell. Chạy trong thư mục gốc dự án bằng tài khoản Windows sẽ nhận bản sao.

```powershell
.\tools\nni\install-backup.ps1 -Destination 'D:\NNI-CDE-Backups' -Origin 'https://cde.nnibim.com' -EnableSchedule
```

Trình cài kiểm tra SHA-256 của [age 1.4.0](https://github.com/FiloSottile/age/releases/tag/v1.4.0). Khóa giải mã và mã xác thực được [Windows DPAPI](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata) bảo vệ trong hồ sơ người dùng. Chạy lại trên cùng hồ sơ giữ nguyên khóa và thư mục đã chọn. Sao chép đúng hai dòng trong `%LOCALAPPDATA%\NNI-CDE\Backup\pairing.env` vào Environment riêng của Compose trên Dokploy rồi triển khai lại. Mỗi máy chủ cấu hình một máy nhận tự động.

| Biến trên Dokploy | Giá trị |
| --- | --- |
| `NNI_AGE_RECIPIENT` | Khóa công khai age để mã hóa trước khi truyền |
| `NNI_BACKUP_PULL_HASH` | SHA-256 của mã xác thực ngẫu nhiên dành riêng cho máy nhận |

Chỉ máy nhận có mã xác thực mới dùng được `/api/v1/backup-transfer` để đọc thông tin gói, lấy bản mã hóa mới nhất và gửi xác nhận. Máy nhận đối chiếu kích thước, SHA-256 và thử giải mã toàn bộ trước khi xác nhận. Tệp cũ cùng tên bị sai sẽ được giữ nguyên để kiểm tra. Xem kết quả trong tiện ích hoặc `result.json`. Để ngừng ghép nối, vô hiệu hóa tác vụ **NNI-CDE Backup** trên Windows, bỏ hai biến trên Dokploy và triển khai lại. Bảo toàn khóa để đọc bản cũ.

## Cất khóa dự phòng và dùng lại bản sao

**Làm bước này trước khi cài lại Windows hoặc thay máy.**

1. Mở **NNI-CDE Backup** trên máy đã ghép nối. Bấm **Xuất khóa dự phòng** rồi chọn tên tệp `.age` mới trên thiết bị riêng, tách khỏi thư mục sao lưu.
2. Nhập mật khẩu riêng từ 12 ký tự và nhập lại. Tiện ích mã hóa và kiểm tra khóa rồi mới tạo tệp. Không ghi đè khóa cũ. Cất mật khẩu trong trình quản lý mật khẩu, tách khỏi thiết bị lưu khóa.
3. Bấm **Kiểm tra khóa**, chọn tệp vừa tạo rồi nhập mật khẩu. Chỉ dùng bản dự phòng khi tiện ích xác nhận khóa khớp với khóa hiện tại. Thao tác này không thay thế khóa đang dùng.

Tệp xuất chỉ chứa khóa giải mã age. Tiện ích không đưa mã xác thực đồng bộ vào tệp và không gửi khóa hay mật khẩu lên VPS. Cất riêng `CDE_SECRET_KEY` của bản cài đặt để khôi phục các bí mật ứng dụng. Không gửi khóa vào chat hoặc Git. Mất cả khóa trên máy và khóa dự phòng hoặc mật khẩu của nó có thể khiến bản sao mã hóa không đọc được.

Nếu dùng dòng lệnh, có thể xuất khóa từ cửa sổ PowerShell tương tác.

```powershell
$ops = "$env:LOCALAPPDATA\NNI-CDE\Backup"
& "$ops\recover-backup.ps1" -ExportEncryptedIdentity 'E:\NNI-identity.age'
```

Để tạo gói TAR từ bản sao, chọn thư mục trống và riêng tư. Thay mã ví dụ bằng mã trên tệp thực tế. Gói sau giải mã chứa dữ liệu nhạy cảm.

```powershell
$ops = "$env:LOCALAPPDATA\NNI-CDE\Backup"
& "$ops\recover-backup.ps1" -Archive 'D:\NNI-CDE-Backups\nni-20260101T000000Z.tar.age' -OutputTar 'E:\Restore\snapshot.tar'
tar -xf 'E:\Restore\snapshot.tar' -C 'E:\Restore' db.dump storage.tar SHA256SUMS
```

Nếu dùng máy khác, cài age rồi dùng `age -d -i E:\NNI-identity.age -o snapshot.tar <tệp.tar.age>`. Đối chiếu `Get-FileHash -Algorithm SHA256` của cả hai tệp với `SHA256SUMS`. Chỉ dùng gói đã kiểm tra để [phục hồi sang môi trường trống](README.vi.md#sao-lưu-và-phục-hồi).

## Kiểm thử

Kiểm tra thêm bằng `node tools/nni/test-retention.mjs`, `node tools/nni/test-key.mjs` (cần `NNI_AGE_BIN`) và `.\tools\nni\key-backup.ps1 -SelfTest`. Bộ thử chỉ dùng khóa mẫu và thư mục tạm.

Dùng [kiểm thử Docker](RustFS.vi.md#kiểm-thử-cục-bộ) sau mỗi thay đổi. Để thử mã hóa và máy nhận trên Windows, đặt `NNI_AGE_BIN` trỏ đến thư mục giải nén chứa cả `age.exe` và `age-keygen.exe`. Dựng ảnh `docker build -t nni-cde:backup-managed -f tools/nni/backup.Dockerfile tools/nni`, chạy `node tools/nni/test-offsite.mjs`, `node tools/nni/test-backup-managed.mjs` và `.\tools\nni\backup-settings.ps1 -SelfTest`. Bộ thử dùng dữ liệu tạm.
