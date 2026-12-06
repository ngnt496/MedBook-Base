# Acceptance Criteria

## 1. User Story ID: `US-01` — Bệnh nhân đăng ký vào danh sách chờ

**User Story:**  
**Là** Bệnh nhân,  
**Tôi muốn** đăng ký vào danh sách chờ theo bác sĩ/chuyên khoa, khoảng thời gian mong muốn và hình thức khám (`in_person` hoặc `online`),  
**Để** có cơ hội được khám sớm hơn khi phát sinh khung giờ trống phù hợp mà không phải tự kiểm tra lại hệ thống liên tục.

| AC ID | Loại tình huống | Given | When | Then |
| :--- | :--- | :--- | :--- | :--- |
| **AC-01** | Happy Path | Bệnh nhân đã đăng nhập (`role = patient`), chưa đạt giới hạn số mục chờ hoạt động và chọn bác sĩ/chuyên khoa, khoảng thời gian mong muốn, hình thức khám (`in_person` hoặc `online`) hợp lệ. | Bệnh nhân gửi yêu cầu đăng ký vào danh sách chờ. | Hệ thống tạo bản ghi chờ khám ở trạng thái đang hoạt động, hiển thị trong danh sách chờ của bệnh nhân và đưa vào tập ứng viên xét đề xuất khi có slot trống phù hợp. |
| **AC-02** | Alternative | Bệnh nhân chỉ chọn chuyên khoa, khoảng thời gian mong muốn và hình thức khám mà không chỉ định đích danh một bác sĩ cụ thể. | Bệnh nhân gửi yêu cầu đăng ký vào danh sách chờ. | Hệ thống ghi nhận yêu cầu chờ theo chuyên khoa và tiêu chí đã chọn để khớp với bất kỳ bác sĩ nào thuộc chuyên khoa đó khi phát sinh slot trống *(Open Question Q1: xác nhận cho phép chờ theo chuyên khoa không gắn bác sĩ)*. |
| **AC-03** | Exception (Invalid Data) | Bệnh nhân để trống trường bắt buộc (chuyên khoa/bác sĩ, ngày/khoảng thời gian mong muốn hoặc hình thức khám không hợp lệ) hoặc chọn thời gian trong quá khứ. | Bệnh nhân nhấn gửi yêu cầu đăng ký danh sách chờ. | Hệ thống từ chối lưu yêu cầu, hiển thị thông báo lỗi dữ liệu không hợp lệ cụ thể theo từng trường và không tạo bản ghi mới. |
| **AC-04** | Exception (Conflict / Limit) | Bệnh nhân đã có lịch hẹn (`booked`/`confirmed`) trùng khung thời gian hoặc đã đạt số lượng mục chờ hoạt động tối đa cho phép. | Bệnh nhân gửi thêm yêu cầu đăng ký vào danh sách chờ. | Hệ thống từ chối tạo yêu cầu mới và thông báo rõ lý do trùng lịch hoặc vượt giới hạn mục chờ *(Open Question Q1: chốt giới hạn tối đa 1–2 mục chờ hoạt động/bệnh nhân)*. |

---

## 2. User Story ID: `US-06` — Nhân viên xem danh sách ứng viên phù hợp khi phát sinh slot trống

**User Story:**  
**Là** Nhân viên y tế,  
**Tôi muốn** xem danh sách chờ khám và danh sách ứng viên phù hợp được hệ thống lọc/xếp hạng tự động mỗi khi phát sinh slot trống,  
**Để** không phải rà soát và so sánh thủ công từng bệnh nhân như trước.

| AC ID | Loại tình huống | Given | When | Then |
| :--- | :--- | :--- | :--- | :--- |
| **AC-01** | Happy Path | Nhân viên đã đăng nhập (`role = staff`), hệ thống vừa phát sinh một slot ở trạng thái `available` (do huỷ lịch hoặc điều chỉnh lịch) và có các bệnh nhân đang chờ khớp bác sĩ/chuyên khoa, thời gian, hình thức khám và không bị trùng giờ khám. | Nhân viên mở màn hình điều phối của slot trống đó. | Hệ thống hiển thị danh sách ứng viên phù hợp đã được lọc và sắp xếp theo thứ tự ưu tiên (mức ưu tiên nếu có, sau đó theo thời điểm đăng ký chờ sớm hơn) kèm thông tin liên hệ của bệnh nhân *(Open Question Q2: xác nhận tiêu chí ưu tiên đầy đủ)*. |
| **AC-02** | Alternative | Có một bệnh nhân đang trong danh sách chờ khớp chuyên khoa/bác sĩ nhưng đã có một lịch hẹn khác (`booked`/`confirmed`) trùng với khung giờ của slot vừa trống. | Hệ thống thực hiện lọc danh sách ứng viên phù hợp cho slot trống đó. | Bệnh nhân bị trùng giờ tự động bị loại khỏi danh sách đề xuất của slot này (đảm bảo Business Rule không đặt hai lịch trùng giờ) nhưng vẫn giữ nguyên yêu cầu chờ cho các slot khác. |
| **AC-03** | Exception (Empty Result) | Phát sinh một slot ở trạng thái `available` nhưng không có bệnh nhân nào trong danh sách chờ thỏa mãn điều kiện khớp và không trùng giờ. | Nhân viên xem danh sách ứng viên phù hợp cho slot trống đó. | Hệ thống hiển thị trạng thái chưa có ứng viên phù hợp trong danh sách chờ và giữ nguyên slot ở trạng thái `available` để đặt lịch thông thường. |
| **AC-04** | Exception (Slot Unavailable) | Slot được chọn để xem ứng viên vừa được bệnh nhân khác đặt (`status = booked`) hoặc đã bị đánh dấu bận trước khi nhân viên thao tác điều phối. | Nhân viên truy cập hoặc làm mới danh sách ứng viên của slot đó. | Hệ thống thông báo slot không còn khả dụng (`available`) và không cho phép gửi đề xuất cho slot này. |

---

## 3. User Story ID: `US-04` — Bệnh nhân phản hồi đề xuất và chốt lịch hẹn

**User Story:**  
**Là** Bệnh nhân,  
**Tôi muốn** chấp nhận một khung giờ khám được đề xuất (trong thời hạn phản hồi cho phép) để hệ thống ghi nhận lịch hẹn cho tôi,  
**Để** chốt được lịch khám phù hợp ngay lập tức mà không cần chờ nhân viên gọi điện thủ công.

*(Ghi chú: Theo `Q5`, slot không bị khóa cứng trong lúc gửi đề xuất cho nhóm Top N ứng viên; ai chấp nhận hợp lệ trước sẽ được chốt lịch.)*

| AC ID | Loại tình huống | Given | When | Then |
| :--- | :--- | :--- | :--- | :--- |
| **AC-01** | Happy Path | Bệnh nhân nhận được một đề xuất khung giờ khám đang ở trạng thái chờ phản hồi (chưa hết hạn), slot vẫn đang ở trạng thái `available` và bệnh nhân chưa có lịch hẹn trùng giờ. | Bệnh nhân chọn **Chấp nhận** đề xuất khung giờ khám. | Hệ thống tạo bản ghi `appointments` với trạng thái `booked` (tuân thủ `one_active_appointment_per_slot`), cập nhật `slots.status` sang `booked`, đóng yêu cầu chờ tương ứng của bệnh nhân và vô hiệu hóa đề xuất của các ứng viên khác cho slot này *(Open Question Q4: xác nhận trạng thái khởi tạo sau nhận đề xuất là `booked` chờ staff xác nhận hay `confirmed` trực tiếp)*. |
| **AC-02** | Alternative (Patient Declines) | Bệnh nhân nhận được một đề xuất khung giờ khám đang còn hiệu lực và không muốn nhận khung giờ này. | Bệnh nhân chọn **Từ chối** đề xuất khung giờ khám. | Hệ thống đóng đề xuất của riêng bệnh nhân này, **giữ nguyên vị trí của bệnh nhân trong danh sách chờ** cho các slot phù hợp tiếp theo, và giữ nguyên slot ở trạng thái `available` cho các ứng viên khác hoặc đợt đề xuất kế tiếp *(Open Question Q5)*. |
| **AC-03** | Timeout (No Response) | Bệnh nhân đã nhận đề xuất khung giờ khám nhưng không thực hiện thao tác chấp nhận hoặc từ chối cho đến khi hết thời hạn phản hồi quy định. | Hệ thống kiểm tra hết thời hạn phản hồi của đề xuất. | Đề xuất của bệnh nhân chuyển sang trạng thái hết hạn (`expired`), bệnh nhân giữ nguyên vị trí trong danh sách chờ, và nếu slot vẫn `available` thì hệ thống mở rộng đề xuất cho nhóm ứng viên kế tiếp theo thời gian còn lại tới giờ khám *(Open Question Q5, Q6: xác nhận ngưỡng thời gian timeout và số lượng mở rộng)*. |
| **AC-04** | Conflict (Slot No Longer Available) | Đề xuất của bệnh nhân vẫn trong thời hạn phản hồi nhưng một bệnh nhân khác (trong cùng nhóm nhận đề xuất hoặc đặt trực tiếp) vừa chốt thành công slot đó trước (`slots.status = booked`). | Bệnh nhân bấm **Chấp nhận** đề xuất khung giờ khám. | Hệ thống từ chối tạo lịch hẹn (tránh xung đột slot), thông báo khung giờ đã có người nhận trước, đóng đề xuất hiện tại và giữ nguyên yêu cầu chờ của bệnh nhân cho các slot trống sau. |
| **AC-05** | Exception (Schedule Conflict / Invalid State) | Tại thời điểm phản hồi, bệnh nhân đã có một lịch hẹn khác trùng với khung giờ được đề xuất hoặc yêu cầu chờ của bệnh nhân đã bị huỷ trước đó. | Bệnh nhân bấm **Chấp nhận** đề xuất khung giờ khám. | Hệ thống chặn thao tác nhận lịch, hiển thị thông báo lý do không hợp lệ (trùng lịch hẹn hiện có hoặc yêu cầu chờ không còn hiệu lực) và không làm thay đổi trạng thái của slot. |