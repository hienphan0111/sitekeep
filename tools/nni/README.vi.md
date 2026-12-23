# Thử NNI-CDE nội bộ với Docker

Chạy lệnh từ thư mục gốc của nhánh `vi-iso19650`. Dùng Docker Desktop ở chế độ Linux, Docker Compose v2, Node.js 22 trở lên. Chỉ cổng `127.0.0.1:9443` được công bố. PostgreSQL 17 và kho tệp nằm trong hai volume riêng. Đây là môi trường độc lập với bản Windows chạy tại cổng 8787. Dùng bản Windows nếu cần Codex CLI hoặc Claude Code của người dùng hiện tại.

## Triển khai trên VPS bằng Dokploy

1. Tạo một dự án riêng kiểu **Docker Compose**. Dùng nguồn Git `https://github.com/hienphan0111/sitekeep.git`, nhánh `vi-iso19650`, đường dẫn `./docker-compose.dokploy.yml`. Giữ nguyên thư mục gốc của kho để dựng ứng dụng và gắn tệp `tools/nni/backup.sh`. Kiểm tra tài nguyên VPS trước khi dựng.
2. Đặt `CDE_PUBLIC_URL` là địa chỉ HTTPS gốc của hệ thống, ví dụ `https://cde.nnibim.com`. Compose dùng cùng địa chỉ cho `CDE_WEB_URL` trong [thông báo email](SMTP.vi.md). Với bản cài mới, đặt thêm `POSTGRES_PASSWORD` (hex), `CDE_SECRET_KEY` (64 ký tự hex), `ADMIN_EMAIL` và `ADMIN_PASSWORD` trong Environment của dịch vụ Compose. Lưu bản bảo mật riêng của khóa. Khi chuyển dữ liệu cũ, giữ khóa gốc và phục hồi vào đích trống trước khi khởi động ứng dụng. Không ghi bí mật vào Git.
3. Dùng [Domains của Dokploy](https://docs.dokploy.com/docs/core/docker-compose/domains) để chuyển tiếp HTTPS tới `app` cổng nội bộ `8080`. Kiểm tra Preview Compose và mạng riêng của dự án. Không mở trực tiếp cổng ứng dụng hoặc PostgreSQL trên VPS. Kiểm tra IP của proxy trước khi đặt `CDE_TRUST_PROXY` theo [hướng dẫn reverse proxy](../../docs/onprem/reverse-proxy.md).
4. Trước khi triển khai, đặt các biến [RustFS riêng của NNI-CDE](RustFS.vi.md). Khi cập nhật, giữ nguyên tên dự án và các volume `pg`, `files`, `objects`, `backups`. Sau khi triển khai, [kiểm thử NNI-CDE](online.vi.md), kiểm tra `/api/v1/health`, đăng nhập, đổi mật khẩu khởi tạo rồi thử tải lên và tải lại một tệp.
5. Dịch vụ `backup` tạo một bản đầy đủ khi khởi động và sau mỗi 24 giờ. Volume `backups` nằm trên cùng VPS và chưa tự xóa bản cũ. Thiết lập thời hạn lưu, giám sát dung lượng, chuyển bản sao ra ngoài VPS và thử khôi phục trước khi đưa hồ sơ thật vào sử dụng.

## Bản sao ngoài VPS

Với Dokploy, xem [thiết lập bản sao Windows, chọn ổ đĩa hoặc NAS và phục hồi](Backup.vi.md). Giữ volume `backup-control` để duy trì trạng thái tác vụ và biên nhận sau khi cập nhật.

Theo dõi dịch vụ `backup` trong Dokploy. Kiểm tra sức khỏe báo lỗi nếu bản hoàn thành mới nhất đã quá 30 giờ hoặc thiếu tệp. Lệnh `sh /ops/backup.sh verify` trong container sao lưu kiểm tra thêm SHA-256 và danh mục PostgreSQL. Cần diễn tập phục hồi riêng.

Nếu có nơi lưu S3 ngoài VPS, dùng [Volume Backups của Dokploy](https://docs.dokploy.com/docs/core/volume-backups) cho volume `backups`, kiểm tra đúng nơi nhận và dung lượng trước khi bật lịch. Mỗi lần sao lưu cả volume có thể chép lại nhiều bản cũ.

Để kéo bản mới nhất về máy có Node.js 22 và OpenSSH, dùng một thư mục riêng được bảo vệ ngoài kho mã nguồn. Dùng máy chủ SSH đã xác minh khóa máy chủ và tài khoản chỉ được phép đọc các bản sao cần thiết. Công cụ không tự chấp thuận khóa SSH lạ, không cần mở cổng cơ sở dữ liệu và không ghi lên VPS.

```powershell
$env:NNI_SSH_HOST = 'user@vps.example.org'
$env:NNI_SSH_PORT = '22'
$env:NNI_SSH_KEY = 'D:\NNI-private\backup.key'
$env:NNI_BACKUP_CONTAINER = 'ten-container-backup-trong-dokploy'
$env:NNI_BACKUP_DIR = 'D:\NNI-Backups'
node tools/nni/pull-backup.mjs
```

Nếu dùng SSH Agent, bỏ biến `NNI_SSH_KEY`. Kiểm tra tài khoản SSH có thể chạy `docker exec` với đúng container và các lệnh đọc cần thiết. Tệp được chuyển qua SSH, giữ nguyên dạng gốc trên máy đích. Bảo vệ ổ đĩa và quyền đọc thư mục. Chỉ sau khi đối chiếu đủ cả hai mã SHA-256, công cụ mới công bố thư mục theo giờ UTC. Nếu đã có bản cùng mã, công cụ kiểm tra lại bản đó và từ chối ghi đè khi khác nội dung. Không tự xóa bản cũ. Lệnh chạy một lần, cần cấu hình lịch trên máy nhận nếu muốn chạy hằng ngày.

Trước khi triển khai, chạy [kiểm thử RustFS và Docker](RustFS.vi.md#kiểm-thử-cục-bộ). Công cụ dùng dự án Docker tạm để thử chuyển kho, đường dẫn HTTPS, sao lưu, sao chép, lỗi hỏng tệp và quá hạn. Khi đã có dữ liệu mới trong RustFS, cần khôi phục đồng bộ với cơ sở dữ liệu trước khi quay về ổ đĩa cục bộ.

## Kiểm thử với dữ liệu giả

Dành cổng 9443 cho phép thử. Hai lệnh cuối tự tạo tài khoản ngẫu nhiên, dự án thử và dọn tài nguyên của chính lần chạy. Không cần nhập mật khẩu quản trị đang sử dụng.

```powershell
npm ci
npm run build
docker build --build-arg EDITION=community -t nni-cde:community .
node tools/nni/drill.mjs
node tools/nni/verify-stack.mjs
```

- `drill.mjs` chạy máy chủ Node trên loopback với PostgreSQL tạm. Chương trình đo 100 lượt đọc với 5 tài khoản, nộp 2 phiên bản IFC sinh từ mẫu, dừng dịch vụ, sao lưu, thử từ chối bản hỏng và đích đã dùng, rồi khôi phục và đối chiếu SHA-256 của cả hai bản tải lại. Chương trình còn kiểm tra lại trạng thái và lịch sử NCR, ảnh hiện trường cùng giá đầu vào 5D sau khi phục hồi. Ảnh thử lấy từ tài liệu mẫu đi kèm kho mã.
- `verify-stack.mjs` dùng ảnh đã dựng. Có thể đặt `$env:NNI_IMAGE` nếu ảnh mang tên khác. Chương trình kiểm tra chứng chỉ HTTPS với CA tạm của Caddy, kiểm tra lần sao lưu tự động đầu tiên và khởi động ứng dụng đã phục hồi ở một dự án Compose khác. Không cài CA vào Windows.

## Môi trường lưu lâu hơn

Tạo tệp cấu hình riêng **ngoài kho mã nguồn**, ví dụ `D:\NNI-private\local.env`. Giới hạn quyền đọc. Đặt từng biến trên một dòng theo dạng `TÊN=giá_trị`.

| Biến | Giá trị |
|---|---|
| POSTGRES_PASSWORD | Mật khẩu ngẫu nhiên dạng hex, ví dụ 24 byte tạo bằng lệnh bên dưới |
| CDE_SECRET_KEY | 32 byte ngẫu nhiên dạng 64 ký tự hex, lưu thêm bản bảo mật riêng để khôi phục |
| ADMIN_EMAIL | Email quản trị viên của môi trường mới |
| ADMIN_PASSWORD | Mật khẩu mạnh riêng cho lần đăng nhập đầu tiên, cần đổi khi vào ứng dụng |
| NNI_BACKUPS | Đường dẫn tuyệt đối tới thư mục sao lưu riêng đã tạo, ví dụ D:/NNI-private/backups |

Sinh giá trị mới riêng biệt cho từng bí mật, thay 32 bằng 24 nếu muốn tạo mật khẩu PostgreSQL 24 byte.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
$cfg = 'D:\NNI-private\local.env'
docker compose --env-file $cfg -f docker-compose.nni.yml config --quiet
docker compose --env-file $cfg -f docker-compose.nni.yml up -d --build
docker compose --env-file $cfg -f docker-compose.nni.yml ps
```

Dùng `https://localhost:9443`. Chứng chỉ nội bộ có thể chưa được trình duyệt tin cậy. Có thể kiểm tra bằng cách chỉ định chứng chỉ gốc công khai cho một lần gọi. Kiểm tra chứng chỉ với người phụ trách hệ thống trước khi thiết lập tin cậy lâu dài.

```powershell
docker compose --env-file $cfg -f docker-compose.nni.yml cp proxy:/data/caddy/pki/authorities/local/root.crt D:\NNI-private\ca.crt
curl.exe --cacert D:\NNI-private\ca.crt https://localhost:9443/api/v1/app-info
```

## Sao lưu và phục hồi

Dịch vụ backup chạy khi ứng dụng đã sẵn sàng rồi lặp sau mỗi 24 giờ. Mỗi thư mục theo giờ UTC chứa `db.dump`, `storage.tar` và `SHA256SUMS`. Bản sao gồm cơ sở dữ liệu và kho tệp local. Lưu riêng tệp cấu hình, khóa CDE, phiên bản ứng dụng và thông tin CA cần giữ. Bản sao chưa mã hóa, chưa tự xóa. Dùng nơi lưu được bảo vệ, theo dõi dung lượng và giữ thêm bản ngoài máy. Kiểm tra nhật ký và thời điểm bản gần nhất.

Khi còn người đang ghi, bản sao tự động có thể lệch thời điểm giữa cơ sở dữ liệu và kho tệp. Dùng đợt bảo trì có thông báo để tạo bản nhất quán trước khi nâng cấp. Dừng tác vụ ghi, chờ xử lý tệp hoàn tất, giữ cơ sở dữ liệu chạy và thực hiện lần lượt.

```powershell
docker compose --env-file $cfg -f docker-compose.nni.yml stop proxy backup app
docker compose --env-file $cfg -f docker-compose.nni.yml run --rm --no-deps backup once
docker compose --env-file $cfg -f docker-compose.nni.yml up -d
```

Chỉ khôi phục từ nguồn đáng tin cậy sang **dự án mới hoàn toàn**, cùng khóa CDE và ảnh ứng dụng tương ứng. Chọn mã thư mục đã hoàn tất, bỏ qua thư mục đuôi `.pending`. Chạy từng lệnh và dừng ngay khi có lỗi. Lệnh `app true` khởi tạo quyền volume trước khi giải nén. Cấu hình khôi phục chỉ đọc thư mục sao lưu.

```powershell
$cfg = 'D:\NNI-private\local.env'
$id = Read-Host 'Mã thư mục bản sao UTC'
$lab = 'nni-restore-' + [guid]::NewGuid().ToString('N')
$opt = @('compose','--env-file',$cfg,'-f','docker-compose.nni.yml','-p',$lab)
docker @opt up -d --wait db
docker @opt run --rm --no-deps app true
docker @opt run --rm --no-deps restore $id
docker @opt up -d --no-build --wait app
docker @opt exec -T app sh -ec 'test -w /data && test -w /data/storage'
docker @opt ps
```

Ghi lại tên dự án trong `$lab`. Nếu muốn kiểm tra qua giao diện, giải phóng cổng 9443 của môi trường cũ trước khi bật `docker @opt up -d proxy` cho bản khôi phục. Kiểm tra CA riêng của dự án mới, đăng nhập, kiểm tra quyền, mở sổ phiếu rồi tải và đối chiếu các phiên bản tệp. Dừng bản thử bằng `docker @opt stop`. Giữ nguyên môi trường gốc cho tới khi đối chiếu xong. Không dùng tùy chọn xóa volume trên môi trường có dữ liệu cần giữ.
