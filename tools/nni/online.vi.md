# Kiểm thử NNI-CDE sau triển khai

Dùng Node.js 22 trở lên, chạy từ thư mục gốc của kho mã. Trên VPS, đích được cố định là [cde.nnibim.com](https://cde.nnibim.com). Tất cả lệnh dừng khi gặp lỗi và không tự chạy lại.

## Kiểm tra công khai

```powershell
node tools/nni/online.mjs
```

Kiểm tra `/health`, tên sản phẩm và HTTP 401 khi chưa đăng nhập ở `/modules`. Chế độ này chỉ đọc và không dùng khóa.

## Kiểm tra Publisher và 4D với dữ liệu mẫu

**Chỉ chạy khi được phép ghi dữ liệu kiểm thử.** Mỗi lần chạy thành công để lại một tệp IFC có hai phiên bản nhỏ và một công việc 4D trong dự án QA. Công cụ thử xem trước phiếu gắn V1 sau khi V2 đã lên, không gửi phiếu hay mời thành viên. Nó kiểm tra cả hai phiên bản bằng cách tải lại và đối chiếu từng byte. Nó mô phỏng các yêu cầu HTTP của Publisher, không điều khiển Revit.

1. Tạo một dự án mới từ mẫu **ISO 19650 – Quản lý hồ sơ và BIM (Việt Nam)**. Chỉ để tài khoản kiểm thử trong dự án. Đặt mã gồm `QA` và tám ký tự từ 0–9, A–F. Tên phải là `NNI-CDE QA` kèm dấu cách và mã dự án, ví dụ `NNI-CDE QA QA529B6F40`.
2. Qua tài khoản quản trị dự án, dùng khóa API **Đọc + viết** có thời hạn ngắn, giới hạn vào đúng dự án này. Đặt duy nhất khóa vào tệp riêng ngoài kho mã, chỉ chủ tài khoản được đọc. Không ghi khóa trực tiếp trong lệnh, Git, ảnh hay chat.
3. Thay mã dự án và đường dẫn trong lệnh sau.

```powershell
node tools/nni/online.mjs --fill-test QA529B6F40 --token-file "D:\NNI-private\qa-token.txt"
```

Công cụ từ chối dự án sai tên, dự án đã có tệp, có phiếu duyệt, có nhiều thành viên hoặc đã có thư mục Dự toán. Trong quá trình kiểm thử, không cho người khác cùng cập nhật dự án. Nếu lần chạy dừng sau khi đã ghi, kiểm tra dự án theo liên kết in ra trước khi quyết định tạo lần thử khác. Công cụ không xóa dữ liệu.

Khi có sẵn khóa ghi của quản trị viên hệ thống được phép tạo dự án và không giới hạn mã dự án, có thể dùng `--create-test` thay cho `--fill-test QA529B6F40`. Tùy chọn này tự tạo đúng một dự án với mã ngẫu nhiên. Ưu tiên khóa giới hạn theo dự án. Thu hồi khóa tạm sau khi kiểm tra xong.

Dự toán và QA/QC yêu cầu phiên đăng nhập web. Với khóa API, kết quả mong đợi là HTTP 403 ở cả hai chức năng. Để kiểm tra dữ liệu thật trên VPS, dùng giao diện web với tài khoản có quyền trên dự án mẫu.

## Kiểm thử đầy đủ trên máy

```powershell
npm ci
npm run build
node --test tools/nni/online.test.mjs
```

Bài kiểm thử chạy trên PGlite tạm ở `127.0.0.1` và tự dọn dữ liệu của nó. Ngoài hai chế độ dùng khóa, bài thử dùng phiên đăng nhập riêng để gửi và duyệt phiếu V1, đối chiếu bản sao trong Shared, lưu báo giá Excel, lập dự toán từ bốn nhóm giá, mở NCR gắn với cấu kiện IFC V2 và công việc 4D. Không dùng SMTP hoặc thông tin đăng nhập trên VPS.
