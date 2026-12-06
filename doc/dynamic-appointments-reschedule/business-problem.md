# Business Problem Canvas

## 1. Business Problem
Khi có sự thay đổi, hủy lịch khám, xuất hiện khung giờ khám trống, nhưng việc rà soát danh sách chờ, so sánh và liên hệ từng bệnh nhân để xử lí phản hồi hoàn toàn do nhân viên làm thủ công

## 2. Pain points
- Bệnh nhân: Phải chờ đợi dù có giờ khám đang trống
- Nhân viên y tế: Khối lượng công việc lớn, dễ gây ra sai sót khi điều phối
- Hệ thống: Khung giờ khám bị bỏ trống, chất lượng dịch vụ không ổn định trong giờ cao điểm

## 3. Business Goals
Mục tiêu nghiệp vụ:
- Tự động xác định bệnh nhân phù hợp
- Đề xuất khung giờ khám phù hợp
- Giảm thời gian điều phối
- Tăng tỷ lệ sử dụng slots

## 4. Stakeholders
- **Bệnh nhân**: Người có nhu cầu khám và nhận lịch
- **Nhân viên y tế**: Người điều phối và xác nhận lịch khám

## 5. Expected Value
Giá trị mà chức năng mới mang lại:
- Giảm lãng phí thời gian khám bỏ trống, tối ưu công suất phục vụ
- Giảm tải thao tác thủ công, tránh sai sót
- Rút ngắn thời gian chờ đợi của bệnh nhân

## 6. Scope
**In Scope**: Quản lý danh sách chờ và hỗ trợ điều phối/ đề xuất lịch khám động khi có thay đổi
**Out of Scope**:
- Tự động chốt lịch khi chưa xác nhận
- Tích hợp các kênh liên lạc ngoài hệ thống

## 7. Constraints
Ràng buộc cần tuân thủ:
1. Một lịch khám chỉ thuộc 1 bác sĩ 
2. Một bệnh nhân không được đặt hai lịch trùng giờ 
3. Một slot tối đa một bệnh nhân 
4. Lịch đã xác nhận phải thông báo cho bác sĩ 
5. Nhân viên có thể đổi lịch 
6. Bệnh nhân chỉ có thể huỷ lịch 
7. Chỉ đặt được slot đang ở trạng thái "available"; slot đã đặt sẽ bị từ chối (lỗi 409) 
8. Đặt lịch thành công: appointment = "booked", slot chuyển sang "booked". Huỷ lịch: appointment = "cancelled", slot trở lại "available" 
9. Bệnh nhân chỉ được huỷ lịch của chính mình; nhân viên được huỷ lịch của bất kỳ bệnh nhân nào 
10. Chỉ nhân viên mới xác nhận lịch (booked → confirmed); không thao tác trên lịch đã "cancelled" (trạng thái cuối) 
11. Không mở lại (available) slot đang còn lịch hẹn hoạt động; muốn giải phóng slot phải huỷ lịch 
12. Hệ thống chỉ có 2 vai trò: bệnh nhân (patient) và nhân viên (staff); bác sĩ là dữ liệu, không đăng nhập
13. Tương thích với cấu trúc PostgreSQL và hệ thống `api` hiện tại

## 8. Success Criteria
- Tăng tỷ lệ lấp đầy slot trống so với quy trình thủ công; 
- Giảm thời gian điều phối slot trống;
- Giảm tỷ lệ xử lý thủ công/sai sót; 
- Cải thiện phản hồi của bệnh nhân và không vi phạm Business Rules