# QA/QC thi công trong NNI-CDE

Mở **QA/QC** ở menu trái của dự án. Tại **Tổng quan**, số phiếu đủ điều kiện liên kết 5D chỉ tính IR và MIR đã duyệt, không còn NCR đang xử lý hoặc chờ xác minh. Chọn một phiếu chờ duyệt hoặc một NCR để xem hồ sơ. Một NCR chờ xác minh xuất hiện ở cả hai danh sách vì vẫn chưa đóng.

## Thiết lập và sử dụng

1. Quản trị dự án chọn **Phân quyền QA/QC** rồi cấp quyền cho người phụ trách. Thành viên được chọn có thể xem hồ sơ của cả dự án, lập và trình phiếu. Quản trị dự án duyệt hoặc trả lại, xác minh việc khắc phục, đóng hoặc mở lại NCR. Quyền QA/QC và quyền BIM 5D được cấp riêng.
2. Lập kế hoạch kiểm tra và thí nghiệm (ITP), chọn điểm kiểm soát và trình duyệt. Từ kế hoạch đã duyệt, tạo yêu cầu nghiệm thu công việc (IR) hoặc phiếu kiểm tra vật liệu (MIR). Xem [hướng dẫn ITP, IR và MIR](NNI_INSPECTIONS.vi.md).
3. Với MIR, người có quyền cả hai phân hệ có thể chọn phiếu nhập kho 5D đã duyệt. Ngày kiểm tra từ ngày nhập kho trở đi. Tên vật tư và nhà cung cấp phải trùng với chứng từ. Ghi số lô thực tế. Việc duyệt MIR không thay đổi số lượng tồn kho.
4. Nếu phát hiện lỗi, lập [biên bản không phù hợp (NCR)](NNI_NCR.vi.md). Chọn đúng IR hoặc MIR nếu cần tạm dừng hiệu lực nghiệm thu. NCR độc lập chỉ theo dõi khắc phục. Người được giao hoặc quản trị viên báo cáo kết quả, quản trị viên xác minh và đóng.
5. Mở **BIM 5D → Thi công**. Tại kỳ nghiệm thu, chọn tối đa 30 IR/MIR đã duyệt. Hệ thống lưu liên kết theo định danh của phiếu. Mã hồ sơ, ngày và tên giúp người duyệt đối chiếu trước khi xác nhận.

## Ảnh hiện trường và BIM

- Có thể thêm tối đa 6 ảnh JPG, PNG hoặc WebP mỗi lần ghi minh chứng. Ứng dụng tạo bản JPEG có cạnh dài tối đa 1.600 px, mỗi ảnh sau nén tối đa 2 MB. Ảnh được lưu cùng phiếu. Ảnh gỡ khỏi bản nháp được thu hồi nếu không còn hồ sơ hay lịch sử nào tham chiếu. Muốn bảo quản tệp gốc, lưu thêm tệp trong mục Hồ sơ.
- Chọn phiên bản IFC, sau đó chọn công việc 4D, cấu kiện hoặc cả hai. Nếu chọn công việc, danh sách cấu kiện chỉ gồm GUID thuộc công việc ấy. Liên kết 3D mở đúng phiên bản và chọn cấu kiện. Quyền xem tệp IFC vẫn được kiểm tra riêng.
- **Đối chiếu nghiệm thu với BIM 4D** hiển thị tiến độ của kế hoạch đã lưu và trạng thái của từng phiếu liên kết. Trong **BIM 4D**, mở bảng QA/QC để theo dõi theo công việc. Khi kế hoạch thay đổi, hãy kiểm tra lại liên kết trên phiếu. Nếu phiếu đang chờ duyệt, có thể trả về để cập nhật. Phiếu đã duyệt giữ mốc liên kết ban đầu. Hệ thống không ghi đè phần trăm hoàn thành.
- Lệnh xuất Excel và in PDF trên thanh công cụ tổng hợp toàn dự án. Trên từng dòng có báo cáo riêng. Đối chiếu ảnh tại **Chi tiết** trong ứng dụng.

## Theo dõi trong trang Hôm nay

Mục **Chất lượng và chi phí thi công** hiển thị số hồ sơ dựa trên quyền hiện tại. Người xử lý thấy NCR được giao và hồ sơ bị trả lại do mình lập. Quản trị dự án còn thấy các yêu cầu chờ duyệt và xác minh. Người có cả quyền dự toán và QA/QC có thể mở trực tiếp hợp đồng đang có kỳ nghiệm thu bị tạm dừng. Các số đếm phiếu nháp bao gồm cả chứng từ chưa trình.

## Khi nào bị tạm dừng thanh toán

Nếu một IR/MIR liên kết có NCR đã phát hành nhưng chưa đóng, máy chủ kiểm tra lại khi lưu và duyệt kỳ nghiệm thu, khoản chi trực tiếp, đề nghị thanh toán và giải ngân bảo hành của kỳ đó. Gửi ảnh khắc phục chưa đủ để tiếp tục chi trả. Quản trị viên phải xác minh và đóng tất cả NCR liên quan. Nếu mở lại NCR, khoản chi tiếp theo lại bị chặn.

Khi tạo hoặc chốt hồ sơ quyết toán, máy chủ kiểm tra lại các kỳ đã duyệt của hợp đồng, kể cả hồ sơ lập nháp trước khi NCR phát sinh. Các khoản đã duyệt được giữ nguyên. Liên kết QA/QC là tùy chọn. Các kỳ chưa liên kết, tạm ứng và chứng từ chi cho nhà cung cấp không chịu điều kiện này. Phần mềm ghi nhận nghiệp vụ nội bộ. Việc duyệt không chuyển tiền, ký số hay tự động xác nhận tuân thủ tiêu chuẩn.

## Cập nhật máy chủ

Bản này bổ sung migration `0099_site_quality` cho sổ QA/QC và ảnh theo dự án. Sao lưu cơ sở dữ liệu trước khi nâng cấp máy chủ đang sử dụng. Ảnh nén nằm trong cơ sở dữ liệu, cần tính cả dung lượng ảnh khi lập kế hoạch sao lưu. Máy chủ trung gian nếu có cần cho phép gửi yêu cầu đính kèm ảnh, tối đa 18 MiB.
