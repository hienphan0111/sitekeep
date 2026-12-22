# NNI-CDE · Tài chính dự án

Mở **BIM 5D → Tài chính dự án** với quyền phụ trách dự toán hoặc quản trị dự án. Màn hình liệt kê hợp đồng đã chốt trong [Hồ sơ chi phí](NNI_COST_CONTROL.vi.md) và lấy số liệu từ chứng từ đã duyệt trong [Thi công](NNI_EXECUTION.vi.md).

## Chọn phạm vi báo cáo

1. Tìm theo số hồ sơ, tên hợp đồng hoặc nhà thầu. Có thể gõ tiếng Việt không dấu và chọn một nhà thầu trong danh sách.
2. Đánh dấu từng hợp đồng cần cộng. Ban đầu mọi dòng đều bỏ chọn để tránh cộng nhiều phương án của cùng một gói thầu.
3. Chọn **Xóa bộ lọc**, sau đó bật **Chỉ xem đã chọn** để kiểm tra phạm vi. Khi lọc hoặc chuyển trang, các hợp đồng đã chọn vẫn được tính vào tổng và báo cáo. Dòng **Đã chọn nhưng đang ẩn** cho biết có bao nhiêu hợp đồng nằm ngoài bộ lọc.
4. Bấm tên hợp đồng để mở đúng sổ **Thi công** và kiểm tra phát sinh, nghiệm thu, thanh toán hay ngân sách. Khi rời trang, lựa chọn kết thúc. **Làm mới** trên trang giữ các hợp đồng đã chọn còn trong danh sách.

## Đọc số liệu

Các giá trị tính bằng đồng Việt Nam. Bảng **Tổng hợp theo nhà thầu** nhóm theo tên đã nhập, bỏ qua khác biệt về chữ hoa, chữ thường và khoảng trắng. Hai tên khác dấu được giữ riêng. Các hợp đồng thiếu tên được gom vào dòng **Chưa có nhà thầu**.

| Chỉ tiêu | Cách tính |
| --- | --- |
| Sau phát sinh | Giá trị gốc cộng các phát sinh đã duyệt, kể cả điều chỉnh giảm |
| Thực chi lũy kế | Tiền trả theo nghiệm thu cộng tạm ứng và hoàn trả khoản giữ lại, trừ hoàn ứng trực tiếp |
| Tạm ứng chưa thu hồi | Tiền tạm ứng trừ hoàn ứng trực tiếp và số đã thu hồi qua nghiệm thu |
| Còn giữ lại | Tổng giữ lại trừ số đã hoàn trả |
| Còn phải trả | Giá trị nghiệm thu trừ tiền đã trả theo nghiệm thu, thu hồi tạm ứng qua nghiệm thu, khoản giữ lại ban đầu, các khấu trừ khác và thuế khấu trừ |

Ví dụ, nhà thầu đã tạm ứng 30 triệu đồng, hoàn trực tiếp 5 triệu và bị thu hồi 10 triệu qua nghiệm thu. Tạm ứng chưa thu hồi còn 15 triệu. Nếu đã trả theo nghiệm thu 12 triệu và hoàn trả khoản giữ lại 1 triệu thì thực chi lũy kế là 38 triệu đồng.

## Kiểm tra trước khi xuất

- **Trùng hồ sơ dự thầu** xuất hiện khi nhiều hợp đồng đã chọn cùng bắt nguồn từ một hồ sơ dự thầu. Phần mềm vẫn cộng đủ các dòng đã chọn. Nếu các hợp đồng là phương án thay thế nhau, bỏ chọn phương án không thực hiện. Các hồ sơ nguồn khác nhau vẫn có thể trùng phạm vi công việc nên cần kiểm tra nội dung.
- **Chưa đặt ngân sách** khiến ngân sách tổng của nhóm liên quan hiển thị dấu **—**. Ngân sách bằng 0 vẫn là giá trị hợp lệ. Cảnh báo **Vượt ngân sách** xét riêng từng hợp đồng sau phát sinh.
- Nếu tổng vượt giới hạn tính chính xác đến đồng, phần mềm ẩn kết quả tổng hợp và nút xuất. Kiểm tra dữ liệu hoặc chia báo cáo thành nhóm hợp đồng nhỏ hơn.

Chọn **Xuất Excel** để tải tệp gồm sáu trang tính, hoặc **In / Lưu PDF** để xem trước rồi in hay lưu PDF bằng trình duyệt. Báo cáo gồm tổng dự án theo phạm vi đã chọn, tổng theo nhà thầu, danh sách hợp đồng, dòng tiền, các khoản giữ lại và khấu trừ, cùng căn cứ và cảnh báo. Trang cuối có số bản dự toán và bản theo dõi của từng hợp đồng để đối chiếu khi dữ liệu thay đổi.
