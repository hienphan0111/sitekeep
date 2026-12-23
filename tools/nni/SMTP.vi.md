# Gửi email từ NNI-CDE trên Dokploy

NNI-CDE chưa gửi thư khi cài mới. Tài khoản quản trị ứng dụng và hộp thư gửi thông báo là hai tài khoản riêng. Chỉ dùng địa chỉ mà máy chủ thư cho phép gửi.

1. Kiểm tra dịch vụ `app` nhận `CDE_PUBLIC_URL=https://cde.nnibim.com` để liên kết xét duyệt trỏ về website thật. Nếu đổi tên miền, cập nhật biến này rồi triển khai lại.
2. Đăng nhập với quyền quản trị hệ thống và mở [Email (SMTP)](https://cde.nnibim.com/administration?tab=smtp). Điền tên máy chủ do bên quản lý hộp thư cung cấp, cổng và chế độ bảo mật tương ứng, thường là **587 với STARTTLS** hoặc **465 với SSL/TLS**. Tên máy chủ không chứa `https://`.
3. Chọn **Tên người dùng và mật khẩu** nếu nhà cung cấp yêu cầu xác thực. Nhập trực tiếp thông tin SMTP vào biểu mẫu. Đặt tên người gửi **NNI-CDE**, địa chỉ người gửi đã được cấp quyền và địa chỉ nhận phản hồi nếu cần. Không đưa mật khẩu vào Git hoặc tin nhắn.
4. Trước khi lưu, nhập địa chỉ hộp thư dùng để kiểm tra và chọn **Gửi email thử nghiệm**. Kiểm tra thư đến, cả thư rác và địa chỉ người gửi. Máy chủ SMTP chấp nhận thư chưa đảm bảo người nhận đã thấy thư.
5. Khi đã xác nhận thư đến, chọn **Lưu**. Cấu hình có hiệu lực ngay. Kiểm tra một thông báo xét duyệt bằng tài khoản thử được phép nhận thư và xác minh liên kết mở đúng dự án trên tên miền HTTPS.

## Vận hành

- Mật khẩu SMTP được mã hóa trong cơ sở dữ liệu. Khi khôi phục, cần dùng lại `CDE_SECRET_KEY` tương ứng. Bảo quản khóa riêng khỏi bản sao lưu dữ liệu.
- Khi cần dừng gửi thư, tắt kết nối SMTP trong [Trung tâm quyền riêng tư](https://cde.nnibim.com/administration?tab=privacy). Khi bật lại, hệ thống không tự gửi lại các lời mời cũ.
- Nếu biểu mẫu bị khóa, kiểm tra xem có đặt đồng thời `CDE_SMTP_URL` và `CDE_SMTP_FROM` trong container hay không. Hai biến này ưu tiên hơn cấu hình trên giao diện.
- Nếu gặp lỗi đăng nhập SMTP, kiểm tra tên tài khoản và mật khẩu ứng dụng. Nếu gặp lỗi TLS, kiểm tra tên máy chủ, cổng và chứng chỉ với bên quản lý hộp thư.

## Kiểm thử cục bộ

Chạy từ thư mục gốc của kho mã đã cài phụ thuộc. Bài thử dùng cơ sở dữ liệu tạm và máy chủ SMTP giả lập trên `127.0.0.1`.

```powershell
npm run test -w @sitekeep/server -- test/mail test/workflow/notification-mail.test.ts test/coordination/issue-assignment-mail.test.ts
```
