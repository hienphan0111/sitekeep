# NNI-CDE · Nghiệm thu theo kỳ và thanh toán nhà thầu

Mở **BIM 5D → Thi công**, chọn hợp đồng đã chốt trong [Hồ sơ chi phí](NNI_COST_CONTROL.vi.md). Kiểm tra tên hợp đồng và nhà thầu trước khi nhập. Mỗi hợp đồng có sổ nghiệm thu và thanh toán riêng. Người được phân quyền dự toán có thể lập và sửa bản nháp. Quản trị dự án quyết định duyệt hoặc từ chối.

## Lập kỳ nghiệm thu

1. Vào **Nghiệm thu → Lập kỳ nghiệm thu**. Nhập số biên bản, nội dung và ngày lập. Mỗi biên bản cần số riêng trong hợp đồng, kể cả khi số cũ đã bị từ chối.
2. Kiểm tra **Từ ngày** và **Đến ngày**. Kỳ đầu bắt đầu từ ngày hợp đồng hoặc muộn hơn. Kỳ tiếp theo phải bắt đầu sau ngày kết thúc kỳ gần nhất đã duyệt. Ngày lập không được sớm hơn ngày kết thúc kỳ hay ngày của biên bản hoặc phát sinh đã duyệt trước đó.
3. Tìm theo mã, tên công tác hoặc tên hạng mục. Kiểm tra cả hạng mục và đơn vị nếu có công tác trùng mã. Cột **Theo hợp đồng và phát sinh** đã tính các thay đổi được duyệt. Cột **Còn lại** bằng khối lượng hiện hành trừ phần đã nghiệm thu.
4. Chỉ nhập phần hoàn thành **trong kỳ**. Chẳng hạn, đã nghiệm thu 4 m² và nay đạt lũy kế 7,5 m² thì nhập 3,5. Có thể dùng dấu phẩy hoặc dấu chấm thập phân, tối đa 6 chữ số sau dấu. Không dùng dấu phân cách hàng nghìn. Chọn **Lấy hết phần còn lại** để dùng đúng phần dư, kể cả lượng có nhiều chữ số thập phân hơn từ hợp đồng gốc. Để trống hoặc nhập 0 ở dòng chưa nghiệm thu.
5. Bỏ bộ lọc tìm kiếm, bật **Chỉ xem dòng đã nhập** và rà soát tất cả các trang. Các số đã điền vẫn được giữ khi đổi trang hoặc lọc. Nếu khối lượng vượt phần còn lại, cần kiểm tra lại số liệu hoặc duyệt phát sinh trước khi nghiệm thu.
6. Kiểm tra **Giá trị dự kiến kỳ này** và **Lũy kế sau duyệt**. Ghi căn cứ hoặc số hồ sơ liên quan ở phần ghi chú rồi bấm **Lưu bản nháp**.

Giá trị trực tiếp của từng dòng bằng khối lượng trong kỳ nhân đơn giá hợp đồng. Giá trị duyệt tính cả các hệ số hạng mục và phần điều chỉnh hợp đồng. Phần mềm phân bổ giá trị hợp đồng còn lại theo tỷ lệ giá trị công việc được nghiệm thu trong kỳ trên giá trị công việc còn lại trước kỳ. Kỳ hoàn tất nhận phần chênh lệch làm tròn còn lại. Một phát sinh mới không hồi tố số tiền các kỳ đã duyệt.

## Duyệt hoặc từ chối

- Mở **Chi tiết** để đối chiếu số biên bản, ngày, người cập nhật, từng dòng khối lượng hoặc chứng từ thanh toán.
- Bấm **Chỉnh sửa** để sửa bản nháp. Bản nháp chưa giữ chỗ khối lượng hoặc số tiền. Khi có quyết định mới, hệ thống kiểm tra lại số dư và kỳ trước khi cho duyệt.
- Quản trị dự án bấm **Duyệt**, kiểm tra lại giá trị, đánh dấu xác nhận khóa và duyệt. Bản đã duyệt được cộng vào lũy kế và không thể sửa.
- Nếu từ chối, nhập lý do. Bản bị từ chối vẫn có trong lịch sử, không cộng vào lũy kế. Dùng số mới nếu lập lại.

## Ghi nhận thanh toán

1. Vào **Thanh toán**, kiểm tra **Công nợ theo kỳ đã duyệt**. Mỗi dòng hiển thị giá trị nghiệm thu, số tiền trả trực tiếp, tổng giảm trừ theo đề nghị đã duyệt và số dư phải trả của riêng kỳ đó.
2. Bấm **Ghi nhận thanh toán**. Nhập số chứng từ, nội dung, ngày thanh toán và chọn đúng biên bản còn dư. Ngày thanh toán từ ngày lập biên bản trở đi. Sau chứng từ tài chính đầu tiên được duyệt, dùng ngày từ chứng từ thi công hoặc tài chính đã duyệt gần nhất trở đi.
3. Nhập số tiền dương, bằng đồng nguyên, không vượt số dư của kỳ. Nếu thanh toán nhiều lần cho cùng một biên bản, lập chứng từ riêng cho từng lần. Một chứng từ trong ứng dụng chỉ đối chiếu một kỳ.
4. Kiểm tra số dư kỳ sau thanh toán và lũy kế hợp đồng. Ghi chú căn cứ, bấm **Lưu bản nháp** rồi duyệt theo quy trình trên. Có thể lọc theo mã, nội dung hoặc trạng thái để xem lại.

Ví dụ, kỳ đã duyệt trị giá 12.000.000 đ. Sau khi duyệt chứng từ 7.000.000 đ, số dư của kỳ còn 5.000.000 đ. Một bản nháp 6.000.000 đ vượt số dư sẽ không thể duyệt.

**Phạm vi** · Chức năng dùng để ghi nhận chứng từ thực tế và theo dõi công nợ. Việc phê duyệt trong ứng dụng không tạo lệnh chuyển tiền ngân hàng. Ghi nhận các khoản ứng trước và giảm trừ trong [Tài chính](NNI_FINANCE_REGISTER.vi.md). Bảng hiển thị riêng hạn mức có thể chi nếu tạm ứng chưa thu hồi làm giảm số được phép thanh toán.
