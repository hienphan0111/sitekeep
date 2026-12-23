# Kho RustFS của NNI-CDE

Bản Dokploy chạy [RustFS 1.1.0](https://github.com/rustfs/rustfs/releases/tag/1.1.0) trong chính dự án Compose. Tệp dự án được lưu tại `s3://nni-cde/nni/` trong volume `objects`. Mạng Docker `objects` chỉ dùng nội bộ. Chỉ dịch vụ `app` có tên miền HTTPS. Không gắn tên miền vào RustFS, không mở cổng 9000, 9001 hay bật console. Ứng dụng Revit và web tiếp tục dùng địa chỉ của NNI-CDE.

## Cấu hình lần đầu

Giữ các biến ứng dụng và PostgreSQL hiện có. Tạo bảy giá trị riêng trong Environment của dịch vụ Compose. Dùng nguồn ngẫu nhiên bảo mật, tạo từng giá trị độc lập. Không đưa tệp môi trường vào Git. Cất bản phục hồi khóa ngoài VPS, tách khỏi dữ liệu.

| Biến | Nội dung |
|---|---|
| `NNI_RUSTFS_ROOT_KEY`, `NNI_RUSTFS_ROOT_SECRET` | Cặp quản trị của dịch vụ mới, chỉ dùng cho RustFS và tác vụ khởi tạo |
| `NNI_FILES_ACCESS_KEY`, `NNI_FILES_SECRET_KEY` | Tài khoản ứng dụng, thao tác đối tượng trong bucket riêng |
| `NNI_BACKUP_ACCESS_KEY`, `NNI_BACKUP_SECRET_KEY` | Tài khoản sao lưu, liệt kê và đọc đối tượng |
| `NNI_STORAGE_ID` | Định danh kho cố định gồm 32 ký tự hex viết thường |

Mỗi mã truy cập gồm 20 ký tự hex viết hoa, mỗi bí mật gồm 48 ký tự hex ngẫu nhiên. Giữ nguyên các giá trị khi cập nhật. Tác vụ khởi tạo kiểm tra quyền riêng tư, tạo tài khoản còn thiếu và từ chối ghi đè thông tin đã có nếu khác. Xem [quản lý thông tin xác thực RustFS](https://docs.rustfs.com/en/operations/credentials) khi cần xoay khóa.

## Chuyển kho

1. Kiểm tra bản sao gần nhất và dung lượng trống. Dự trù chỗ cho dữ liệu gốc, RustFS, các bản sao đã có và tối đa hai bản tệp trong quá trình tạo bản sao mới. Chọn lúc ít người dùng, đợi tải lên hoàn tất và chỉ chạy một phiên ứng dụng trong lúc chuyển.
2. Triển khai `docker-compose.dokploy.yml` trên cùng dự án. Dịch vụ `nni-storage-init` kết thúc với mã 0 sau khi chuẩn bị bucket và quyền. Bốn dịch vụ chạy liên tục là `nni-rustfs`, `nni-db`, `app` và `backup`.
3. Trước khi mở API, ứng dụng kiểm tra đọc, ghi, liệt kê và xóa một đối tượng thử. Với kho mới, nó đọc `files:/data/storage`, sao chép và tải lại từng tệp để so SHA-256. Mọi phiên bản trong `file_versions` phải khớp kích thước và mã băm. Gặp lỗi thì dừng khởi động và giữ bản cũ. Nếu gián đoạn giữa lúc sao chép, khắc phục nguyên nhân rồi chạy lại. Không xóa dữ liệu, tệp trạng thái hoặc tự tạo tệp nhận diện.
4. Kiểm tra nhật ký `app` có `RustFS migration verified` và `File storage: s3 s3://nni-cde/nni/`. Sau lần đầu, tệp nhận diện `.nni-storage-id` ngăn việc nhập lại dữ liệu cũ. Volume `files` vẫn giữ bản gốc, trạng thái chuyển kho, thư mục tạm và bộ nhớ đệm. Không chạy `prune-local` trong quy trình này.
5. Xác nhận trạng thái các dịch vụ, [chạy thử API](online.vi.md) và kiểm tra bản sao mới sau thời điểm chuyển. Nhật ký `backup` ghi mã UTC sau khi lưu thành công. Lệnh `sh /ops/backup.sh verify` trong container sao lưu đối chiếu hai tệp và kiểm tra danh mục PostgreSQL.

## Sao lưu và phục hồi

Mở **Quản trị → Lưu trữ** để xem hạn mức, tạo bản sao, kiểm tra và phục hồi tách biệt. [Thiết lập máy nhận bản sao mã hóa](Backup.vi.md) để lưu trên máy cá nhân, ổ rời hoặc NAS.

Mỗi 24 giờ, tác vụ lấy bản dump và danh sách mã băm phiên bản từ cùng một ảnh chụp PostgreSQL, tải các tệp RustFS về nơi tạm và kiểm tra từng phiên bản trước khi đóng gói `storage.tar`. Khi có ghi đồng thời, tệp phát sinh ngoài danh sách có thể được đưa vào bản sao. Nếu thiếu phiên bản hoặc sai mã băm, tác vụ dừng và giữ bản sao đã hoàn thành trước đó.

Volume `backups` nằm trên cùng VPS. [Chép bản sao ra máy khác](README.vi.md#bản-sao-ngoài-vps) và [chọn thời hạn lưu](Backup.vi.md#thời-hạn-lưu-tự-động). Dùng một cửa sổ bảo trì khi cần bản sao nhất quán để chuyển máy.

Nếu ứng dụng chưa nhận thêm dữ liệu kể từ lúc chuyển, có thể trở về bản dùng ổ đĩa cũ sau khi dừng ghi và đối chiếu. Khi RustFS đã nhận tệp mới, **không chuyển thẳng về volume cũ**. Dừng ghi, tạo bản sao đầy đủ mới rồi [khôi phục sang môi trường trống](README.vi.md#sao-lưu-và-phục-hồi), dùng đúng `CDE_SECRET_KEY`. Kiểm tra nội dung và phiên bản trước khi chuyển lưu lượng. Muốn khôi phục sang RustFS mới, dùng chính volume dữ liệu vừa phục hồi làm nguồn chuyển, với bucket trống và định danh mới. Giữ nguyên môi trường gốc cho tới khi xác nhận xong.

## Kiểm thử cục bộ

Các lệnh sau chạy từ thư mục gốc trên máy đã có Node.js 22 trở lên và Docker Linux. Các bài thử chỉ dùng dự án Docker tạm, không cần thông tin truy cập VPS.

```powershell
docker pull postgres:17-alpine
docker pull rustfs/rustfs:1.1.0
docker build --build-arg EDITION=community -t nni-cde:community .
docker build -t nni-cde:backup-rustfs-acceptance -f tools/nni/backup.Dockerfile tools/nni
$env:NNI_IMAGE = 'nni-cde:community'
node tools/nni/verify-dokploy.mjs
node tools/nni/verify-rustfs.mjs
node tools/nni/test-backup-rustfs.mjs
```
