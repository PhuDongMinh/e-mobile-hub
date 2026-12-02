# Hướng Dẫn Kiểm Thử Trên Ứng Dụng (Phạm Vi Các Luồng Đã Hoạt Động)

Tài liệu này mô tả **phạm vi các luồng nghiệp vụ đã kết nối PostgreSQL thực và có thể test trực tiếp trên giao diện Web App** (`http://localhost:5173`):
1. **Student Full Flow — Đặt xe, Nhận xe, Trả xe & Auto-Charging Policy** (`UI-03 → UI-04 → UI-05 → UI-06 → UI-07`)
2. **Student Full Flow — Đặt chỗ Đỗ xe & Sạc xe riêng** (`UI-03 → UI-08 ↔ UI-09 → UI-05`)
3. **Student Báo cáo Sự cố thiết bị** (`UI-10`)
4. **System Operator — Smart Charging Policy & Hàng đợi `Queue now`** (`UI-15`)

*(Các màn hình vận hành/bảo trì thuộc pha sau không nằm trong phạm vi kiểm thử ở tài liệu này.)*

---

## 1. Chuẩn Bị Môi Trường & Dữ Liệu Seed

### 1.1 Khởi chạy App với dữ liệu chuẩn
1. Đảm bảo PostgreSQL container đang chạy (`docker compose up -d`), rồi nạp lại dữ liệu chuẩn từ `server/prisma/seed.ts`:
```bash
   npm exec --workspace=server -- prisma migrate reset --force
   npm run db:seed --workspace=server
```
2. Chạy song song Client (`http://localhost:5173`) và Server (`http://localhost:4000`):
```bash
   npm run dev
```
3. Chạy clock
```bash
# Tăng tốc 6x (thay 6 bằng bất kỳ số >= 1 nào)
npm run clock -- 6

# (Tùy chọn) Nhảy cóc tiến tới N phút mô phỏng (vd: 15 phút)
npm run clock -- advance 15

# Xem tốc độ & giờ mô phỏng hiện tại
npm run clock

# Trả về thời gian thực 1x sau khi demo
npm run clock:reset
```
4. Mở trình duyệt truy cập: **`http://localhost:5173/login`** (hoặc tự tạo tài khoản sinh viên mới `@hcmut.edu.vn` tại `/register`).

### 1.2 Tài khoản test sẵn có (`server/prisma/seed.ts`)

| Vai trò | Email | Mật khẩu | Trạng thái / Mục đích test |
| :--- | :--- | :--- | :--- |
| **Student 1** | `student@hcmut.edu.vn` | `StudentPassword123!` | Đang có sẵn **1 chuyến đi `ONGOING`** (`TRIP-998877`, xe `EM-1022`) và các đơn đỗ mẫu `PK-SEED01`, `PK-SEED02`, `PK-SEED03`. Dùng để test nhanh bước Trả xe (**UI-07**) hoặc Check-in / End Parking (**UI-08**). |
| **Student 2** | `student2@hcmut.edu.vn` | `StudentPassword123!` | **Tài khoản sạch** (chưa có chuyến đi hay hold đang chạy). Khuyên dùng để test **Full Flow Đặt xe & Đặt chỗ từ đầu**. |
| **Student No-Show** | `noshow@hcmut.edu.vn` | `StudentPassword123!` | Đang bị khóa (`blockedUntil` +7 ngày). Dùng để kiểm tra chặn đặt chỗ khi vi phạm No-Show. |
| **System Operator** | `sys@demo.com` | `StaffPassword123!` | Truy cập `/system/charging-policy` (**UI-15**) để quản lý Smart Charging Policy và xem giám sát hàng đợi **Queue now** (không thao tác vật lý `Plug in`, `Stop`, `Clear bay`). |
| **Hub Operator (`hub-1`)** | `hub@demo.com` | `StaffPassword123!` | Truy cập `/hub/charging` để thực hiện các thao tác vật lý tại bãi (`Plug in`, `Stop`, `Clear bay`) cho hub được giao. |

### 1.3 Bản đồ tài nguyên chính sau khi Seed

- **`hub-1` (Campus Core Hub)**:
  - Xe khả dụng: `EB-2041` (92%), `EB-2045` (68%), `EM-1088` (84%), `ES-1142` (60%).
  - Trụ sạc: `CP-01` (`P-E01`, `PRIVATE_ONLY`, 7 kW), `CP-02` (`P-E02`, `FLEXIBLE`, 7 kW — hỗ trợ cả xe cá nhân & Fleet Auto-Charging).
  - Ô đỗ thường trống: `P-01`, `P-02`, `P-03`, `P-06` (các ô `P-04`, `P-05`, `P-S01` đang có xe đỗ).
- **`hub-2` (Dorm B Hub)**:
  - Xe khả dụng: `EB-2099` (88%), `EM-1095` (73%). (`ES-1138` đang sạc tại `P-B03`).
  - Trụ sạc: `CP-B01` (`P-BE01`, 22 kW, `OPERATIONAL`), **`CP-B02` (`P-BE02`, 22 kW, `MAINTENANCE`)**, `CP-B03` (`P-BE03`, 22 kW, `OPERATIONAL`).
  - Ô đỗ thường trống: `P-B01`, `P-B02`, `P-B05` (`P-B04` đang chứa phiên `PK-SEED03`).
- **`hub-3` (Metro Station Hub)**:
  - Xe khả dụng: `EB-3050` (95%) (`EB-3019` đang `MAINTENANCE`).
  - Trụ sạc: `CP-C01` (`P-CE01`, `FLEXIBLE`, 11 kW, `OPERATIONAL`).
  - Ô đỗ thường trống: `P-C01`, `P-C02`, `P-C04`.

---

## 2. LUỒNG TRỌNG TÂM 1: Full Flow Đặt Xe → Mở Khóa → Di Chuyển → Trả Xe → Auto-Charging Policy

```mermaid
flowchart LR
  U3["UI-03 Search<br/>(/student/search · Vehicle)"] --> U3D["UI-03 Hub Detail<br/>(/student/hub/:id/vehicle)"]
  U3D --> U4["UI-04 Reserve Hold 15m<br/>(/student/vehicle/:id)"]
  U4 --> U5["UI-05 My Reservations<br/>(/student/reservations)"]
  U4 --> U6["UI-06 Pickup QR/Code<br/>(/student/pickup)"]
  U6 --> U7["UI-07 Active Trip<br/>(/student/trip)"]
  U7 --> U7R["UI-07 Return Checks<br/>(/student/trip/return)"]
  U7R --> U7S["UI-07 Trip Summary<br/>(/student/trip/:id/summary)"]
  U7R -- "SoC <= ngưỡng Policy" --> Q["ChargingReservation<br/>(HUB_VEHICLE · PENDING<br/>Vehicle = UNAVAILABLE)"]
  Q -. "Read-only Queue" .-> U15["UI-15 Queue now<br/>(/system/charging-policy)"]
```

### 2.1 Kịch bản chuẩn (Happy Path End-to-End + Auto-Charging Trigger)
> Dùng tài khoản **`student2@hcmut.edu.vn`**.

1. **Tìm Hub & chọn tuyến (`/student/search`)**:
   - Kiểm tra chip chế độ đang ở **`Vehicle`** và thanh `GlobalStatusBar` (nếu có phiên chạy) nằm gọn ở đáy màn hình, không đẩy hay che nút chọn chế độ.
   - Chọn Start point (vd. gần `Campus Core Hub`), mở tab **`Hubs near destination`** để chọn Drop-off hub mong muốn (vd. `Dorm B Hub` - `hub-2`).
   - Bấm **`Reserve`** trên thẻ `Campus Core Hub` (`hub-1`) để vào `/student/hub/hub-1/vehicle`.
2. **Chọn xe & Kiểm tra ước tính pin (`/student/vehicle/:id`)**:
   - Chọn xe `EB-2045` (68% pin).
   - Quan sát thông số **Estimated Trip Battery** tính theo khoảng cách tới Drop-off hub (`hub-2`) và trạng thái ô đỗ trống tại `hub-2`.
   - Bấm giữ chỗ (**Hold / Reserve**) → hệ thống tạo `VehicleReservation` (`CONFIRMED`, đếm ngược 15 phút) và mở `/student/reservations/active`.
   - Kiểm tra chéo:
     - Trên `/student/reservations` (tab **Vehicles**): thấy đơn đang giữ.
     - Trên `/student/hub/hub-1/vehicle`: `EB-2045` không còn hiển thị là `AVAILABLE`.
3. **Nhận xe tại Hub (`/student/pickup`)**:
   - Mở `/student/pickup` (hoặc bấm mở khóa từ màn hình giữ chỗ), nhập mã xe **`EB-2045`**.
   - **Kỳ vọng**: Xe chuyển sang `IN_USE`, ô đỗ xuất phát được giải phóng, hệ thống tạo `Trip` (`ONGOING`) và điều hướng sang `/student/trip`.
4. **Di chuyển & Kiểm tra điều kiện trả xe (`/student/trip` → `/student/trip/return`)**:
   - Trên `/student/trip`, quan sát đồng hồ thời gian thực và pin ước tính cập nhật bình thường, sau đó bấm sang `/student/trip/return`.
   - Xác nhận 3 hạng mục Return checks (*Within return zone*, *Parking space available*, *Vehicle locked*) tích xanh `✓` với `RETURN HUB` là `Dorm B Hub` (`hub-2`).
5. **Trả xe & Kích hoạt Auto-Charging Policy**:
   - Tại ô **`Simulate return SoC % (optional)`**, bấm nút nhanh **`Low (22%)`** (hoặc nhập `≤ 30`) rồi bấm **`Confirm return`**.
   - **Kỳ vọng tại `/student/trip/:id/summary`**:
     - Hiển thị rõ card hoàn tất (`Trip completed`, route `Campus Core Hub → Dorm B Hub`, Duration, Distance, Battery used, Vehicle) với nền sáng đọc rõ.
     - Xuất hiện banner thông tin **`Auto-charging requested (FLT-XXXX)`** báo pin trả về `22%` (< ngưỡng Policy), nêu rõ bay/trụ được xếp lịch sớm nhất và xác nhận *"No personal reservation was added to your account"*.
   - **Kiểm tra chéo ngay sau khi trả**:
     - Vào `/student/reservations` → tab **Charging**: đơn `FLT-XXXX` **KHÔNG** xuất hiện trong danh sách đơn sạc cá nhân của sinh viên.
     - Vào `/student/hub/hub-2/vehicle`: xe `EB-2045` **KHÔNG** hiển thị là `AVAILABLE` (đang ở trạng thái `UNAVAILABLE` chờ sạc).
     - Đăng nhập `sys@demo.com` → `/system/charging-policy` → chọn `Dorm B Hub (hub-2)` tại block **`Queue now`** → bấm **`Refresh`**: thấy `EB-2045 · FLT-XXXX` ở trạng thái **`Pending`**, pin `22%`, giờ dự kiến sớm nhất và lý do xếp hàng theo Policy.

### 2.2 Kịch bản Walk-up Pickup (Không đặt trước)
1. Khi có xe đang `AVAILABLE` tại hub (chưa ai giữ chỗ), vào thẳng `/student/pickup` và nhập mã xe (vd. `EM-1088`) → hệ thống tự tạo `VehicleReservation` (`CHECKED_IN`) + `Trip` (`ONGOING`) ngay lập tức.

### 2.3 Edge Cases & Boundary Conditions — Luồng Đặt Xe
- **1 chuyến / giữ chỗ hoạt động tại một thời điểm**: Khi `student2` đang giữ chỗ (`CONFIRMED`) hoặc đang có chuyến đi (`ONGOING`), giữ chỗ xe thứ 2 hoặc pickup xe khác sẽ bị chặn rõ ràng.
- **Trả xe ở mức pin cao (≥ ngưỡng)**: Khi để trống `Simulate return SoC %` (hoặc nhập ≥ ngưỡng Policy), hệ thống KHÔNG tạo `FLT-XXXX`, KHÔNG hiện banner `Auto-charging requested`, xe chuyển về `AVAILABLE` ngay.
- **Thay đổi ngưỡng pin động từ UI-15**: Đăng nhập `sys@demo.com` tại `/system/charging-policy`, tạo/bật policy khung giờ hiện tại với `minimumVehicleBatteryPercent = 40`. Quay lại Student trả xe ở mức `35%` → vẫn kích hoạt tạo đơn `FLT-XXXX` (do ngưỡng hiệu lực lấy `max(30, 40) = 40%`).
- **Xếp lịch trống sớm nhất**: Nếu mọi trụ phù hợp tại hub đích đã có lịch đặt trước của sinh viên trong 2 giờ tới, đơn `FLT-XXXX` vẫn được tạo thành công với giờ dự kiến dời sang khoảng trống đầu tiên sau đó (không đè lịch sinh viên).
- **Hủy giữ chỗ**: Tại màn hình Hold 15 phút, bấm **Cancel** → xe quay lại `AVAILABLE` ngay trên `/student/hub/:id/vehicle`.
- **Test nhanh bước trả xe**: Đăng nhập `student@hcmut.edu.vn` để thấy ngay chuyến `TRIP-998877` đang chạy ở `GlobalStatusBar` / `/student/trip` và thực hiện bước trả xe ngay.

---

## 3. LUỒNG TRỌNG TÂM 2: Full Flow Đặt Chỗ Đỗ Xe & Sạc Xe Riêng (`UI-03 → UI-08 ↔ UI-09`)

```mermaid
flowchart TD
  S["UI-03 Search<br/>(/student/search · Park / Charge)"] --> Detail["UI-03 Hub Spaces<br/>(/student/hub/:id/parking-charging)"]
  Detail -- "3A. Đỗ thường (không sạc)" --> PK["UI-08 Parking Booking<br/>(DIRECT_PARKING · Plain slot)"]
  Detail -- "3B. Đỗ xe + tick With charger / Need charging" --> PKB["UI-08 + UI-09 Hand-off (Use Case B)<br/>Parking CONFIRMED + Charging CONFIRMED"]
  S -- "3C. Mode Charge / /student/charging" --> CHG["UI-09 Direct Charging (Use Case A)<br/>CHARGING_BUNDLE (1 Charging + 1 Parking ẩn)"]
```

### 3.1 Nhánh 3A: Đặt chỗ Đỗ Xe Thường (`UI-08` Plain Parking)
1. Tại `/student/search`, chọn chip **`Park`** và chọn khung giờ hợp lệ trong Popup lịch (tối thiểu **30 phút**).
2. Bấm **`Book`** trên `Campus Core Hub` (`hub-1`) → vào `/student/hub/hub-1/parking-charging?mode=park`.
3. Xác nhận **KHÔNG** tick `With charger`:
   - Danh sách **chỉ hiển thị các ô đỗ thường đang khả dụng trong khung giờ** (các ô đã bận/đã đặt hoặc bảo trì được ẩn đi).
   - Các ô gắn trụ sạc đang hỏng/bảo trì (ví dụ **`P-BE02`** gắn trụ **`CP-B02 (maintenance)`** tại `Dorm B Hub`) vẫn hiển thị ở dạng **`park only`** để cho phép đặt đỗ thường.
4. Chọn 1 ô trống → sang `/student/parking`, giữ switch **`Need charging`** TẮT, xác nhận tạo booking `PK-XXXXXX`.
5. Vào chi tiết `/student/parking/PK-XXXXXX` (hoặc mở từ `/student/reservations` → tab **Parking**):
   - Thực hiện **Check-in** trong cửa sổ nhận chỗ (chuyển `CONFIRMED` → `PARKED`).
   - Thử **Extend** (chỉ hiển thị các mốc gia hạn không đụng lịch kế tiếp).
   - Bấm **End parking** → kết thúc sớm và giải phóng ô đỗ về `AVAILABLE`.

### 3.2 Nhánh 3B: Đặt Đỗ Xe Kèm Sạc (`Use Case B` — Handoff `UI-08 ↔ UI-09`)
1. Vào `/student/parking?hubId=hub-2` (hoặc ở `/student/hub/hub-2/parking-charging?mode=park` tick **`With charger`** rồi chọn ô có trụ hoạt động như `P-BE01`).
2. Chọn khung giờ đỗ (vd. **09:00 → 12:00**), bật switch **`Need charging`**, chọn khung giờ sạc nằm lọt bên trong (vd. **09:30 → 11:00**).
3. Hệ thống tạo đồng thời **1 đơn đỗ (`PK-XXXX`) + 1 đơn sạc liên kết (`CHG-XXXX`)**.
4. Kiểm chứng các quy tắc đặc thù:
   - Trên `/student/reservations`: đơn xuất hiện ở **cả 2 tab** `Parking` (`PK-XXXX`) và `Charging` (`CHG-XXXX`).
   - **Đổi giờ đỗ thu hẹp**: Thử sửa giờ đỗ thu hẹp khiến giờ sạc cũ nằm ngoài khung đỗ → UI yêu cầu xác nhận lại khung giờ sạc hợp lệ trước khi lưu.
   - **Chặn End Parking khi còn đơn sạc liên kết**: Sau khi đã check-in đỗ xe, nếu đơn sạc liên kết vẫn đang `CONFIRMED` hoặc đang `CHARGING` mà bấm **End parking** → hệ thống chặn lại và thông báo rõ **phải hủy/dừng phiên sạc trước khi kết thúc đỗ xe**.
   - **Hủy / Dừng phần sạc trước**: Vào `/student/charging/:id` hủy (hoặc dừng sạc), **đơn đỗ `PK-XXXX` vẫn được giữ nguyên**; lúc này quay lại **End parking** sẽ thành công.

### 3.3 Nhánh 3C: Đặt Sạc Xe Trực Tiếp (`Use Case A` — `UI-09`)
1. Tại `/student/search`, chuyển sang chip **`Charge`**, bấm **`Request`** trên Hub mong muốn (vd. `hub-3` `Metro Station Hub`), hoặc vào thẳng `/student/charging`.
2. Chọn khung giờ sạc hợp lệ (từ hiện tại hoặc tương lai, tối thiểu **30 phút**) — danh sách chỉ hiện trụ khả dụng. Bấm xác nhận đặt sạc (`CHG-XXXX`).
3. Kiểm chứng quy tắc đặc thù:
   - Mở `/student/reservations`: đơn xuất hiện ở tab **Charging**, và **KHÔNG xuất hiện ở tab Parking** (phần chỗ đỗ đi kèm được quản lý ẩn theo bundle).
   - Trên `/student/charging/:id`:
     - Bấm **Plug-in** khi đến giờ nhận trụ (trong cửa sổ giữ trụ 10 phút): phiên sạc (`CHARGING`) và phiên đỗ kích hoạt đồng thời.
     - Bấm **Stop charging**: kết thúc phiên sạc và giải phóng đồng thời cả trụ sạc lẫn ô đỗ.
     - Nếu **Reschedule** trước khi cắm sạc: dời đồng thời cả lịch sạc và lịch giữ ô đỗ đi kèm.
     - Nếu bấm **Cancel**: hủy đồng thời cả đơn sạc lẫn đơn đỗ đi kèm.

### 3.4 Edge Cases & Boundary Conditions — Luồng Đỗ & Sạc
- **Thời gian không hợp lệ**: Khoảng thời gian `< 30 phút`, `endTime <= startTime`, hoặc `startTime` ở quá khứ đều bị từ chối với thông báo lỗi rõ ràng.
- **Trụ bảo trì (`CP-B02` tại `Dorm B Hub`)**:
  - Chế độ `Park` (không tick `With charger`): `P-BE02` hiện là `park only`.
  - Chế độ `Charge` hoặc `Park` + `With charger`: `CP-B02` / `P-BE02` không được phép chọn.
- **Trùng lịch & Quota 50% đỗ thường**:
  - Đặt 2 tài khoản (`student` & `student2`) trùng khung giờ trên cùng 1 ô/trụ → người thứ 2 bị chặn và có gợi ý ô thay thế nếu hub còn trống.
  - Tại `hub-1`, đặt quá 50% số ô đỗ thường khả dụng (`> 2` đơn gối đầu cùng lúc trên nhóm plain slots) → đơn vượt ngưỡng bị chặn theo quota.
- **Khóa tài khoản No-Show**: Đăng nhập **`noshow@hcmut.edu.vn`** → thử đặt chỗ đỗ hoặc đặt sạc sẽ bị chặn kèm thông báo thời hạn mở khóa.

---

## 4. Luồng Student: Báo Cáo Sự Cố Thiết Bị (`UI-10`)

1. Mở `/student/incidents` (hoặc bấm **`Report an issue`** ngay tại trang `/student/trip/:id/summary` để tự động điền sẵn xe vừa trả).
2. Kiểm tra danh sách **EQUIPMENT**: gồm 3 nhóm **`Vehicle`**, **`Charger`**, **`Parking bay`**; chọn 1 thiết bị (vd. `EB-2041` hoặc `CP-B01`), `HUB / LOCATION` tự động điền đúng Hub hiện tại của thiết bị.
3. Chọn **ISSUE TYPE**, nhập **DESCRIPTION** (≥ 10 ký tự), bấm **`Submit incident report`**.
4. **Kỳ vọng**:
   - Hiển thị màn hình xác nhận mã sự cố `INC-YYYY-XXXX`.
   - Mở `/student/incidents/reports`: thấy báo cáo vừa gửi ở trạng thái **`Received`**, tải lại trang (F5) vẫn còn nguyên.
   - Thiết bị vừa báo hỏng tự động khóa sang `MAINTENANCE` (không còn hiện để thuê/đặt sạc; nếu là xe đang có đơn chờ sạc tự động `PENDING`, đơn chờ sạc đó tự hủy).
5. **Edge Cases**:
   - **Báo trùng thiết bị đang có sự cố mở**: Gửi lại báo cáo cho đúng thiết bị vừa báo → giữ nguyên form và hiện thông báo lỗi không cho tạo trùng.
   - **Mất mạng khi gửi**: Tắt mạng (Offline trong DevTools) rồi bấm Submit → form báo lỗi kết nối và giữ nguyên toàn bộ nội dung đã nhập qua `sessionStorage` để bấm `Try again` khi có mạng lại.

---

## 5. Luồng System Operator: Smart Charging Policy & `Queue now` (`UI-15`)

> Đăng nhập bằng **`sys@demo.com` / `StaffPassword123!`** tại `/login`, mở **`/system/charging-policy`**.

1. Xem danh sách Policy hiện có (`POL-001 Default policy`, `POL-004 Evening peak priority`) và biểu đồ timeline *Which policy runs when*.
2. Bấm **`New policy`** (hoặc **`Edit`** trên `POL-004`): cấu hình tên, khung giờ `startTime`–`endTime`, các ngày trong tuần, chiến lược xếp hạng (`battery_first`, `departure_first`, `fifo`), ngưỡng pin tối thiểu (`minimumVehicleBatteryPercent`) và số phiên đồng thời tối đa, sau đó **Lưu / Activate / Deactivate**.
3. Tại card **`Queue now`**: chọn Hub (`hub-1`, `hub-2`, `hub-3`) và bấm **`Refresh`** để đối chiếu thời gian thực danh sách xe đang `Pending` / `Charging` (bao gồm các xe vừa kích hoạt Auto-Charging khi sinh viên trả xe ở Luồng 1), điểm ưu tiên, % pin và Policy đang áp dụng.
