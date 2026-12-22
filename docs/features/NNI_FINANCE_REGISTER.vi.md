# NNI-CDE · Sổ tài chính hợp đồng

Vào **BIM 5D → Thi công → Tài chính**, chọn hợp đồng đã chốt và đối chiếu tên nhà thầu. Sổ hiển thị số dư của riêng hợp đồng đó. Chỉ chứng từ đã duyệt mới ảnh hưởng số dư.

## Chọn đúng nghiệp vụ

| Tình huống | Thao tác | Tác động khi duyệt |
| --- | --- | --- |
| Đã chuyển khoản tạm ứng cho nhà thầu | **Chi tạm ứng** | Tăng thực chi và tạm ứng chưa thu hồi. Có thể ghi trước kỳ nghiệm thu đầu tiên. |
| Nhà thầu đã trả lại một phần hoặc toàn bộ tiền ứng | **Hoàn trả tạm ứng** | Giảm thực chi và tạm ứng chưa thu hồi. |
| Cấn trừ tiền ứng, giữ lại tiền bảo hành, khấu trừ thuế hoặc khoản khác trong kỳ | **Đề nghị thanh toán** | Xác định số còn phải trả của kỳ sau các khoản trừ. |
| Đã thanh toán cho nhà thầu theo biên bản | **Thi công → [Thanh toán](NNI_FIELD_PAYMENTS.vi.md)** | Ghi nhận từng khoản tiền đã chi cho kỳ, tối đa bằng số còn phải trả. |
| Đã trả một phần hoặc toàn bộ khoản giữ lại | **Chi trả tiền giữ lại** | Tăng thực chi và giảm số còn giữ lại của đề nghị đã chọn. |

Chỉ ghi mỗi dòng tiền một lần. Ví dụ, nhà thầu hoàn tiền trực tiếp thì dùng **Hoàn trả tạm ứng**. Khi thu hồi bằng cách trừ vào giá trị nghiệm thu, nhập khoản đó ở **Thu hồi tạm ứng** trên đề nghị. Hệ thống ghi nhận chứng từ, không tạo lệnh chuyển tiền ngân hàng.

## Lập đề nghị thanh toán

1. Chọn một biên bản đã duyệt còn số dư và chưa có đề nghị được duyệt. Mỗi kỳ chỉ duyệt một đề nghị cho toàn bộ số dư.
2. Điền số chứng từ, nội dung, ngày chứng từ, chủ đầu tư, số hợp đồng và tên gói thầu. Có thể ghi thông tin hóa đơn và liệt kê hồ sơ kèm theo. Ô danh mục lưu nội dung mô tả, không tải tệp lên.
3. Nhập **Thuế GTGT đã bao gồm** và **Trong đó giá trị phát sinh kỳ này** theo chứng từ. Giá trị phát sinh là phần phát sinh riêng của kỳ nằm trong giá trị nghiệm thu. Để trống từng ô nếu chưa tách riêng số liệu, nhập 0 nếu chứng từ thể hiện bằng 0. Mỗi số không được vượt giá trị nghiệm thu. Hai ô này chỉ thuyết minh cơ cấu số tiền, không làm thay đổi số đề nghị.
4. Nhập số tiền thực tế cho từng khoản trừ. Ô trống tính bằng 0. Khi có khoản trừ, điền căn cứ để người duyệt đối chiếu. Hệ thống không tự áp tỷ lệ thuế hoặc tỷ lệ giữ lại.
5. Đối chiếu số đề nghị bằng giá trị nghiệm thu của kỳ trừ số đã trả cho kỳ, thu hồi tạm ứng, giữ lại, khấu trừ khác và thuế khấu trừ. Có thể duyệt đề nghị bằng 0 khi các khoản trừ vừa đủ số dư. Nếu cần trả tiền, ghi từng chứng từ thực chi ở **Thanh toán** sau khi duyệt đề nghị.

## Lưu và duyệt

Người được phân quyền dự toán có thể lập và sửa bản nháp. Dùng số riêng cho từng loại phiếu trong hợp đồng, kể cả khi phiếu trước đã bị từ chối. Ngày chứng từ từ ngày hợp đồng trở đi và không sớm hơn ngày chứng từ thi công hoặc tài chính gần nhất đã duyệt. Nhập số đồng nguyên bằng chữ số, bỏ dấu phân cách hàng nghìn.

Chọn **Lưu bản nháp**. Quản trị dự án mở **Duyệt**, kiểm tra số liệu tại thời điểm duyệt và đánh dấu xác nhận. Nếu có sai lệch, chọn **Từ chối** và nêu lý do. Khi chứng từ khác đã thay đổi số dư, kiểm tra lại ngày, kỳ và giá trị của phiếu trước khi duyệt.

Dùng **Chi tiết** để tra người lập, người quyết định, căn cứ và số dư đã lưu lúc duyệt đề nghị. Nút **Hồ sơ thanh toán** xuất hiện ở đề nghị đã duyệt. Các khoản chi về sau cập nhật số dư hiện tại của hợp đồng và giữ nguyên số liệu đã lưu tại thời điểm duyệt.

## Ví dụ đối chiếu

Giả sử đã tạm ứng 20.000.000 đ. Nhà thầu hoàn trực tiếp 2.000.000 đ. Kỳ nghiệm thu 100.000.000 đ đã được trả trước 10.000.000 đ. Đề nghị kỳ này ghi thu hồi 15.000.000 đ, giữ lại 5.000.000 đ, khấu trừ khác 1.000.000 đ và thuế khấu trừ 2.000.000 đ.

Số đề nghị là **67.000.000 đ**. Khi duyệt, còn 3.000.000 đ tạm ứng chưa thu hồi, 5.000.000 đ còn giữ lại và thực chi ròng là 28.000.000 đ. Sau khi thanh toán đủ 67.000.000 đ và trả thêm 2.000.000 đ tiền giữ lại, thực chi ròng lên 97.000.000 đ và còn giữ lại 3.000.000 đ.

## Xuất hồ sơ đề nghị thanh toán

Chọn **Hồ sơ thanh toán** trên dòng đã duyệt. Dùng nút **Xuất Excel** hoặc **In / Lưu PDF** ngay trong hồ sơ để lấy riêng đề nghị. Hai nút đầu trang Thi công xuất báo cáo toàn hợp đồng.

- Trang đầu ghi số đề nghị bằng số và chữ, khoản đã trả trước cho kỳ này, từng khoản giảm trừ và số liệu hợp đồng lúc duyệt.
- Phụ lục liệt kê khối lượng trước kỳ, trong kỳ, lũy kế của từng công tác trong biên bản và đơn giá. Khối lượng dừng ở biên bản được chọn. Số dư toàn hợp đồng dừng ở lúc duyệt đề nghị, có thể đã bao gồm các biên bản khác. Lần chi hoặc phát sinh sau đó giữ nguyên cả hai mốc.
- Đối chiếu danh mục chứng từ, thông tin hóa đơn và người duyệt. Bản in có chỗ ký cho hai bên. Đính kèm các tệp thực tế theo thỏa thuận dự án trước khi trình ký.

Mẫu nội bộ tham khảo [Nghị định 210/2026/NĐ-CP về hợp đồng xây dựng](https://vanban.chinhphu.vn/?docid=218451&pageid=27160&typegroupid=4) và [nội dung đề nghị thanh toán](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/6/210-ndcp.signed.pdf#page=34). Kiểm tra điều khoản hợp đồng, nguồn vốn, hồ sơ phải nộp và quy định áp dụng cho dự án. Phần mềm chưa tạo biểu mẫu nộp Kho bạc, ký số hay tính nghĩa vụ thuế.

## Giới hạn kiểm soát

- Phần có thể chi theo hợp đồng bằng giá trị hợp đồng sau phát sinh trừ thực chi ròng, số còn giữ lại, khấu trừ khác và thuế khấu trừ. Không dùng trùng hạn mức cho một khoản ứng và khoản thanh toán. Nếu cần, thu hồi tạm ứng trên đề nghị hoặc ghi nhận khoản đã hoàn thực tế trước khi trả tiếp.
- Sau khi có chứng từ tài chính được duyệt, ngày ghi trên phiếu thi công mới cũng phải từ ngày chứng từ đã duyệt gần nhất của cả hai sổ trở đi. Có thể ghi nhiều chứng từ trong cùng ngày. Kiểm tra kỹ ngày và số tiền vì không sửa được phiếu đã duyệt.
- Vào [Dòng tiền](NNI_FORECAST.vi.md) để dự kiến thời điểm chi và [Tài chính dự án](NNI_PORTFOLIO.vi.md) để đối chiếu nhiều hợp đồng.
