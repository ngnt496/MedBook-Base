# Architecture Design — Dynamic Appointment Rescheduling & Waiting List Management (MedBook)

## 1. Tổng quan kiến trúc & Nguyên tắc thiết kế

Tính năng **Dynamic Appointment Rescheduling & Waiting List Management** được thiết kế mở rộng trực tiếp trên kiến trúc hiện có của **MedBook** (PostgreSQL + REST API `/api`), ưu tiên triển khai nhóm **Must** (`US-01`, `US-03`, `US-04`, `US-06`) trước và sẵn sàng mở rộng cho nhóm **Should / Could** (`US-02`, `US-05`, `US-07`, `US-08`).

### Nguyên tắc cốt lõi
* **Giữ nguyên 2 vai trò tương tác (`patient`, `staff`):** Bác sĩ (`doctors`) tiếp tục là dữ liệu danh mục/lịch khám, không có tài khoản đăng nhập riêng; không phát sinh vai trò mới ngoài `patient` và `staff` trong phạm vi phiên bản này.
* **Không khóa cứng slot khi gửi đề xuất nhóm Top N:** Khi gửi đề xuất cho nhóm ứng viên phù hợp, trạng thái slot vẫn giữ ở `available` cho đến khi có người xác nhận hợp lệ đầu tiên (*First-Come, First-Served*).
* **Chốt lịch nguyên tử (Atomic Booking):** Mọi thao tác chốt lịch từ đề xuất đều nằm trong transaction PostgreSQL kết hợp khóa hàng (`FOR UPDATE`) trên `slots` và ràng buộc `one_active_appointment_per_slot` để triệt tiêu race condition.
* **Giữ vị trí chờ khi từ chối hoặc quá hạn:** Nếu bệnh nhân từ chối đề xuất hoặc hết thời hạn phản hồi mà chưa thao tác, yêu cầu chờ vẫn được giữ nguyên (trừ khi bệnh nhân chủ động huỷ hoặc đã có lịch phù hợp khác) để không làm mất quyền lợi ở các slot tiếp theo.
* **Mở rộng dần nhóm nhận đề xuất theo độ gấp:** Số lượng ứng viên nhận đề xuất tăng dần và thời hạn phản hồi rút ngắn dần khi thời điểm khám đến gần (cấu hình qua tham số hệ thống để dễ tinh chỉnh).

---

## 2. Kiến trúc thành phần (High-Level Architecture)

```text
+-----------------------------------------------------------------------+
|                           Client Layer                                |
|  [Patient Portal / App]                  [Medical Staff Workspace]    |
|  - Đăng ký / Xem / Huỷ chờ               - Xem ứng viên phù hợp       |
|  - Xem đề xuất & Chấp nhận / Từ chối     - Gửi/mở rộng & Theo dõi slot|
+-----------------------------------+-----------------------------------+
                                    | HTTPS / REST (/api)
                                    v
+-----------------------------------------------------------------------+
|                       Application / API Layer                         |
|  +-----------------------+  +--------------------+  +--------------+  |
|  | WaitingListController |  | SlotOfferController|  | StaffCoord   |  |
|  | /api/waiting-list     |  | /api/slot-offers   |  | Controller   |  |
|  +-----------+-----------+  +---------+----------+  +-------+------+  |
|              |                        |                     |         |
|  +-----------v------------------------v---------------------v------+  |
|  |                    Domain / Business Services                   |  |
|  | - Matching & Ranking Engine (lọc điều kiện, loại trùng lịch)     |  |
|  | - Batch Offer & Dynamic Scaling Policy (Top N theo độ gấp)      |  |
|  | - Atomic Offer Acceptance Service (transaction + lock + booking)  |  |
|  +-------------------------------+---------------------------------+  |
|                                  |                                    |
|  +-------------------------------v---------------------------------+  |
|  |            Expiration & Batch Expansion Worker (Job)             |  |
|  | - Quét offer quá hạn -> đánh dấu expired -> mở rộng nhóm kế tiếp |  |
|  +-------------------------------+---------------------------------+  |
+-----------------------------------+-----------------------------------+
                                    | SQL / Transaction
                                    v
+-----------------------------------------------------------------------+
|                        PostgreSQL Database                            |
|  Existing (6): users, patients, specializations, doctors, slots,      |
|                appointments                                           |
|  New (2):      waiting_list_entries, slot_offers                      |
+-----------------------------------------------------------------------+
```

---

## 3. Thiết kế cơ sở dữ liệu (PostgreSQL Schema Extension)

Bổ sung **2 bảng mới** liên kết với các bảng hiện hữu (`patients`, `doctors`, `specializations`, `slots`, `appointments`):

### 3.1. Bảng `waiting_list_entries` (Danh sách chờ khám)
Lưu nhu cầu chờ khám có cấu trúc của bệnh nhân.

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `BIGSERIAL` / `UUID` | Primary Key |
| `patient_id` | `BIGINT` / `UUID` | FK -> `patients(id)`, NOT NULL |
| `specialization_id` | `BIGINT` / `UUID` | FK -> `specializations(id)`, NOT NULL |
| `doctor_id` | `BIGINT` / `UUID` | FK -> `doctors(id)`, NULLABLE (nếu chờ theo chuyên khoa) |
| `visit_mode` | `VARCHAR(20)` | NOT NULL (`in_person` \| `online`) |
| `preferred_date_from` | `DATE` | NOT NULL |
| `preferred_date_to` | `DATE` | NOT NULL (`>= preferred_date_from`) |
| `preferred_period` | `VARCHAR(20)` | NULLABLE (`morning` \| `afternoon` \| `evening` \| `any`) |
| `priority_level` | `SMALLINT` | NOT NULL, mặc định `0` (phục vụ xếp hạng theo `Q2`) |
| `status` | `VARCHAR(20)` | NOT NULL (`active` \| `matched` \| `cancelled` \| `expired`) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, mặc định `NOW()` (mốc xét thứ tự chờ) |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, mặc định `NOW()` |

### 3.2. Bảng `slot_offers` (Đề xuất slot cho ứng viên)
Theo dõi từng lần gửi đề xuất slot trống tới bệnh nhân, phục vụ `US-03`, `US-04`, `US-05`, `US-07`, `US-08`.

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `BIGSERIAL` / `UUID` | Primary Key |
| `slot_id` | `BIGINT` / `UUID` | FK -> `slots(id)`, NOT NULL |
| `waiting_list_entry_id` | `BIGINT` / `UUID` | FK -> `waiting_list_entries(id)`, NOT NULL |
| `patient_id` | `BIGINT` / `UUID` | FK -> `patients(id)`, NOT NULL |
| `batch_no` | `INT` | NOT NULL, mặc định `1` (đợt mở rộng đề xuất) |
| `status` | `VARCHAR(20)` | NOT NULL (`pending` \| `accepted` \| `declined` \| `expired` \| `superseded`) |
| `offered_at` | `TIMESTAMPTZ` | NOT NULL, mặc định `NOW()` |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL (tính theo độ gấp tới giờ khám) |
| `responded_at` | `TIMESTAMPTZ` | NULLABLE |
| `created_appointment_id` | `BIGINT` / `UUID` | FK -> `appointments(id)`, NULLABLE |

---

## 4. Luồng xử lý cốt lõi & Xử lý đồng thời (Concurrency)

### 4.1. Luồng phát sinh slot trống $\rightarrow$ Lọc & Xếp hạng ứng viên (`US-06`)
1. Khi một slot chuyển về trạng thái `available` (do huỷ/điều chỉnh lịch), hệ thống tìm các bản ghi `waiting_list_entries` có `status = 'active'` thỏa mãn:
   * Khớp `specialization_id`, `visit_mode`, và nếu có `doctor_id` trên mục chờ thì khớp `doctor_id` của slot.
   * Thời điểm khám của slot nằm trong `[preferred_date_from, preferred_date_to]` (và khớp `preferred_period` nếu có cấu hình).
   * Bệnh nhân **không có** lịch hẹn đang hoạt động (`booked` / `confirmed`) trùng khung giờ với slot đó.
2. Sắp xếp ứng viên theo thứ tự ưu tiên: `priority_level DESC`, `created_at ASC` (đồng bộ `Q2`).
3. Xác định kích thước nhóm `N` và thời hạn phản hồi `T` dựa trên khoảng cách từ `NOW()` tới `slot.start_time` (đồng bộ `Q5`, `Q6`).

### 4.2. Luồng bệnh nhân chấp nhận đề xuất (`US-04` — Chống Race Condition)
Khi bệnh nhân gọi endpoint chấp nhận một `slot_offer`:
1. Mở **DB Transaction** và thực hiện `SELECT ... FROM slots WHERE id = :slot_id FOR UPDATE` để khóa hàng slot đó trong phạm vi transaction.
2. Kiểm tra điều kiện hợp lệ:
   * `slot_offer.status = 'pending'` và `slot_offer.expires_at > NOW()`.
   * `waiting_list_entries.status = 'active'`.
   * `slots.status = 'available'`.
   * Bệnh nhân không có lịch hẹn hoạt động trùng giờ với slot này.
3. Nếu hợp lệ:
   * Tạo bản ghi mới trong `appointments` (tôn trọng ràng buộc `one_active_appointment_per_slot` của DB).
   * Cập nhật `slots.status = 'booked'`.
   * Cập nhật `slot_offers.status = 'accepted'`, `responded_at = NOW()`, `created_appointment_id = :appt_id`.
   * Cập nhật `waiting_list_entries.status = 'matched'`.
   * Cập nhật các `slot_offers` `pending` khác cùng `slot_id` sang `superseded` (không làm ảnh hưởng `waiting_list_entries` của các bệnh nhân khác).
4. Commit transaction. Nếu bất kỳ bước kiểm tra nào thất bại (ví dụ slot đã bị người khác chốt trước hoặc đã quá hạn), rollback/trả mã lỗi nghiệp vụ rõ ràng để bệnh nhân giữ nguyên vị trí chờ.

### 4.3. Luồng từ chối & Quá hạn phản hồi
* **Từ chối (`US-05`):** Đổi `slot_offer.status = 'declined'`, `responded_at = NOW()`; giữ nguyên `waiting_list_entries.status = 'active'` và giữ `slots.status = 'available'`.
* **Quá hạn (`Timeout`):** Background job định kỳ quét các `slot_offers` có `status = 'pending'` và `expires_at <= NOW()`, chuyển sang `expired`, giữ nguyên `waiting_list_entries.status = 'active'`, và nếu slot vẫn `available` thì kích hoạt mở rộng nhóm ứng viên kế tiếp.

---

## 5. Danh sách REST API đề xuất (`/api`)

| Method | Endpoint | Vai trò | Mục đích |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/waiting-list` | `patient` | Tạo yêu cầu chờ khám mới (`US-01`). |
| `GET` | `/api/waiting-list/me` | `patient` | Xem danh sách yêu cầu chờ khám của bản thân (`US-02`). |
| `DELETE` | `/api/waiting-list/{id}` | `patient` | Huỷ một yêu cầu chờ khám đang hoạt động (`US-02`). |
| `GET` | `/api/slot-offers/me` | `patient` | Xem các đề xuất slot đang chờ phản hồi của bệnh nhân (`US-03`). |
| `POST` | `/api/slot-offers/{id}/accept` | `patient` | Chấp nhận đề xuất slot và chốt lịch nguyên tử (`US-04`). |
| `POST` | `/api/slot-offers/{id}/decline` | `patient` | Từ chối đề xuất slot nhưng giữ vị trí chờ (`US-05`). |
| `GET` | `/api/staff/slots/{slotId}/candidates` | `staff` | Xem danh sách chờ và ứng viên phù hợp đã lọc/xếp hạng cho slot trống (`US-06`). |
| `POST` | `/api/staff/slots/{slotId}/offers` | `staff` | Gửi hoặc mở rộng đề xuất slot cho nhóm ứng viên / hỗ trợ đặt trực tiếp (`US-07`). |
| `GET` | `/api/staff/slot-offers/overview` | `staff` | Theo dõi trạng thái xử lý của các slot trống phát sinh (`US-08`). |

---

## 6. Các điểm cần lưu ý

1. **Tham số cấu hình (`Q1`, `Q2`, `Q5`, `Q6`):** Đưa ngưỡng số mục chờ tối đa/bệnh nhân, trọng số ưu tiên, các mốc thời gian tới giờ khám để tăng số lượng người nhận đề xuất và thời gian `expires_at` vào file config/biến môi trường thay vì hardcode rải rác.
2. **Xử lý lịch hẹn cũ (`R-05`):** Xác nhận quy tắc khi bệnh nhân đang có lịch hẹn khác mà nhận slot đề xuất mới (giữ lịch cũ nếu không trùng giờ, yêu cầu đổi lịch thay thế, hay chặn).
3. **Trạng thái lịch hẹn sau khi nhận đề xuất (`Q4`):** Xác nhận bản ghi tạo trong `appointments` khi bệnh nhân chấp nhận đề xuất khởi tạo ở `booked` hay `confirmed` theo chuẩn trạng thái hiện hành của MedBook.
4. **Phạm vi triển khai theo giai đoạn:** Ưu tiên hoàn thiện trước nhóm **Must** (`POST /api/waiting-list`, `GET /api/slot-offers/me`, `POST /api/slot-offers/{id}/accept`, `GET /api/staff/slots/{slotId}/candidates`), sau đó nối tiếp nhóm **Should / Could**.

---

## 7. Trạng thái triển khai thực tế (Implementation Notes)

Đã triển khai phần lõi **Waiting List & Slot Offers** với các thành phần:
- **Database Migration (`src/db/migrate.js`):** Bổ sung bảng `waiting_list_entries` và `slot_offers`.
- **Cấu hình (`src/config/waitingListConfig.js`):**
  - `MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT` (mặc định `2`)
  - `WAITLIST_DEFAULT_BATCH_SIZE` (mặc định `3`)
  - `WAITLIST_DEFAULT_OFFER_TTL_MINUTES` (mặc định `60`)
  - Chính sách mở rộng động theo thời gian còn lại tới giờ khám (`<= 4h`: Top 5 / 15 phút; `<= 24h`: Top 4 / 30 phút).
- **Repositories & Services:** `src/repositories/waitingListRepository.js`, `src/repositories/slotOfferRepository.js`, `src/services/waitingListService.js`.
- **REST API (`src/routes/waitingList.routes.js`):** Đầy đủ các endpoint cho `patient` (`/api/waiting-list`, `/api/waiting-list/me`, `/api/waiting-list/:id`, `/api/slot-offers/me`, `/api/slot-offers/:id/accept`, `/api/slot-offers/:id/decline`) và `staff` (`/api/staff/slots/:slotId/candidates`, `/api/staff/slots/:slotId/offers`, `/api/staff/slot-offers/overview`).
- **Tests:** `tests/waiting-list.test.js`.