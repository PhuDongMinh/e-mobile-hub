# Hướng Dẫn Vận Hành & Kiểm Thử Module Smart Charging Policy

Tài liệu này tổng hợp kiến trúc thực thi thực tế của module **Smart Charging Policy (`UI-15`)** trên nhánh `feat/smart-charging` và hướng dẫn chi tiết cách kiểm thử cả trên **Web UI** lẫn **Script mô phỏng tự động**.

---

## 1. Tổng Quan Kiến Trúc Thực Thi

### 1.1. Vòng đời Trạng thái Trụ sạc & Bãi đỗ (2-Phase Clear Bay + Auto-Swap)
- Toàn bộ hệ thống dùng chuẩn trạng thái thực tế của `ChargingPoint`:
  `AVAILABLE` ↔ `RESERVED` / `CHARGING` → `OCCUPIED` (đã ngắt điện, chờ dọn chuồng vật lý) → `AVAILABLE` (hoặc `MAINTENANCE` / `FAULTED` / `OFFLINE`).
- Trong 40 trụ mỗi Hub (`CP-Hxx-001..040`):
  - `001..015` (`PRIVATE_ONLY`): Chỉ phục vụ xe cá nhân (`MY_EV`).
  - `016..040` (`FLEXIBLE`): Dùng cho đội xe (`HUB_VEHICLE`) và tuân thủ **tương thích loại xe** (`allowedVehicleType`: `E_BIKE`, `E_MOTORCYCLE`, `E_MOPED`).
- Khi bấm **Stop**, trụ sạc và ô đỗ chuyển sang `[OCCUPIED, OCCUPIED]` (xe chưa rời chuồng):
  - **Phase 1 (Thủ công):** Nhân viên điều phối ra dọn xe vào khu `F-xxx` rồi bấm **`Clear bay`** trên bảng *Bays awaiting physical clearance* (phân trang `<` `>` 5 dòng/trang) để đưa chuồng về `[AVAILABLE, AVAILABLE]`.
  - **Phase 2 (Auto-Swap):** Nếu chưa kịp Clear mà có xe ưu tiên trong Queue được bấm **`Plug in`**, hệ thống tự động đẩy xác xe đã sạc xong về khu chung của Hub và cắm xe mới vào ngay.

### 1.2. Quản trị Policy & Bể Sạc Động (`Dynamic Charger Pool`)
- **Priority Rank (`priorityRank`):** Sắp xếp thứ tự ưu tiên Policy bằng **Drag & Drop** (`1..N`, tự động dịch chuyển ACID trong transaction). Thanh lịch trình 24h chỉ hiển thị các Policy đang `Active` (làm mờ Policy khác Hub hoặc trái thứ).
- **Chấm điểm hàng đợi `[0..100]`:**
  - **Tier 0 (`Force`: `[70..100]`):** Luôn xếp trên các đơn thường; trong nội bộ nhóm `Force` vẫn xét mức pin và lịch xuất bến (`DispatchOrder`).
  - **Tier 1 (`Normal`: `[0..70)`):** Chấm điểm theo chiến lược của Policy hiệu lực (`battery_first`, `departure_first`, hoặc `fifo`).
- **Cơ chế Bể ổ sạc động:** Khi đơn ở trạng thái `PENDING`, `chargingPointId` chỉ là placeholder mềm; mỗi lần có biến động (xe mới vào, bật `Force`, đổi Policy), toàn bộ Queue được chấm điểm và phân bổ lại trụ tương thích từ `#1 -> #N`. Chỉ khi bấm **`Plug in`** mới khóa cứng trụ vật lý.

### 1.3. Đồng bộ Trả xe Sinh viên ↔ Queue (`Hướng 1`)
- Khi sinh viên trả xe ở `/student/trip/return` có pin `< ngưỡng Policy`:
  - Nếu `số chuồng sạc FLEXIBLE trống tương thích > số đơn PENDING cùng loại đang chờ`: dẫn sinh viên đỗ thẳng vào chuồng sạc trống, ghim cố định cùng 1 cặp `P-Hxx-xxx · CP-Hxx-xxx` xuyên suốt `/return` → `/summary` → `UI-15 Queue` (và không liệt kê nhầm vào *Bays awaiting clear*).
  - Nếu bể sạc đã kín chỗ bởi các xe đang xếp hàng trước đó: dẫn sinh viên đỗ vào ô `F-xxx` (`SHARED_ONLY`) để xếp hàng trong Pool theo `priority`.

### 1.4. Chia tải Công suất Động & Vật lý Sạc (`CC-CV`)
- Tổng công suất cấp phát tại Hub luôn bị chặn dưới trần `Hub.maxHubPowerKw` (`45.0 kW` cho `hub-1..4`, `30.0 kW` cho `hub-5..8`).
- Chia tải theo **4 bậc trọng số (`2.0x` Forced > `1.6x` Pin `<20%` > `1.4x` Pin trung bình > `1.0x` Pin cao)** kết hợp đường cong **CC-CV tapering** (`>80%` giảm dòng sạc) tại `@e-mobile-hub/shared/charging/physics`.
- `ChargingWorker` quét mỗi 60s để tự cân bằng lại công suất khi chuyển khung giờ Policy và tự ngắt khi đạt `targetBattery`; UI nội suy % pin mỗi 1s qua `useSocketRefresh`.

---

## 2. Tài Khoản Kiểm Thử Mẫu

| Vai trò | Email | Mật khẩu | Trang chính |
|---|---|---|---|
| **System Operator** | `sys@demo.com` | `StaffPassword123!` | `/system/charging-policy` (Quản trị Policy & giám sát Queue; **không** thao tác vật lý `Plug in`, `Stop`, `Clear bay`) |
| **Hub Operator (`hub-1`)** | `hub@demo.com` | `StaffPassword123!` | `/hub/charging` (Thao tác vật lý `Plug in`, `Stop`, `Clear bay` tại hub được giao) |
| **Student** | `student@hcmut.edu.vn` | `StudentPassword123!` | `/student/search` |

---

## 3. Hướng Dẫn Chạy Script Mô Phỏng 6 Pha (`npm run sim:charging`)

### 3.1. Chuẩn bị
1. Bật Backend & Frontend ở 2 terminal (hoặc `npm run dev`):
   ```powershell
   npm run dev:server
   npm run dev:client
   ```
2. Đăng nhập `sys@demo.com` trên trình duyệt, mở **`/system/charging-policy`** và chọn **`hub-1` (trần 45.0 kW)** để giám sát Policy & Queue, hoặc đăng nhập `hub@demo.com` tại **`/hub/charging`** để thực hiện các thao tác vật lý (`Plug in`, `Stop`, `Clear bay`).

### 3.2. Lệnh chạy
```powershell
# Chế độ tương tác từng bước (khuyến nghị khi demo cùng Web UI, mặc định --hub=hub-1):
npm run sim:charging -- --hub=hub-1

# Chế độ chạy tự động toàn bộ 6 pha (nghỉ 4 giây mỗi pha):
npm run sim:charging -- --hub=hub-1 --auto --delay=4000

# Dọn sạch toàn bộ dữ liệu mô phỏng trên hub-1 (< 1 giây):
npm run sim:charging -- --hub=hub-1 --step=reset
```

### 3.3. 6 Pha Mô Phỏng Liên Hoàn
1. **Step 1 — Tạo Policy & 3 Trip trả xe:** Tạo `[SIM] Peak Recharge < 60%` (`battery_first`, `priorityRank = 1`), cho 3 sinh viên mô phỏng trả xe về `hub-7` ở mức pin `52%`, `38%`, `46%`. Queue tự xếp `38% -> 46% -> 52%`.
2. **Step 2 — Ép `Force`:** Đưa xe `72%` vào bằng `force: true` → nhận điểm Tier 0 `[70..100]`, nhảy lên **Rank #1** và hoán đổi trụ dự kiến trong Pool.
3. **Step 3 — Lấp gần kín Hub:** Cắm đầy `23/25` trụ `FLEXIBLE`, chừa lại đúng **2 trụ `E_MOTORCYCLE`** khả dụng.
4. **Step 4 — Tranh chấp 5 đơn vs 2 trụ:** Đẩy cùng lúc `1 Force (64%)` + `4 Trip trả xe (49%, 24%, 41%, 16%)`. Quan sát hệ thống dẫn xe `49%` vào chuồng trống số 2 nhưng đẩy 3 xe sau vào `F-xxx`, sau đó Pool tự xếp lại `#1 Force (64%)` & `#2 Trip (16%)` được quyền cắm ngay (`READY`).
5. **Step 5 — Chia công suất 25/25 trụ:** Cắm nốt 2 xe đầu bảng → `Total Allocated = 30.0 kW <= 30.0 kW`, phân bổ theo 4 bậc trọng số, cột `%` pin tự nhảy mượt trên UI.
6. **Step 6 — Stop 6 xe, Auto-Swap & Clear Bay:** Stop 6 xe để kích hoạt bảng *Bays awaiting physical clearance* 6 dòng (kiểm tra nút phân trang `<` `>`), thử `Auto-Swap` 1 xe `PENDING` vào thẳng chuồng vừa sạc xong, rồi `Clear bay` toàn bộ phần còn lại.

---

## 4. Kiểm Thử Tự Động (Unit Tests & Typecheck)

```powershell
# Kiểm tra TypeScript toàn bộ workspaces
npm run typecheck

# Chạy Unit Tests cho Smart Charging Policy, Power Sharing, Clear Bay & Hướng 1
npx tsx server/src/tests/test-smart-charging-policy-unit.ts
```
