# NNI-CDE · BIM 5D từ báo giá đến quyết toán

Mở **BIM 5D** trên thanh bên của dự án. Người quản trị dự án dùng **Phân quyền** để giao việc cho người phụ trách dự toán. Giá, định mức, lịch sử và hồ sơ chi phí thuộc từng dự án. Quyền xem BOQ của một mô hình không tự cấp quyền xem báo giá.

## Chọn việc cần làm

| Mục | Cách dùng |
| --- | --- |
| [Giá đầu vào và Báo giá](NNI_ESTIMATE.vi.md) | Nhập PDF, XLS, XLSX, kiểm tra giá và lưu. Tệp gốc nằm trong **Dự toán → Báo giá**. |
| [So sánh giá](NNI_SUPPLIERS.vi.md) | Đối chiếu giá đến hiện trường, xem các tháng có dữ liệu, chọn nguồn thay thế và kiểm tra tác động lên từng công tác. |
| [Định mức](NNI_NORMS.vi.md) | Nhập từ công tác có sẵn hoặc tự lập định mức Xây dựng và Cơ điện. Thư viện ban đầu trống. Ghi rõ nguồn và điều kiện áp dụng. |
| Đơn giá chi tiết | Lập công tác, khối lượng và hao phí theo hạng mục. Có thể dùng bản sao từ thư viện. |
| Tổng hợp vật tư | Kiểm tra tổng lượng tài nguyên và giá hiện trường. |
| Dự toán hạng mục | Kiểm tra chi phí trực tiếp, hệ số và thuế. Dùng [Excel có công thức](NNI_LINKED_EXCEL.vi.md) để thử phương án ngoài phần mềm. |
| Hồ sơ chi phí | Lưu số liệu tại thời điểm lập, so sánh với hồ sơ trước, xuất Excel hoặc in từng hồ sơ. |
| [Mua sắm & kho](NNI_SUPPLY.vi.md) | Đối chiếu nhu cầu, mua hàng, tồn kho, cấp phát theo vị trí và chi trả nhà cung cấp. |
| [Tài chính dự án](NNI_PORTFOLIO.vi.md) | Đối chiếu ngân sách và số dư nhiều hợp đồng, tổng hợp theo nhà thầu. |
| [Thi công](NNI_EXECUTION.vi.md) | Theo dõi hợp đồng đã chốt, phát sinh, nghiệm thu, thanh toán, ngân sách và đối chiếu 4D–5D. |
| [Khối lượng IFC](NNI_BOQ.vi.md) | Chọn **Đơn giá và ánh xạ IFC → Lấy từ dự toán → Gợi ý mã theo cấu kiện Revit / IFC**. Kiểm tra đơn vị và xác nhận mã cho từng GlobalId trước khi lưu. Cần IFC đã lập chỉ mục. |

## Tính giá ca máy

1. Trong **Giá đầu vào**, bấm **+ Thêm giá** hoặc **Chi tiết**. Chọn nhóm máy, nhập mã, tên, nguồn và ngày áp dụng. Có thể dùng trực tiếp giá theo báo giá.
2. Chọn **Tính giá ca máy** để tính đơn giá theo ca. Nhập nguyên giá, số ca mỗi năm, ngưỡng thu hồi, tỷ lệ thu hồi và các tỷ lệ chi phí năm. Tỷ lệ 10% nhập là 10. Khi nguyên giá đạt hoặc vượt ngưỡng, giá trị thu hồi chỉ làm giảm phần tính khấu hao.
3. Điền mức tiêu hao, giá nhiên liệu, hệ số, số thợ và lương mỗi thợ trong một ca. Ví dụ, hệ số 1,03 bao gồm phụ phí 3%. Kiểm tra giá và cước rồi chọn **Lưu giá**. Giá lưu sẽ cập nhật các công tác đang dùng dòng đó.

| Khoản trong một ca | Cách tính |
| --- | --- |
| Khấu hao | (Nguyên giá − giá trị thu hồi áp dụng) × tỷ lệ khấu hao năm / số ca năm |
| Sửa chữa, chi phí khác | Nguyên giá × tổng hai tỷ lệ năm / số ca năm |
| Nhiên liệu | Tiêu hao × giá nhiên liệu × hệ số |
| Vận hành | Số thợ × tiền công mỗi thợ trong một ca |

Cộng các khoản trước khi làm tròn đến đồng. Cước được cộng riêng. Một bộ thông số có một loại nhiên liệu và một mức lương. Nếu có nhiều loại, kiểm tra bảng tính của đơn vị lập giá trước khi nhập giá tổng hợp.

Với Excel tương thích, phần mềm đối chiếu liên kết từ **Giá tháng** sang **Máy**, đọc các thông số và tính lại. Chỉ dòng khớp với giá đã lưu mới có nhãn **Công thức**. Nếu thiếu thông số hoặc không khớp, hãy kiểm tra giá tĩnh và tệp nguồn. Chỉnh giá, đơn vị hoặc nhóm trên dòng xem trước có thể gỡ liên kết công thức. Khi bỏ chọn cách tính trong **Chi tiết**, giá hiện có trở thành giá nhập trực tiếp.

## Lập và chốt hồ sơ

1. Đảm bảo tất cả hạng mục có công tác, khối lượng và giá đầy đủ. Chọn **Hồ sơ chi phí → Lập dự toán từ bảng hiện tại**. Điền tên, ngày, đối tác và ghi chú. Máy chủ lấy số liệu từ đúng phiên bản đang xem. Nếu có cập nhật đồng thời, dùng **Làm mới**, kiểm tra lại rồi tạo hồ sơ.
2. Hồ sơ dự toán lưu khối lượng, đơn giá trực tiếp và hệ số hạng mục riêng. Để đổi số liệu gốc, cập nhật bảng dự toán rồi tạo hồ sơ mới. Bản nháp cho phép sửa thông tin mô tả.
3. Quản trị dự án đối chiếu số liệu, chọn **Chốt hồ sơ** và xác nhận khóa. Hồ sơ đã chốt không sửa được. Từ hồ sơ này chọn **Lập hồ sơ** cho bước tiếp theo. Trình tự là **Dự toán → Dự thầu → Hợp đồng → Quyết toán**. Có thể tạo nhiều phương án dự thầu từ một dự toán đã chốt.
4. Từ bước dự thầu, bấm **Sửa hồ sơ** để cập nhật khối lượng, đơn giá hoặc khoản điều chỉnh sau thuế. Nhập điều chỉnh bằng đồng nguyên, số âm để giảm trừ. Phải ghi căn cứ nếu khác 0. Khoản điều chỉnh được kế thừa từ hồ sơ trước, kiểm tra để tránh nhập trùng. Tổng sau điều chỉnh phải không âm.
5. Đối chiếu **Chênh so với hồ sơ trước** và **Chi tiết chi phí**. Các nút **Xuất Excel** và **In / Lưu PDF** trong hồ sơ dùng số liệu hồ sơ đang chọn. Nút **Excel có công thức** ở các mục dự toán dùng bảng đang làm.

Ví dụ minh họa, hai công tác cùng mã có thể thuộc hai hạng mục khác nhau. Khi sửa giá, đối chiếu cả tên hạng mục và đơn vị. Thay nhà cung cấp chỉ cập nhật các dòng đã chọn trong bảng dự toán, không sửa hồ sơ đã lưu hoặc đơn giá đã chuyển sang IFC.

Hồ sơ theo dõi giá trị trong phạm vi các dòng của dự toán gốc. Để bổ sung công tác mới hoặc thay hệ số, cần lập phương án dự toán mới. Chốt lưu người thực hiện và thời điểm trong ứng dụng. Vào [Thi công](NNI_EXECUTION.vi.md) để ghi nhận phát sinh, nghiệm thu và thanh toán theo đợt. Chức năng chốt chưa bao gồm ký số.

## Nâng cấp nội bộ

Sao lưu dữ liệu và kho tệp trước khi cập nhật máy chủ. Bản nâng cấp `0096_cost_control` tạo bảng lịch sử giá và hồ sơ theo dự án, đồng thời ghi giá ban đầu từ các dòng giá hiện có. Lịch sử trước thời điểm nâng cấp chỉ có các giá đã lưu trong dự toán tại thời điểm đó. Không tự tạo lại các lần sửa đã mất. Chạy thử trên bản sao trước khi áp dụng cho dự án đang vận hành.
