# Nhật ký đồng bộ Database & Điểm chỉ bất đồng bộ (`db-fix.md`)

> Tài liệu này ghi nhận:
> 1. Các thay đổi đã thực hiện để chuẩn hóa [server/prisma/schema.prisma](server/prisma/schema.prisma) theo [shared/src/domain/enum.ts](shared/src/domain/enum.ts), comment các định nghĩa lỗi thời trong `*.model.ts`, cập nhật [server/prisma/seed.ts](server/prisma/seed.ts) và tạo lại migration sạch.
> 2. Danh sách toàn bộ **code rác / dữ liệu mock dư trường / DTO lặp / bug state key** tại các module khác (chưa chỉnh sửa code, giữ nguyên làm mốc tham chiếu cho pha dọn rác sau).
> 3. Kết quả kiểm tra 1 lần duy nhất sau khi đồng bộ schema.

---

## Phần 1: Các thay đổi đã thực hiện trên Schema, Models & Seed

### 1.1. Đồng bộ Enum trong `server/prisma/schema.prisma` theo `shared/src/domain/enum.ts`
- **`Role`**: Loại bỏ `ADMIN`. Giữ: `STUDENT`, `SYSTEM_OPERATOR`, `HUB_OPERATOR`, `MAINTENANCE_STAFF`.
- **`VehicleStatus`**: Loại bỏ `DECOMMISSIONED`. Giữ: `AVAILABLE`, `RESERVED`, `IN_USE`, `CHARGING`, `MAINTENANCE`, `RELOCATING`, `UNAVAILABLE`.
- **`ConnectorType` & `ConnectorStatus`**: Xóa hoàn toàn 2 enum (theo quy ước merge/remove trong `shared/src/domain/enum.ts`).
- **`TripStatus`**: Loại bỏ `INCIDENT`. Giữ: `ONGOING`, `COMPLETED`, `CANCELLED`.
- **`ParkingSessionStatus`**: Thay thế `ACTIVE`, `COMPLETED`, `OVERSTAY` thành `BOOKED`, `HELD`, `PARKED`, `REJECT`; đổi default của `ParkingSession.status` từ `ACTIVE` → `BOOKED`.
- **`ChargingSessionStatus`**: Thay thế `CHARGING`, `COMPLETED`, `INTERRUPTED` thành `CONFIRM`, `CHARGING`, `REJECT`; đổi default của `ChargingSession.status` từ `CHARGING` → `CONFIRM`.
- **`DispatchOrderStatus`**: Loại bỏ `ASSIGNED`. Giữ: `PENDING`, `IN_TRANSIT`, `COMPLETED`, `CANCELLED`.
- **`IncidentTargetType`**: Loại bỏ `CONNECTOR`. Giữ: `VEHICLE`, `CHARGING_POINT`, `PARKING_SPACE`, `HUB_FACILITY`.
- **`IncidentStatus`**: Loại bỏ `INVESTIGATING`, `DISMISSED`. Giữ: `REPORTED`, `ASSIGNED`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`, `REJECTED`.
- **`MaintenanceTaskStatus`**: Loại bỏ `CANCELLED`. Giữ: `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED`.
- **`MaintenanceBlockReason`**: Thay thế `WAITING_PARTS`, `WAITING_SPECIALIST`, `WEATHER`, `OTHER` thành `MISSING_PARTS`, `NO_ACCESS`, `SAFETY_RISK`, `OTHER`.

### 1.2. Đồng bộ Model trong `server/prisma/schema.prisma` & Comment trên `*.model.ts`
| Model / File | Thay đổi đã thực hiện | Ghi chú bất đồng bộ |
| :--- | :--- | :--- |
| `VehicleType` ([schema.prisma](server/prisma/schema.prisma), [vehicle.model.ts](server/src/modules/vehicles/vehicle.model.ts)) | Xóa cột `compatibleConnectorType` khỏi `schema.prisma`; comment import `ConnectorType` và trường `compatibleConnectorType` trong `vehicle.model.ts`. | `demoData.ts` (`demoVehicleTypes`) vẫn đang truyền `compatibleConnectorType: '...' as any` → sẽ bị bắt lỗi ở pha kiểm tra TS. |
| `ChargingConnector` ([schema.prisma](server/prisma/schema.prisma), [charging.model.ts](server/src/modules/charging/charging.model.ts)) | Xóa model `ChargingConnector` và các relation liên quan (`ChargingPoint.connectors`, `ParkingSpace.chargingConnectors`) khỏi `schema.prisma`; comment `ConnectorType`, `ConnectorStatus` và `interface ChargingConnector` trong `charging.model.ts`. | `hub.dto.ts` và `hubs.service.ts` vẫn tự synthesize/mock mảng `connectors` từ `ChargingPoint`. |
| `ChargingReservation` ([schema.prisma](server/prisma/schema.prisma), [reservation.model.ts](server/src/modules/bookings/reservations/reservation.model.ts)) | **Phương án A:** Đổi `connectorId` (`@map("connector_id")`) + relation `connector` thành `chargingPointId` (`@map("charging_point_id")`) + relation `chargingPoint` trỏ tới `ChargingPoint.id` trong `schema.prisma`. Trong `reservation.model.ts`, comment `connectorId` và thêm `chargingPointId`. | `demoData.ts`, `reservations.mock.repo.ts`, `reservations.service.ts` vẫn đang đọc/ghi `connectorId` → cần cập nhật ở pha dọn mock. |
| `Incident` ([schema.prisma](server/prisma/schema.prisma), [incident.model.ts](server/src/modules/incidents/incident.model.ts)) | Xóa cột `connectorId` và relation `connector` khỏi `schema.prisma`; comment `connectorId?: string \| null` trong `incident.model.ts`. | Đồng bộ với việc bỏ `IncidentTargetType.CONNECTOR`. |
| `MaintenanceTeam` ([schema.prisma](server/prisma/schema.prisma), [maintenance.model.ts](server/src/modules/maintenance/maintenance.model.ts)) | Xóa `createdAt` và `updatedAt` khỏi `MaintenanceTeam` trong `schema.prisma` để khớp với `maintenance.model.ts`. | Đã bỏ 2 trường timestamp tương ứng trong `server/prisma/seed.ts`. |
| `ParkingSession` & `ChargingSession` ([session.model.ts](server/src/modules/bookings/sessions/session.model.ts)) | Cập nhật comment default trong `session.model.ts` từ `'ACTIVE'`/`'CHARGING'` sang `'BOOKED'`/`'CONFIRM'` khớp với `schema.prisma`. | Module `bookings/sessions` chưa có repository/service hoàn chỉnh. |
| `server/prisma/seed.ts` & `server/tsconfig.json` | Bỏ import `ConnectorType`/`ConnectorStatus`, bỏ `compatibleConnectorType` ở `VEHICLE_TYPES`, xóa `CHARGING_CONNECTORS` (còn 14 bước seed), đổi `connectorId` → `chargingPointId` ở `CHARGING_RESERVATIONS`, bỏ `connectorId` ở `INCIDENTS`, bỏ `createdAt`/`updatedAt` ở `MAINTENANCE_TEAMS`, dùng `MaintenanceBlockReason.MISSING_PARTS` ở `TASK-005`. Bổ sung helper `requireSeedId` cho 16 vòng `upsert` để đạt chuẩn `exactOptionalPropertyTypes: true` khi đưa `prisma/seed.ts` vào `server/tsconfig.json` (`rootDir: "."`). | Đã đồng bộ hoàn toàn với schema mới và pass `tsc` 0 lỗi. |

### 1.3. Chuẩn hóa kiểu thời gian `TIMESTAMPTZ(3)` (UTC+7) & Ràng buộc dữ liệu Domain (`schema.prisma`)
- **Kiểu thời gian `DateTime @db.Timestamptz(3)` (`TIMESTAMPTZ(3)`):** Nâng cấp toàn bộ cột `DateTime` / `DateTime?` trong [server/prisma/schema.prisma](server/prisma/schema.prisma) sang `@db.Timestamptz(3)` (`TIMESTAMP(3) WITH TIME ZONE` trong [migration.sql](server/prisma/migrations/20261113151500_init_aligned_schema/migration.sql)) để lưu đúng **mốc thời gian tuyệt đối (instant)** kèm ngữ cảnh múi giờ thay vì `TIMESTAMP WITHOUT TIME ZONE`.
- **`Trip.userId` & `Trip.vehicleId` (Bắt buộc):** Đổi từ `String?` (`User?`, `Vehicle?`) thành `String` (`User`, `Vehicle`) — ánh xạ `NOT NULL` trên cột `user_id`, `vehicle_id` của bảng `trips`. (`seed.ts` đã cung cấp đủ cả 2 trường cho toàn bộ `TRIPS`).
- **`MaintenanceTask.activity` (Phương án 1):** Đổi `activity Json?` thành `activity Json @default("[]")` — ánh xạ `JSONB NOT NULL DEFAULT '[]'` trên bảng `maintenance_tasks`, đảm bảo mảng nhật ký hoạt động không bao giờ `null` ở DB.

#### Ghi chú hướng thực hiện chuẩn UTC+7 (`Asia/Ho_Chi_Minh`) xuyên suốt DB → BE → FE (Chưa sửa code BE/FE)
1. **Tầng Database (PostgreSQL):**
   - `TIMESTAMPTZ(3)` nội bộ luôn chuẩn hóa instant về UTC (8 byte) và chuyển đổi theo timezone của session khi đọc/ghi SQL thuần.
   - Có thể đặt timezone hiển thị mặc định cho DB/session sang `Asia/Ho_Chi_Minh` (`ALTER DATABASE emobility SET timezone TO 'Asia/Ho_Chi_Minh';` hoặc `SET TIME ZONE 'Asia/Ho_Chi_Minh';` trong `psql`/pgAdmin) để dữ liệu xem trực tiếp trong DB luôn hiển thị `+07:00` phục vụ demo.
   - **Lưu ý với Prisma Client:** Prisma trả và nhận JS `Date` qua tham số chuẩn ISO/UTC; **không bao giờ tự cộng `+ 7 * 3600_000` vào `Date` khi lưu vào DB**, nếu không sẽ bị lệch kép +14h khi `TIMESTAMPTZ` render ở `+07:00`.
2. **Tầng Backend (`server/src/`):**
   - Với input từ FE có kèm offset (ví dụ `2026-11-14T06:03:00+07:00` hoặc `...Z`): `new Date(isoString)` tự parse chính xác về đúng instant, nhưng cần ép chuẩn validate **bắt buộc có offset (`Z` hoặc `[+-]HH:MM`)** thay vì nhận chuỗi naive (`YYYY-MM-DDTHH:mm:ss`) vốn dễ bị hiểu nhầm theo TZ của server OS.
   - Khi tính mốc ngày/giờ nghiệp vụ (ví dụ "hôm nay", đầu ngày/cuối ngày, `startOfDay`, `hour` của peak hours cho VN), không dùng `getHours()` / `setHours(0,0,0,0)` theo local OS hay `setUTCHours(0,0,0,0)` (sai ngày theo UTC+7 vào 00:00–06:59 sáng VN), mà dùng helper theo múi giờ **`Asia/Ho_Chi_Minh` (`UTC+7`)**.
   - JSON response giữ nguyên ISO-8601 chuẩn UTC (`...Z`) hoặc helper format nhất quán kèm offset `+07:00`; không tự chế format kiểu `'07:50 AM'` hay `'14:30'` tách riêng khỏi ISO trên API chung (hoặc nếu UI cần chuỗi hiển thị sẵn thì tách rõ field display riêng).
3. **Tầng Frontend (`client/src/`):**
   - Mọi formatter (`formatDate`, `formatTime`, `formatDateTime`) dùng tường minh `timeZone: 'Asia/Ho_Chi_Minh'` thay vì `Intl` mặc định theo trình duyệt người dùng hay bỏ qua `'Z'`; khi gửi timestamp chọn từ date/time picker lên BE phải đính kèm offset `+07:00` (hoặc chuyển sang `.toISOString()`).

---

## Phần 2: Điểm chỉ toàn bộ Code rác / Bất đồng bộ / DTO lặp (Chưa sửa code)

> Format: **Lỗi - File - Điểm bất đồng bộ - Phương án giải quyết**

1. **Import & kiểu enum đã bị xóa (`ConnectorType`)** - `server/src/seed/demoData.ts` (L41-L43) - `demoVehicleTypes` phải ép kiểu `'AC_STANDARD_PLUG' as any` / `'TYPE_2' as any` vào trường `compatibleConnectorType` đã bị loại bỏ - **Loại bỏ** trường `compatibleConnectorType` khỏi `demoVehicleTypes` sau khi chốt pha dọn mock.
2. **Dùng trường cũ `connectorId` thay cho `chargingPointId`** - `server/src/seed/demoData.ts` (L154, L166), `server/src/modules/bookings/reservations/repository/reservations.mock.repo.ts` (L143), `server/src/modules/bookings/reservations/reservations.service.ts` (L175, L183) - `ChargingReservation` trong model & schema mới dùng `chargingPointId` trỏ `ChargingPoint`, nhưng mock repo/seed/service vẫn dùng `connectorId` - **Cần sửa** `connectorId` → `chargingPointId` đồng bộ với `reservation.model.ts`.
3. **Mock data giả & gãy FK khi lên DB thật** - `server/src/modules/bookings/reservations/reservations.service.ts` (L188-L189, L408, L442-L443) & `server/src/modules/bookings/reservations/reservation.dto.ts` (L60-L74, L76-L81) - Hardcode `queuePosition: 2`, `battery: 45`, `parkingSlot: 'P-08'`; tạo `Trip.reservationId` giả dạng `RES-DIRECT-${vehicle.code}` không tồn tại trong bảng `vehicle_reservations` (sẽ gãy FK Postgres); map status sang lowercase string tự phát (`'reserved'`, `'held'`, `'booked'`, `'queued'`, `'picked_up'`) - **Cần sửa** logic pickup tạo `VehicleReservation` thật (hoặc cho phép nullable FK nếu nghiệp vụ cho phép), bỏ giá trị hardcode.
4. **File seed rác theo schema cũ** - `server/src/seed/catalog.seed.js` - Dùng snake_case (`total_parking_capacity`, `compatible_connector_type`, `charging_connectors`), UUID giả và tọa độ Q.10 ngoài `UNIVERSITY_VILLAGE_BOUNDS`, không có file nào trong `server/src` import - **Loại bỏ** file `catalog.seed.js`.
5. **Hardcode union connector cũ & tự bịa mảng `connectors`** - `server/src/modules/hubs/hub.dto.ts` (L144-L150) & `server/src/modules/hubs/hubs.service.ts` (L479-L506, L733-L760) - `HubResourceConnectorDto` hardcode union `AC_STANDARD_PLUG | TYPE_2 | DC_FAST` và `ConnectorStatus` cũ; service tự suy diễn mảng `connectors` giả từ `ChargingPoint` dù model `ChargingConnector` đã bị bỏ - **Cần sửa / Loại bỏ** mảng `connectors` giả sau khi chốt lại UI-12 với FE.
6. **Typo & DTO response lặp field ở `hubs`** - `server/src/modules/hubs/hub.dto.ts` (L30-L42, L58-L92, L98) & `server/src/modules/hubs/hubs.service.ts` (L107-L119, L273-L363) - Trả song song `'e-motocycle'` (typo) + `'e-motorcycle'`, `charginPoint` (typo) + `chargingPoint`; nhân đôi `id`/`hubId`, `latitude`+`longitude`/`location`, `distance`/`distanceM`, lặp `hubs`/`dropoffHubs` ở cả `data` và root; trộn `'E-BIKE' | 'E-MOTORCYCLE' | 'E_MOPED'` và check fallback rác `'E_CAR'` - **Cần sửa** (rà soát `client/` trước khi bỏ key typo/lặp để tránh vỡ FE).
7. **Bảng alias ID hub legacy** - `server/src/modules/hubs/repository/hubs.mock.repo.ts` (L11-L27) - `HUB_ID_ALIASES` map `hub_001`, `HUB-01`, UUID của `catalog.seed.js` sang `hub-1` - **Loại bỏ** khi chuẩn hóa ID hoặc chuyển sang Prisma repo.
8. **DTO response lặp field ở `trips` & giá trị check giả** - `server/src/modules/bookings/trips/trip.dto.ts` (L48-L82) & `server/src/modules/bookings/trips/trips.service.ts` (L128-L225, L253, L257, L372-L406) - `TripSummaryResponseDto` lặp dữ liệu qua nhiều lớp (`route`, `summary`, `pickupHub`, `returnHub`, `vehicle` + các field phẳng lặp lại); `checkReturnConditions` hardcode `isWithinReturnZone = true`, `isVehicleLocked = true` - **Cần sửa** (rà soát `client/` trước khi gom gọn DTO).
9. **DTO response lặp field ở `dispatch`** - `server/src/modules/dispatch/dispatch.dto.ts` (L31-L32) & `server/src/modules/dispatch/dispatch.service.ts` (L96-L97) - Trả song song cả `orderStatus` và `status` với cùng giá trị `DispatchOrderStatus` - **Cần sửa** (giữ 1 field chuẩn sau khi kiểm tra FE).
10. **Stub `.js` chết & đọc sai key trên `state`** - `server/src/modules/parking/parking.repository.js` (L4), `parking.controller.js`, `parking.service.js`; `server/src/modules/simulation/simulation.repository.js` (L4), `simulation.controller.js`, `simulation.service.js`; `server/src/modules/vehicles/vehicles.controller.js`, `vehicles.service.js`, `vehicles.repository.js`; `server/src/modules/incidents/incidents.controller.js`, `incidents.service.js`, `incidents.repository.js` - Đều trả `[]` hoặc đọc sai property (`state.parking` thay vì `state.parkingSpaces`; `state.simulation` thay vì `state.simulationScenarios`), không nối với router/repo TS - **Loại bỏ** các stub `.js` dư thừa hoặc implement chuẩn theo TS repo pattern.
11. **Đọc sai key `state` & route inline chồng lấn ở `app.js`** - `server/src/app.js` (L76-L102) - `v1Router.get('/maintenance', ...)` đọc `globalThis.__EMH_STATE__.maintenance` (không tồn tại trong `state.ts`, chỉ có `maintenanceTasks` & `maintenanceTeams`); đồng thời `v1Router.get('/charging', ...)` nằm sau `v1Router.use('/charging', chargingRoutes)` và các GET inline trả raw state - **Loại bỏ / Cần sửa** để route đi qua controller/service chuẩn.
12. **Constants role & middleware phân quyền legacy sai chuẩn** - `shared/src/constants/roles.js` (L1-L6) & `server/src/core/auth/roleAccess.js` (L1-L41) - `roles.js` định nghĩa role chữ thường (`'student'`, `'maintenance'`) lệch hoàn toàn với `Role` enum (`'STUDENT'`, `'MAINTENANCE_STAFF'`); `roleAccess.js` đọc `user?.hubId` thay vì `managedHubId` (hiện `client/.../permissions.js` vẫn import `@e-mobile-hub/shared/constants`) - **Cần sửa** (`client` chuyển sang dùng `Role` từ `@e-mobile-hub/shared/domain/enum`, sau đó **Loại bỏ** `roleAccess.js` và `roles.js`).
13. **`Trip.userId` & `Trip.vehicleId` còn optional trên model & mock repo** - `server/src/modules/bookings/trips/trip.model.ts` (L5-L6) & `server/src/modules/bookings/trips/repository/trips.mock.repo.ts` (L40-L43) - DB `trips.user_id` & `trips.vehicle_id` đã chuyển sang `NOT NULL`, nhưng `trip.model.ts` vẫn khai báo `userId?: string; vehicleId?: string;` (dẫn đến lỗi `TS2375` trong `trips.mock.repo.ts` khi truyền `string | undefined`) - **Cần sửa** bỏ `?` ở `trip.model.ts` và ép required khi khởi tạo `Trip` ở mock/service.
14. **Kiểu JSONB & xung đột `null` / `undefined` / timezone ở BE & FE** - `server/src/modules/maintenance/maintenance.model.ts` (L9, L26-L28), `reservations.service.ts` (L115), `hubs.controller.ts` (L48), `hubs.service.ts` (L376), `trips.service.ts` (L80), `client/src/utils/time.js` và các UI pages - `MaintenanceTask.activity` đã là `JSONB NOT NULL DEFAULT '[]'` ở DB, nhưng nested `Date` (`at`, `blockedAt`, `reportedAt`) trong JSONB khi đọc từ Postgres sẽ thành ISO `string` (`Date | string`); đồng thời nhiều vị trí BE lẫn lộn `null` (model/Prisma) với `undefined` (`exactOptionalPropertyTypes: true`), và BE/FE xử lý hỗn hợp chuỗi giờ thuần (`'14:30'`, `'07:50 AM'`), `.toISOString().slice(0, 10)` và timezone trình duyệt - **Cần sửa** ở pha dọn mock/nối Prisma (chuẩn hóa ranh giới Prisma `null` ↔ DTO `undefined`, dùng `Asia/Ho_Chi_Minh` đồng bộ).

---

## Phần 3: Kết quả kiểm tra 1 lần & Xác nhận DB thật

### 3.1. Prisma Schema, Client, Migration & Seed trên PostgreSQL (`localhost:5432`)
| Bước kiểm tra | Lệnh thực thi | Kết quả | Chi tiết |
|---|---|---|---|
| Validate schema | `.\node_modules\.bin\prisma.cmd validate` (tại `server/`) | **PASS** | `The schema at prisma\schema.prisma is valid` (đã verify toàn bộ cột `DateTime` đều có `@db.Timestamptz(3)`) |
| Generate Prisma Client | `.\node_modules\.bin\prisma.cmd generate` (tại `server/`) | **PASS** | `Generated Prisma Client (v7.10.1)` |
| Tạo baseline migration SQL | `.\node_modules\.bin\prisma.cmd migrate diff --from-empty --to-schema prisma\schema.prisma --script --output prisma\migrations\20261113151500_init_aligned_schema\migration.sql` | **PASS** | Sinh đủ 19 enum và toàn bộ bảng với cột `TIMESTAMPTZ(3)`, `trips.user_id`/`vehicle_id` `NOT NULL`, `maintenance_tasks.activity JSONB NOT NULL DEFAULT '[]'` tại `server/prisma/migrations/20261113151500_init_aligned_schema/migration.sql` |
| Reset & apply migration lên DB | `.\node_modules\.bin\prisma.cmd migrate reset --force` (tại `server/`, với consent hợp lệ) | **PASS** | `Database reset successful` — áp thành công `20261113151500_init_aligned_schema/migration.sql` lên `emobility` (`localhost:5432`). |
| Kiểm tra trạng thái migration | `.\node_modules\.bin\prisma.cmd migrate status` (tại `server/`) | **PASS** | `1 migration found in prisma/migrations — Database schema is up to date!` |
| Chạy seed dữ liệu lên DB thật | `npm run db:seed --workspace=server` | **PASS** | `Database Seeding Completed Successfully in 0.86s!` — chạy đủ 14/14 bước seed lên PostgreSQL. *(Lưu ý: gọi trực tiếp `server\node_modules\.bin\prisma.cmd db seed` sẽ báo `'tsx' is not recognized` vì `tsx` nằm ở root `node_modules/.bin/`, cần chạy qua `npm run db:seed --workspace=server` hoặc có `PATH` tới root `node_modules/.bin`).* |

### 3.2. TypeScript Check (`shared` build + `server` + `prisma/seed.ts`)
1. **Build `shared` (`.\node_modules\.bin\tsc.cmd -b shared`)**:
   - Kết quả: **PASS** (exit code 0) — cập nhật lại `shared/dist/` vốn bị cũ từ trước, xử lý dứt điểm toàn bộ **Nhóm C (14 lỗi)** và **Nhóm B (12 lỗi)** ở lượt kiểm tra đầu.
2. **`server` + `prisma/seed.ts` (`.\node_modules\.bin\tsc.cmd --noEmit --project server\tsconfig.json`)**:
   - `server/prisma/seed.ts`: **0 lỗi (PASS)** sau khi thêm `requireSeedId` và mở `include: ["src/**/*", "prisma/seed.ts"]` với `rootDir: "."` trong `server/tsconfig.json`.
   - Phần code nghiệp vụ `server/src/` còn **47 lỗi TypeScript** (giảm từ 72 → 47, toàn bộ được **skip không sửa** theo thống nhất):
     - **Nhóm A — Dùng field đã xóa khỏi `*.model.ts` (10 lỗi)**:
       - `server/src/modules/bookings/reservations/repository/reservations.mock.repo.ts` (L143): 2 lỗi (`TS2353`, `TS2339` — vẫn gán/đọc `connectorId`).
       - `server/src/modules/bookings/reservations/reservations.service.ts` (L175, L183): 3 lỗi (`TS2339` — đọc `connectorId`).
       - `server/src/seed/demoData.ts` (L41–43, L154, L166): 5 lỗi (`TS2353` — `compatibleConnectorType` x3, `connectorId` x2).
     - **Nhóm D — Lỗi pre-existing trong code thực thi BE (36 lỗi)**:
       - *Cụm 1 — Sai relative import path trong `dispatch.repo.ts` (5 lỗi `TS2307`) & kéo theo mất type `IBaseRepository` ở `dispatch.service.ts` (15 lỗi `TS2339`/`TS7006` = 20 lỗi)*: `server/src/modules/dispatch/repository/dispatch.repo.ts` (L1–5) thiếu một cấp `../`, làm `IDispatchRepository` mất `findAll`/`create`/`findById`/`update` và biến tham số callback ở `dispatch.service.ts` thành `implicit any`.
       - *Cụm 2 — Thiếu file `.d.ts` cho JS module `EventBus.js` (4 lỗi `TS7016`)*: tại `reservations.service.ts` (L13), `trips.service.ts` (L7), `dispatch.service.ts` (L18), `hubs.service.ts` (L18) do `tsconfig.base.json` bật `strict: true` (`noImplicitAny`).
       - *Cụm 3 — Vi phạm strict flags của `tsconfig.base.json` (12 lỗi)*:
         - `exactOptionalPropertyTypes: true` (5 lỗi `TS2375`/`TS2379` — truyền `T | undefined` vào optional property `prop?: T`): `dispatch.controller.ts` (L45), `hubs.controller.ts` (L48), `hubs.service.ts` (L376), `trips.mock.repo.ts` (L40), `trips.service.ts` (L80).
         - `strictNullChecks` / `noUncheckedIndexedAccess` (4 lỗi): `TS2322` (`null` vs `undefined` ở `reservations.service.ts` L115); `TS2532` (object có thể `undefined` ở `reservations.service.ts` L364, `trips.service.ts` L255–256).
         - `noUnusedLocals: true` (3 lỗi `TS6133`): `ParkingSpaceStatus` & `HubErrorCode` không dùng ở `reservations.service.ts` (L27, L29); `maintenanceIncidents` không dùng ở `state.ts` (L15).
     - **Lỗi thiếu member trong union `ErrorCode` ở `shared` (1 lỗi)**:
       - `server/src/modules/maintenance/maintenance.service.ts` (L85): `TS2345` — `MaintenanceErrorCode` chưa được liệt kê vào `export type ErrorCode = ...` trong `shared/src/domain/error-codes.ts` (L84–93).

### 3.3. Test Flows của các module nghiệp vụ
- Theo xác nhận, các integration test của module nghiệp vụ (`test-ui03-hubs-flow.js`, `test-ui17-maintenance-flow.js`, v.v.) **được bỏ qua (ignored/skipped)** trong lượt verify hạ tầng DB này vì các module nghiệp vụ đó vẫn đang chạy trên mock/code thực thi cũ chưa đồng bộ. *(Lần chạy baseline trước đó ghi nhận cả 2 đều fail ở Step 2: `test-ui03` L43 `body.data.hubs[0]` undefined; `test-ui17` L44 `first.equipmentId` trả `'-'` thay vì `'CP-01'`).*


