# Kế hoạch NNI-CDE

Theo [phạm vi sáu chức năng](../spec/capability-map.md). Dùng TypeScript, React, Fastify và Vitest trong các workspace sẵn có. Tách tiện ích Revit .NET 10 (Revit 2026.5) trong tools. Giữ nguyên lời gọi theo quyền hiện tại, ví dụ `api.reviews(project.id)`. Mỗi phần có kiểm thử tập trung trước khi tích hợp.

1. Mở rộng mẫu và xác minh người phụ trách, lịch sử, từ chối, chuyển bước trong test/cde.
2. Tổng hợp bằng API báo cáo và xét duyệt, lọc và liên kết từ trang Hôm nay. Kiểm tra dữ liệu rỗng và quá hạn.
3. Tra cứu có nguồn qua dịch vụ tìm kiếm. Kiểm tra WIP, tắt AI, câu hỏi rỗng và lỗi mô hình.
4. Ký và đóng dấu PDF cục bộ. Kiểm tra sai mật khẩu, bản đã ký và tính toàn vẹn sau ký.
5. Dựng lệnh Revit và thử phần truyền IFC với máy chủ thử nghiệm. Kiểm tra manifest và đường dẫn tải lên.
6. Chạy `npm run build`, `npm test`, `npm run test:iso`, kiểm tra bằng trình duyệt và cập nhật hướng dẫn. Ghi nhận mọi phụ thuộc chưa kiểm chứng được.
