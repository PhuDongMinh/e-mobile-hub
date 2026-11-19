# Swagger & API Test Playbook (Post-Seed Scenarios)

Tài liệu tham chiếu nhanh các đối tượng đã seed trong PostgreSQL (`npm run db:seed --workspace=server`) để copy-paste chạy test thủ công trên Swagger UI (`/api/docs`) mà không cần dò ID trong database.

---

## 1. Tài khoản Đăng nhập & Lấy JWT

Khởi chạy server (`npm run dev --workspace=server`) và mở Swagger UI tại `/api/docs`.

### Cách nhanh nhất (Demo Login)
Gọi `POST /api/v1/auth/demo-login` với `{ "role": "<ROLE>" }`:
- `STUDENT` -> `user-student-1` (`student@hcmut.edu.vn`)
- `HUB_OPERATOR` -> `user-hub-operator-1` (`hub@demo.com`, `managedHubId: "hub-1"`)
- `SYSTEM_OPERATOR` -> `user-system-operator-1` (`sys@demo.com`)
- `MAINTENANCE_STAFF` -> `user-maintenance-1` (`maint@demo.com`)

### Đăng nhập bằng Email / Password (`POST /api/v1/auth/login`)
| User ID | Email | Password | Role / Hub | Mục đích test |
| :--- | :--- | :--- | :--- | :--- |
| `user-student-1` | `student@hcmut.edu.vn` | `StudentPassword123!` | `STUDENT` (`2011001`) | Chủ sở hữu các booking mẫu `PK-SEED01`, `PK-SEED02`, `PK-SEED03` |
| `user-student-2` | `student2@hcmut.edu.vn` | `StudentPassword123!` | `STUDENT` (`2011002`) | Test chặn quyền (`403`) khi động vào booking của `user-student-1` |
| `user-student-noshow` | `noshow@hcmut.edu.vn` | `StudentPassword123!` | `STUDENT` (`2011999`, đang bị `blockedUntil > now`) | Test `403 USER_BLOCKED_NO_SHOW` khi đặt chỗ mới |
| `user-hub-operator-1` | `hub@demo.com` | `StaffPassword123!` | `HUB_OPERATOR` (`hub-1`) | Quản lý queue sạc đội xe (`UI-14`) & fault tại `hub-1` (`403` nếu thao tác ở `hub-2`/`hub-3`) |
| `user-system-operator-1` | `sys@demo.com` | `StaffPassword123!` | `SYSTEM_OPERATOR` | Toàn quyền tạo staff (`POST /api/v1/users/staff`), policy & thao tác mọi Hub |
| `user-maintenance-1` | `maint@demo.com` | `StaffPassword123!` | `MAINTENANCE_STAFF` | Bảo trì thiết bị |

> Sau khi lấy `token`, bấm **Authorize** trên Swagger UI và dán giá trị JWT (Bearer).

---

## 2. Bản đồ ID Hạ tầng (Hubs, Slots, Chargers, Fleet Vehicles)

### Hub 1 (`hub-1` — Ly Thuong Kiet)
| ParkingSpace ID | `slotNumber` | `allocationType` | `status` | Gắn trụ sạc (`chargingPointId` / `code` / `maxPowerKw`) | Ghi chú test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `parking-1` | `P-01` | `PRIVATE_ONLY` | `AVAILABLE` | — | Có `PK-SEED01` (vừa bắt đầu tại thời điểm seed) |
| `parking-2` | `P-02` | `FLEXIBLE` | `AVAILABLE` | — | Slot trống |
| `parking-3` | `P-03` | `SHARED_ONLY` | `AVAILABLE` | — | Chỉ dành cho xe hệ thống (`HUB_VEHICLE`) |
| `parking-4` | `P-04` | `SHARED_ONLY` | `OCCUPIED` | — | Xe hệ thống |
| `parking-5` | `P-05` | `PRIVATE_ONLY` | `OCCUPIED` | — | Đang có xe đỗ |
| `parking-11` | `P-06` | `FLEXIBLE` | `AVAILABLE` | — | Slot trống mở rộng cho cả xe cá nhân & đội xe |
| `parking-s1` | `P-S01` | `SHARED_ONLY` | `OCCUPIED` | — | Đang chứa `vehicle-1` (`EB-2041`) |
| `parking-cp-1` | `P-E01` | `PRIVATE_ONLY` | `AVAILABLE` | `charging-1` / `CP-01` (`7kW`, `OPERATIONAL`) | Chuyên cho xe cá nhân có sạc |
| `parking-cp-2` | `P-E02` | `FLEXIBLE` | `AVAILABLE` | `charging-2` / `CP-02` (`7kW`, `OPERATIONAL`) | Hỗ trợ cả cá nhân & fleet queue (`UI-14`) |

### Hub 2 (`hub-2` — Di An Campus)
| ParkingSpace ID | `slotNumber` | `allocationType` | `status` | Gắn trụ sạc (`chargingPointId` / `code` / `maxPowerKw`) | Ghi chú test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `parking-6` | `P-B01` | `PRIVATE_ONLY` | `AVAILABLE` | — | Slot trống (sạch, không còn xe fleet đè lên) |
| `parking-7` | `P-B02` | `FLEXIBLE` | `AVAILABLE` | — | Có `PK-SEED02` (`now + 24h`) |
| `parking-8` | `P-B03` | `SHARED_ONLY` | `OCCUPIED` | — | Đang chứa `vehicle-3` (`ES-1138`) |
| `parking-12` | `P-B04` | `FLEXIBLE` | `OCCUPIED` | — | Đang chứa session `PS-SEED03` (`PK-SEED03`, `PARKED`) |
| `parking-13` | `P-B05` | `PRIVATE_ONLY` | `AVAILABLE` | — | Slot trống |
| `parking-cp-3` | `P-BE01` | `FLEXIBLE` | `AVAILABLE` | `charging-3` / `CP-B01` (`22kW`, `OPERATIONAL`) | Trụ sạc nhanh đang hoạt động |
| `parking-cp-4` | `P-BE02` | `PRIVATE_ONLY` | `AVAILABLE` | `charging-4` / `CP-B02` (`22kW`, `MAINTENANCE`) | Test case trụ đang bảo trì |
| `parking-cp-6` | `P-BE03` | `FLEXIBLE` | `AVAILABLE` | `charging-6` / `CP-B03` (`22kW`, `OPERATIONAL`) | Trụ sạc nhanh dự phòng #2 tại `hub-2` |

### Hub 3 (`hub-3` — Bach Khoa Metro Gate)
| ParkingSpace ID | `slotNumber` | `allocationType` | `status` | Gắn trụ sạc (`chargingPointId` / `code` / `maxPowerKw`) | Ghi chú test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `parking-9` | `P-C01` | `FLEXIBLE` | `AVAILABLE` | — | Slot trống; test fault reallocation -> `parking-10` |
| `parking-10` | `P-C02` | `PRIVATE_ONLY` | `AVAILABLE` | — | Slot trống dự phòng |
| `parking-s3` | `P-C03` | `SHARED_ONLY` | `OCCUPIED` | — | Đang chứa `vehicle-4` (`EB-3019`, `MAINTENANCE`) |
| `parking-14` | `P-C04` | `FLEXIBLE` | `AVAILABLE` | — | Slot trống |
| `parking-cp-5` | `P-CE01` | `FLEXIBLE` | `AVAILABLE` | `charging-5` / `CP-C01` (`11kW`, `OPERATIONAL`) | Trụ sạc hoạt động tại `hub-3` |

### Fleet Vehicles (`HUB_VEHICLE` dùng cho `UI-14`)
- `vehicle-5` (`EB-2045`, `hub-1`, `AVAILABLE`, SoC `68%`, `currentParkingSpaceId: null`)
- `vehicle-6` (`EM-1088`, `hub-1`, `AVAILABLE`, SoC `84%`)
- `vehicle-7` (`ES-1142`, `hub-1`, `AVAILABLE`, SoC `60%`)
- `vehicle-8` (`EB-2099`, `hub-2`, `AVAILABLE`, SoC `88%`)
- `vehicle-9` (`EM-1095`, `hub-2`, `AVAILABLE`, SoC `73%`)

---

## 3. Kịch bản Test Nhanh trên Swagger

> **Lưu ý Timezone (BE Rule mới):** Tất cả timestamp truyền vào `startTime`, `endTime`, `parkingStartTime`, `parkingEndTime`, `chargingStartTime`, `chargingEndTime` **bắt buộc** có timezone offset (`Z` hoặc `+07:00`, ví dụ `"2026-11-18T14:00:00+07:00"`). Chuỗi thiếu offset (`"2026-11-18T14:00:00"`) hoặc ngày không hợp lệ (`"2026-02-30T10:00:00+07:00"`) sẽ bị trả `400`.

### Kịch bản 1: Auth Register -> Booking thật vào Postgres -> Users Profile
1. `POST /api/v1/auth/register`: Đăng ký sinh viên mới (ví dụ `email: "test.sv@hcmut.edu.vn"`, `studentId: "2119999"`, `password: "StudentPassword123!"`, `fullName: "Test SV"`). Lưu lại JWT vừa nhận (hoặc đăng nhập lại qua `POST /api/v1/auth/login`).
2. `GET /api/v1/auth/me`: Kiểm tra user mới trả về từ PostgreSQL.
3. Authorize bằng JWT của sinh viên mới -> gọi `POST /api/v1/parking/reservations` trên `hubId: "hub-1"`, `slotId: "parking-11"`, `startTime`/`endTime` hợp lệ -> kiểm tra FK `user_id` xuống PostgreSQL trả `201 Created`.
4. Authorize bằng `SYSTEM_OPERATOR` (`sys@demo.com`) -> gọi `POST /api/v1/users/staff` tạo `HUB_OPERATOR` với `managedHubId: "hub-1"` (`201`); thử `managedHubId: "hub-404"` phải trả `404 HUB_NOT_FOUND`.
5. `GET /api/v1/users`: Danh sách toàn bộ users (đã gồm sinh viên và staff vừa tạo).

### Kịch bản 2: Check-in / Check-out / Extend với Booking có sẵn
1. **Check-in ngay sau khi chạy seed (`< 15 phút`):**
   - Authorize là `user-student-1` (`student@hcmut.edu.vn`).
   - `GET /api/v1/parking/reservations/PK-SEED01` -> kiểm tra trạng thái `CONFIRMED`.
   - `POST /api/v1/parking/reservations/PK-SEED01/check-in` -> chuyển `CHECKED_IN`, tạo `ParkingSession` `PARKED`.
   *(Nếu seed đã chạy quá 15 phút, `PK-SEED01` có thể đã quá grace window `arriveGraceMinutes`; khi đó tạo đơn mới bắt đầu tại thời điểm hiện tại `startTime = now` rồi check-in ngay).*
2. **Extend & Kết thúc đỗ xe ngay bất kỳ lúc nào (dùng `PK-SEED03`):**
   - Authorize là `user-student-1`.
   - `GET /api/v1/parking/reservations/PK-SEED03/extend-options` -> xem các mốc gia hạn khả dụng.
   - `POST /api/v1/parking/reservations/PK-SEED03/extend` với `{ "extensionMinutes": 30 }`.
   - `POST /api/v1/parking/reservations/PK-SEED03/end` -> trả về `COMPLETED` và giải phóng `parking-12`.

### Kịch bản 3: Bảo vệ Ownership & No-show Penalty (`403`)
1. Authorize bằng `user-student-2` (`student2@hcmut.edu.vn`):
   - `GET /api/v1/parking/reservations/PK-SEED02` hoặc `POST /api/v1/parking/reservations/PK-SEED02/cancel` -> trả **`403 Forbidden`**.
2. Authorize bằng `user-student-noshow` (`noshow@hcmut.edu.vn`):
   - `POST /api/v1/parking/reservations` trên `hubId: "hub-2"`, `slotId: "parking-13"` -> trả **`403`** (`blockedUntil > now`).

### Kịch bản 4: Dời lịch (`PATCH/POST time`) & Chống trùng lịch
1. Authorize là `user-student-1`.
2. `POST /api/v1/parking/reservations/PK-SEED02/time`: Dời `PK-SEED02` (`parking-7`, `hub-2`) từ `[+24h, +26h]` sang `[+27h, +29h]` (giữ định dạng ISO có offset) -> trả `200`.
3. `POST /api/v1/parking/reservations/PK-SEED02/cancel` -> hủy đơn tương lai và kiểm tra `GET /api/v1/parking/reservations/PK-SEED02` báo `CANCELLED`.

### Kịch bản 5: Use Case A (Parking -> Need Charging -> Charging) & Use Case B (Subset + Reschedule)
1. **Use Case A:**
   - Bước 1: `GET /api/v1/parking/prepare-charging?hubId=hub-2&startTime=<+2h>&endTime=<+5h>` -> hệ thống gợi ý bay có sạc khả dụng (`parking-cp-3` / `charging-3` hoặc `parking-cp-6` / `charging-6`).
   - Bước 2: `POST /api/v1/charging/requests` với `fromParkingFlow: true`, `hubId: "hub-2"`, `slotId: "parking-cp-3"`, `chargerId: "charging-3"`, `startTime`/`endTime` -> trả `201` gồm cả `chargingReservation` + `parkingReservation` đồng bộ.
2. **Use Case B (Subset sạc nằm trong khung đỗ + Reschedule):**
   - `POST /api/v1/charging/requests` với `hubId: "hub-1"`, `slotId: "parking-cp-1"`, `chargerId: "charging-1"`, `parkingStartTime: <+10h>`, `parkingEndTime: <+14h>`, `startTime: <+10h30>`, `endTime: <+12h>`, `fromParkingFlow: false`.
   - Lưu `id` phiên sạc (ví dụ `CHG-...`) và `bookingCode` đỗ xe (`PK-...`).
   - Dời khung sạc qua `PATCH /api/v1/charging/sessions/{id}/schedule` (trong `[+10h, +14h]` thì thành công `200`; vượt ra ngoài `+14h` thì trả `400`).
   - Kết thúc luồng bằng `POST /api/v1/parking/reservations/{bookingCode}/time` (bắt buộc truyền kèm `chargingStartTime` & `chargingEndTime`) hoặc hủy qua `POST /api/v1/charging/sessions/{id}/cancel`.

### Kịch bản 6: Hub Fleet Queue & SmartChargingPolicy (`UI-14`)
1. Authorize bằng `HUB_OPERATOR` (`hub@demo.com` — quản lý `hub-1`).
2. `GET /api/v1/charging/policies`: Xem `POL-001` đang active.
3. `POST /api/v1/charging/fleet-requests`: Thêm `vehicleId: "vehicle-5"`, `hubId: "hub-1"`, `batterySoc: 25`, `targetBattery: 85`, `force: true` -> trả `201` (lưu `id` `FLT-...`).
4. `GET /api/v1/charging/fleet-queue?hubId=hub-1`: Kiểm tra thứ tự ưu tiên theo policy đang active (`fifo` hoặc `battery_first`).
5. `POST /api/v1/charging/fleet-queue/{id}/plug-in` với `{ "chargerId": "charging-2" }` (lưu ý `charging-2` gắn với `parking-cp-2` có `allocationType: FLEXIBLE`; nếu chọn `charging-1` gắn với `PRIVATE_ONLY` sẽ bị từ chối!).
6. `POST /api/v1/charging/fleet-queue/{id}/stop` với `{ "finalBattery": 85 }` -> hoàn tất phiên sạc và nhả `charging-2` + `vehicle-5`.
