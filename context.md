# Bối cảnh review E-Mobile Hub và tool mô phỏng sinh viên

Ngày cập nhật: 22/11/2026, múi giờ Asia/Ho_Chi_Minh. Commit tham chiếu lúc khảo sát: `28bb311`.

## 1. Tôi muốn bạn review điều gì?

Tôi đang phát triển **E-Mobile Hub**, một dự án đại học mô phỏng hệ thống xe điện dùng chung, bãi đỗ và sạc thông minh tại khu đô thị Đại học Quốc gia TP.HCM, thường gọi là Làng Đại học.

Tôi muốn bạn phản biện:

1. Kiến trúc tổng thể hiện tại và cách phân chia trách nhiệm giữa frontend, backend, database và các thành phần realtime.
2. Ý tưởng, tính khả thi và kiến trúc của **tool mô phỏng sinh viên gọi API** sắp xây dựng.
3. Cách chuẩn bị **Clock dùng chung**, chạy thời gian thực trước và bổ sung tua nhanh sau.
4. Những thay đổi backend thực sự cần thiết trước khi mô phỏng vài trăm đến khoảng 2.000 sinh viên.
5. Các rủi ro về tính đúng đắn nghiệp vụ, đồng thời, hiệu năng và dữ liệu khi chạy lâu.

Hãy review thiết kế trước, chưa viết implementation. Hãy chỉ ra điểm chưa hợp lý và đề xuất cách đơn giản hơn nếu phù hợp, thay vì mặc nhiên đồng ý với mọi đề xuất bên dưới.

**Giới hạn bằng chứng:** tài liệu này tổng hợp việc đọc các file liên quan trong repo và các quyết định đã thảo luận. Đây chưa phải audit toàn bộ mã nguồn hoặc kết quả benchmark. Nếu chỉ nhận được `context.md`, hãy đánh giá ở mức thiết kế và chỉ rõ chỗ cần xem thêm code. Các đường dẫn dưới đây là vị trí để đối chiếu khi có repo, không phải khẳng định bạn đã đọc các file đó.

## 2. Trạng thái hiện tại và quyết định đã chốt

| Hạng mục | Trạng thái |
|---|---|
| Frontend React và backend Express | Đã có implementation |
| Schema, migrations và các repository Prisma cho nghiệp vụ chính | Đã có |
| Bộ seed tĩnh 8 hub, 4.000 xe, chỗ đỗ và trụ sạc | Đã có |
| 2.000 tài khoản sinh viên mô phỏng viết trực tiếp trong `users.ts` | Đã có trong source |
| Tool sinh viên tại `tools/student-simulator/` | Mới đề xuất, chưa tạo |
| `Clock` dùng chung tại `shared/src/time/` | Đã thống nhất ý tưởng, chưa triển khai |
| Viết lại simulator xe để dùng dữ liệu và trạng thái hệ thống thật | Sẽ làm sau |
| Thời gian thực 1:1 cho bản đầu | Đã chốt |
| Tua nhanh toàn hệ thống | Yêu cầu tương lai |
| Lịch học/lịch sinh hoạt chi tiết cho từng sinh viên | Không phải yêu cầu của tool hiện tại |
| Hành vi ngẫu nhiên theo nhóm, có trạng thái và thời gian chờ | Đã chốt hướng thiết kế |

Không suy ra trạng thái database hiện tại chỉ từ seed: file đã sửa không đồng nghĩa đã được nạp vào DB. Lần chuẩn bị context này không đọc hoặc thay đổi database và không chạy kiểm thử tải.

## 3. Repo và công nghệ hiện có

```text
e-mobile-hub/
├── package.json
├── tsconfig.base.json
├── docker-compose.yaml
├── client/
├── server/
│   ├── src/
│   └── prisma/
├── shared/
├── realtime-service/
│   ├── simulator/
│   ├── processor/
│   ├── fake-azure/
│   └── azure/
└── docs/
```

- Root dùng npm workspaces, hiện gồm `client`, `server`, `shared`.
- Client: React 19, Vite 8, Tailwind CSS 4, React Router, Leaflet/React Leaflet, Socket.IO client.
- Server: Node.js, Express 5, JavaScript ESM kết hợp TypeScript, chạy bằng `tsx`; Socket.IO và Swagger/OpenAPI.
- Database: PostgreSQL 18; Prisma và `@prisma/adapter-pg` khai báo phiên bản `^7.10.1`, dùng `pg.Pool`.
- Root có TypeScript, `tsx` và các lệnh typecheck. Cấu hình TS bật strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` và các kiểm tra unused.
- Prisma Client được generate vào `server/src/generated/prisma/`, thư mục này được Git ignore.
- Các package trong `realtime-service/` hiện có package/lockfile riêng, chưa thuộc danh sách workspaces ở root.
- Root Docker Compose hiện khai báo database; chưa có bằng chứng triển khai nhiều backend instance/load balancer từ file này.

Điểm vào chính:

| File | Vai trò |
|---|---|
| `server/src/server.js` | Khởi động HTTP server và background workers |
| `server/src/app.js` | Mount API `/api/v1`, Swagger, Socket.IO và một số fallback |
| `server/src/composition-root.ts` | Ghép repository, service, controller, worker, router |
| `server/src/core/database/prisma.ts` | Prisma Client, PostgreSQL adapter và connection pool |
| `server/prisma/schema.prisma` | Mô hình dữ liệu |
| `server/src/core/configs/config.ts` | Cấu hình auth, parking, charging, no-show |
| `client/src/app/router.jsx` | Router và phân quyền giao diện |
| `shared/package.json` | Các export dùng chung |

Luồng backend phổ biến là `route → controller → service → repository → Prisma/PostgreSQL`. `composition-root.ts` nối repository Prisma cho auth/users, hubs, vehicles, trips, parking, charging, incidents, dashboard, dispatch và maintenance.

**Tuy nhiên repo vẫn có phần cũ:** `app.js` khởi tạo `globalThis.__EMH_STATE__`, có fallback dashboard; module simulation có nhánh fallback; trang `UI16WhatIfSimulationPage.jsx` lưu phiên trong localStorage. Chưa có rà soát đầy đủ chứng minh mọi màn hình đều đọc database. Vì vậy cần đánh giá cả kiến trúc thực tế lẫn phần đang chuyển đổi, không mặc định toàn hệ thống đã thống nhất PostgreSQL.

## 4. Miền nghiệp vụ và dữ liệu

Các vai trò chính:

- `STUDENT`: tìm hub, mượn xe, đặt chỗ đỗ/sạc, thực hiện các bước của phiên sử dụng, báo sự cố.
- `SYSTEM_OPERATOR`: vận hành toàn hệ thống.
- `HUB_OPERATOR`: vận hành hub được phân công.
- `MAINTENANCE_STAFF`: xử lý bảo trì.

Những model đáng chú ý:

- `User`, `Hub`, `VehicleType`, `Vehicle`, `ParkingSpace`, `ChargingPoint`.
- `VehicleReservation`, `Trip`.
- `ParkingReservation`, `ParkingSession`.
- `ChargingReservation`, `ChargingSession`, `SmartChargingPolicy`.
- `Incident`, `MaintenanceTask`, `MaintenanceTeam`.
- `DispatchOrder`, `DispatchOrderItem`, `SimulationScenario`.
- `VehicleTelemetryLog`, `HubStateLog`.

Các liên kết quan trọng cho review:

- Xe có hub hiện tại, pin, quãng đường, trạng thái và chỗ đỗ hiện tại. `Vehicle.currentParkingSpaceId` là unique.
- Chỗ đỗ có hub, số chỗ, loại xe cho phép, phân bổ `SHARED_ONLY`/`PRIVATE_ONLY`/`FLEXIBLE` và trạng thái. Cặp `(hubId, slotNumber)` unique.
- Điểm sạc liên kết tới một chỗ đỗ; `ChargingPoint.parkingSpaceId` unique. Cặp `(hubId, code)` unique.
- `Trip.reservationId` là bắt buộc và unique, tham chiếu `VehicleReservation`.
- `ParkingSession.parkingReservationId` là bắt buộc và unique.
- `ChargingSession.chargingReservationId` là bắt buộc và unique.
- Đặt sạc có thể liên kết đặt chỗ đỗ; `vehicleId` có thể null. Luồng xe cá nhân `MY_EV` không đồng nghĩa một xe thuộc đội xe dùng chung trong bảng `Vehicle`.
- Email và mã sinh viên có ràng buộc unique.
- Có bảng telemetry trong schema không có nghĩa luồng ghi telemetry/GPS từ simulator đến DB đã được tích hợp hoàn chỉnh.

## 5. Bộ seed hiện tại

Người phát triển yêu cầu **các bản ghi được khai báo trực tiếp trong file TypeScript**, dễ tìm và chỉnh sửa. Seed đọc các mảng để nạp database; không sinh đội xe/chỗ đỗ/trụ sạc bằng công thức lúc chạy.

Nguồn: `server/prisma/data/`; `seed-data.ts` re-export 17 tập dữ liệu, `seed.ts` thực hiện nạp DB.

| Tập dữ liệu | Số bản ghi trong source |
|---|---:|
| Hubs | 8 |
| Vehicle types | 3 |
| Vehicles | 4.000 |
| Parking spaces | 4.620 |
| Charging points | 320 |
| Users | 2.006 |
| Smart charging policies | 2 |
| Vehicle/parking/charging reservations | Mỗi loại 0 |
| Trips / parking sessions | Mỗi loại 0 |
| Dispatch orders / items | Mỗi loại 1 |
| Incidents | 11 |
| Maintenance tasks | 10 |
| Maintenance teams | 1 |

Tám hub phục vụ Bách Khoa CS2, KTX B, ga Đại học Quốc gia, KTX A, UIT, IU, USSH và Đại học Khoa học Sức khỏe. Mỗi hub có 500 xe, 40 điểm sạc và 550–600 chỗ đỗ. Chủ dự án chấp nhận một số cặp hub cách nhau dưới 1 km vì phục vụ các điểm đến khác nhau. Tọa độ có dữ liệu đối chiếu OSM trong `hub-site-evidence.json`; sức chứa là thông số mô phỏng.

Pool sinh viên trong `server/prisma/data/users.ts`:

- 2.000 sinh viên mới bên cạnh 6 tài khoản demo cũ.
- ID: `user-sim-student-0001` đến `user-sim-student-2000`.
- Email: `sim.student0001@hcmut.edu.vn` đến `sim.student2000@hcmut.edu.vn`.
- Mã sinh viên: `2610001` đến `2612000`.
- Role `STUDENT`, trạng thái `ACTIVE`, `blockedUntil: null`.
- Mật khẩu dùng thử chung: `StudentPassword123!`, lưu trong seed dưới dạng bcrypt hash.
- Tài khoản demo no-show cũ bị khóa tạm thời là fixture riêng, không thuộc pool mới.

Lệnh nạp seed từ root: `npm run db:seed --workspace server`.

Seed upsert theo ID; các tài nguyên lớn dùng batch trong `seed-resources.ts`; toàn bộ pipeline nằm trong transaction. Mảng reservation rỗng chỉ ngừng nạp fixture, không tự xóa mọi reservation đã có trong DB. Có một hành vi dọn dữ liệu cũ riêng trong `seed.ts`: xóa đặt sạc `MY_EV` đang `PENDING`; cần tính đến tác động này khi thiết kế reset/reseed.

Người phát triển đã yêu cầu làm rỗng các reservation trong source; trip và parking-session fixtures liên quan cũng đã được bỏ. Không được tự suy ra database hiện đang sạch. Tránh đề xuất reset toàn DB như bước mặc định để chạy tool, vì còn dữ liệu seed và dữ liệu thủ công khác.

## 6. Xác thực và API liên quan

Base URL local mặc định: `http://localhost:4000/api/v1`. Swagger tại `/api/docs`, JSON tại `/api/docs.json`.

- `POST /auth/login` nhận email/password, kiểm tra bcrypt, trạng thái user và trả token cùng user.
- Các request được bảo vệ dùng `Authorization: Bearer <token>` và middleware phân quyền.
- `POST /auth/demo-login` chuyển vào các tài khoản demo cố định theo role; không dùng nó để giả lập 2.000 danh tính khác nhau.
- `POST /auth/register` có validation domain `hcmut.edu.vn` hoặc `hcmussh.edu.vn`; việc tạo tài khoản cho tool đã được chuẩn bị bằng seed.
- Chưa thấy endpoint refresh token trong auth routes đã đọc. Thiết kế trước mắt là đăng nhập lại khi cần, có giới hạn thử lại.

Các endpoint đã thấy trong router, dùng làm bản đồ ban đầu; payload, quyền và precondition vẫn phải đọc DTO/controller/service khi triển khai:

| Nhóm | Endpoint tiêu biểu |
|---|---|
| Tìm hub/xe | `GET /hubs/search/vehicle`, `GET /hubs/:hubId/vehicles` |
| Tìm đỗ/sạc | `GET /hubs/search/parking-charging`, `GET /hubs/:hubId/parking-charging` |
| Đặt xe | `POST /vehicles/reservations`, `GET /vehicles/reservations` |
| Nhận/hủy xe | `POST /vehicles/reservations/:reservationId/pickup`, `PATCH /vehicles/reservations/:reservationId/cancel` |
| Chuyến đi | `GET /trips/active`, `GET /trips/:tripId/return-checks`, `POST /trips/:tripId/return` |
| Đặt chỗ đỗ | `GET /parking/availability`, `POST /parking/reservations` |
| Sử dụng chỗ đỗ | `POST /parking/reservations/:bookingCode/check-in`, `/end` |
| Thay đổi đặt đỗ | `POST /parking/reservations/:bookingCode/cancel`, `/time`, `/extend` |
| Đặt sạc | `GET /charging/availability`, `POST /charging/reservations` |
| Sử dụng sạc | `POST /charging/reservations/:id/plug-in`, `/stop`, `/cancel` |
| Đổi lịch sạc | `PATCH /charging/reservations/:id/schedule` |
| Báo sự cố | `POST /incidents`, `GET /incidents/mine` |

Lưu ý ID khác nhau: có API dùng reservation ID, có API dùng booking code. Không tự lấy ví dụ ID trong Swagger làm dữ liệu thực.

Ví dụ payload đã đọc:

```ts
// CreateVehicleReservationRequestDto
{ vehicleId: string; pickupHubId: string; destinationHubId: string }

// ConfirmReturnRequestDto: một số trường là optional
{ returnHubId: string; parkingSpaceId?: string; endBatterySoc?: number }

// CreateIncidentRequestDto: targetType và mô tả phải hợp lệ
{
  targetType: 'VEHICLE' | 'CHARGING_POINT' | 'PARKING_SPACE';
  targetId?: string;
  equipmentCode?: string;
  issueType?: string;
  title?: string;
  description: string;
}
```

Backend có error middleware trả dạng `{ success: false, code, message, details? }` với lỗi nghiệp vụ; lỗi không nhận diện trả HTTP 500. Cần phân loại dựa trên cả HTTP status và mã lỗi nghiệp vụ.

## 7. Thời gian, worker và concurrency hiện có

Những điều đã thấy trong code, chưa đủ để kết luận mọi luồng đều an toàn khi đồng thời:

- Vehicle service có kiểm tra user đã có hold/trip đang hoạt động và dùng hold đặt xe khoảng 15 phút.
- `reserveVehicleTx` trong vehicle Prisma repository claim xe bằng `updateMany` với điều kiện `status = AVAILABLE`, sau đó tạo reservation trong transaction. Nếu không claim được thì báo conflict.
- `createPlainReservationTx` của parking khóa hàng hub bằng `SELECT ... FOR UPDATE`, rồi kiểm tra overlap và quota trước khi tạo reservation. Đây cũng là điểm cần đo contention khi nhiều sinh viên tập trung vào một hub.
- Luồng bundle charging dùng transaction, kiểm tra overlap của parking và charger. Cần review tính nhất quán locking giữa đặt đỗ và đặt sạc; có transaction không tự chứng minh tránh được mọi race condition.
- Parking sweeper và charging worker chạy nền, mặc định khoảng 60 giây/lần. `ENABLE_WORKERS=false` tắt chúng ở lúc khởi động server.
- Service còn dùng `new Date()`/`Date.now()` trực tiếp; chưa inject Clock chung.
- Cấu hình hiện tại có parking/charging tối thiểu 30 phút, tối đa 4 giờ; parking có grace period 15 phút và các quy tắc no-show/quota khác.
- Charging có mô phỏng riêng: `simulatedPlugInSeconds: 30`, `simulatedSecondsPerPercent: 6`. Do đó chạy giờ thực không đồng nghĩa các hệ số pin/sạc hiện tại đã phản ánh tốc độ vật lý thực tế.
- Trip service hiện ước lượng quãng đường/pin khi trả xe; có nhận `endBatterySoc` optional. Một số return checks hiện cho `isWithinReturnZone` và `isVehicleLocked` bằng `true`. Cần phân biệt luồng nghiệp vụ này với xác minh GPS/khóa xe từ thiết bị thật.

Các file nên xem sâu: `vehicle.service.ts`, `vehicle.prisma.repo.ts`, `parking.service.ts`, `parking.prisma.repo.ts`, `charging.service.ts`, `charging.prisma.repo.ts`, `trips.service.ts` và hai worker tương ứng.

## 8. Simulator xe/realtime hiện tại

Luồng thiết kế hiện có trong `realtime-service/`:

```text
simulator → Azure Event Hub telemetry-in
          → Azure Stream Analytics
          → Event Hub telemetry-out
          → processor → SSE → dashboard riêng

Đường local/dự phòng: simulator → fake-azure → processor
```

- Simulator hiện gọi `generateWorld()` để tạo thế giới trong RAM; mặc định 3 hub × 3 xe/hub, 6 chỗ đỗ/hub. Đây chưa phải bộ dữ liệu 8 hub/4.000 xe trong PostgreSQL.
- Cấu hình hiện có tick 5 giây và `SIM_MINUTES_PER_TICK` mặc định 5 phút, tức đang có cơ chế tăng tốc riêng.
- Processor có store trong RAM, dashboard riêng cổng 7072, xử lý `state`/`alert`/`hub_stats` và đẩy SSE.
- Processor có thể gửi HTTP notification tới backend khi status/alert thay đổi; thay đổi pin/vị trí mỗi tick không tự động được gửi theo nhánh status-change đó.
- Không tìm thấy route backend tương ứng `/internal/v1/realtime/state-changes` và `/internal/v1/realtime/alerts` trong phạm vi source đã tìm. Cần xác nhận lại trước khi coi tích hợp đã hoạt động.
- README realtime ghi nhận `fake-azure` còn output contract cũ, processor có thể loại message thành `invalid`.

Người phát triển dự định **viết lại simulator xe sau**. Mục tiêu tương lai là xe di chuyển, tiêu hao pin và trạng thái quan sát được nhất quán với trip/vehicle trong hệ thống. Hiện chưa chốt cơ chế telemetry ingestion, quyền ghi trạng thái hoặc cách dashboard chính đọc vị trí toàn bộ xe.

## 9. Yêu cầu tool mô phỏng sinh viên mới

### Mục tiêu và cách hoạt động

Mô phỏng vài trăm đến vài nghìn sinh viên đang sử dụng hệ thống, ban đầu có pool 2.000 tài khoản. Sinh viên bắt đầu bằng đăng nhập, sau đó gọi các API thực tế. Hoạt động phải tạo trạng thái nghiệp vụ được backend lưu vào database.

Không cần đọc lịch học hoặc xây lịch sinh hoạt cá nhân chi tiết. Thay vào đó:

- Chọn nhóm hành vi ngẫu nhiên theo trọng số cấu hình.
- Chờ khoảng thời gian ngẫu nhiên giữa các bước và giữa các lượt.
- Giữ trạng thái và các ID trả về cho từng sinh viên.
- Chọn ngẫu nhiên bước tiếp theo trong những hành động phù hợp với trạng thái hiện tại.
- Có nhóm mượn xe chung, đỗ xe cá nhân, sạc xe cá nhân.
- Có các nhánh hủy, đổi lịch, gia hạn khi được hỗ trợ, đến trễ, không đến và báo sự cố.
- Không đến nghĩa là bỏ qua check-in/nhận xe rồi để backend xử lý hết hạn; không tự ghi reservation thành `EXPIRED`.
- Hết chỗ/hết xe có thể dẫn đến chọn tài nguyên khác, chờ hoặc bỏ lượt. API vẫn là nơi quyết định allocation.

Ví dụ một lượt: `login → tìm hub → tìm xe → đặt xe → chờ → nhận hoặc hủy/không đến → di chuyển → trả xe → nghỉ → lượt mới`.

Phần tool giữ token, trạng thái và lịch hành động trong RAM là bình thường; bản ghi nghiệp vụ thuộc backend/DB. Tool không tự cập nhật bảng reservation, trạng thái xe hoặc pin bằng SQL để làm cho hành trình thành công.

### Các điểm đã thống nhất hoặc đang đề xuất

- **Đã chốt:** mỗi sinh viên dùng tài khoản/token riêng; không dùng chung một tài khoản demo cho mọi người.
- **Đã chốt:** thời gian thực trước, có Clock chung để chuẩn bị tua nhanh.
- **Đề xuất:** TypeScript + Node.js CLI, dùng HTTP bất đồng bộ; ban đầu một process.
- **Đề xuất:** mỗi sinh viên mặc định chỉ thực hiện một bước tại một thời điểm; concurrency là giữa các sinh viên.
- **Đề xuất:** ramp-up, khoảng chờ, giới hạn request đang xử lý và giới hạn request/giây được cấu hình riêng.
- **Đề xuất:** random seed để lặp lại cách chọn hành vi. Kết quả tranh chấp và thứ tự response vẫn có thể khác nhau giữa các lần chạy.
- **Đề xuất:** mỗi request có timeout; retry hữu hạn. POST tạo tài nguyên timeout cần reconcile qua API trước khi retry vì server có thể đã commit.
- **Đề xuất:** đọc trạng thái active của tài khoản sau login để tránh bắt đầu một lượt mới trong khi lượt cũ còn tồn tại.
- **Đề xuất:** phiên đầu hoạt động được khi chưa viết lại simulator xe: dùng thời lượng di chuyển ước tính để lên lịch trả xe. Sau này chuyển sang chờ tín hiệu đến đích/trạng thái có thẩm quyền.
- **Đề xuất:** báo sự cố gắn với tài nguyên sinh viên đang tương tác; cần quyết định quan hệ giữa sự cố do sinh viên báo và fault thực tế của simulator xe tương lai.

## 10. Kiến trúc tool được đề xuất để review

```text
shared/src/time/                     # Chưa tồn tại
├── clock.ts
└── real-clock.ts

tools/student-simulator/             # Chưa tồn tại
├── package.json
├── tsconfig.json
├── .env.example
├── config/default.ts
├── scripts/export-accounts.ts
├── src/
│   ├── main.ts
│   ├── runner.ts
│   ├── engine/
│   │   ├── student.ts
│   │   ├── scheduler.ts
│   │   ├── random.ts
│   │   └── limiter.ts
│   ├── behaviors/
│   │   ├── shared-ride.ts
│   │   ├── parking.ts
│   │   ├── charging.ts
│   │   └── incident.ts
│   ├── api/
│   │   ├── client.ts
│   │   ├── auth.ts
│   │   ├── vehicles.ts
│   │   ├── parking.ts
│   │   ├── charging.ts
│   │   ├── trips.ts
│   │   └── incidents.ts
│   └── reporting/
│       ├── events.ts
│       ├── metrics.ts
│       └── summary.ts
├── tests/
└── output/                          # Gitignored
```

Trách nhiệm dự kiến:

| Thành phần | Trách nhiệm |
|---|---|
| Main/config | Validate tham số, chọn môi trường, cấu hình và tài khoản |
| Runner | Khởi tạo run, ramp-up, điều khiển dừng và tổng kết |
| Student | Token, trạng thái hiện tại, các ID nghiệp vụ, hành động tiếp theo |
| Scheduler | Dùng Clock để phân phối các hành động đến hạn |
| Behaviors | Chọn bước, nhánh xác suất và thời gian chờ theo response |
| Limiter | Kiểm soát số request đồng thời và tốc độ phát request |
| API client | HTTP, auth, parse response, timeout, phân loại lỗi, request correlation |
| Reporting | Ghi event theo luồng và tổng hợp thống kê |

Scheduler nên hỗ trợ hẹn giờ theo thời điểm `nextActionAt`, tránh vòng lặp bận. Cần review có cần priority queue ngay ở quy mô 2.000 actor hay một cách đơn giản hơn đủ dùng. Nếu limiter gây backlog, phải đo số hành động chờ và độ trễ lịch; không âm thầm xem chúng là tải đã phát thành công.

`export-accounts.ts` dự kiến chỉ xuất ID/email của các account đã khai báo trong `users.ts` sang manifest local. Nó không tạo account trong DB. Runtime tool đọc manifest và lấy mật khẩu dùng thử từ cấu hình môi trường. Cần review cách tránh phụ thuộc runtime vào Prisma generated client của server chỉ để đọc danh sách account.

Khi triển khai, thêm `tools/student-simulator` vào root workspaces và thêm export time vào `shared/package.json`; hiện những thay đổi này chưa có. Tên lệnh dự kiến là `students:prepare` và `students:simulate`, chưa phải lệnh đang chạy được.

Ví dụ cấu hình minh họa, chưa phải mức tải đã kiểm chứng hoặc thông số chốt:

```ts
{
  students: 1000,
  durationMinutes: 60,
  rampUpSeconds: 120,
  randomSeed: 261,
  maxInFlightRequests: 100,
  maxRequestsPerSecond: 150,
  thinkTimeSeconds: [10, 60],
  behaviorWeights: { sharedRide: 50, parking: 30, charging: 20 },
}
```

Tỷ lệ hủy/đổi lịch/no-show/sự cố sẽ nằm trong cấu hình từng nhóm. Cần xác định rõ tỷ lệ tính trên lượt hành vi hay số người, và một sinh viên có thể đổi nhóm giữa các lượt như thế nào.

## 11. Clock và ranh giới thời gian

Clock dùng chung là hướng thiết kế đã chốt, nhưng chưa quyết định đầy đủ interface và triển khai.

- Bản đầu: thời gian nghiệp vụ chạy 1:1 với giờ thực. Các process có thể cùng dùng implementation `RealClock` từ module shared.
- Scheduler và simulator tính hành động/chuyển động theo thời gian đã trôi qua, không gắn cố định quãng đường/pin vào số tick.
- Tua nhanh sau này cần một nguồn thời gian mô phỏng thống nhất cho backend, tool và simulator; cùng import một interface không tự đồng bộ đồng hồ giữa process.
- Giờ mô phỏng áp dụng cho hạn đặt chỗ, check-in, no-show, chuyến đi, tiến độ sạc và lịch hành động.
- Timeout HTTP, tốc độ request trên mạng, đo latency, JWT và các cơ chế kỹ thuật khác tiếp tục dùng giờ thực.
- Cần phân biệt business timestamps với audit/DB default timestamps, xử lý worker khi thay đổi tốc độ và tránh nhân tốc độ hai lần với công thức sạc đang có.
- Phải làm rõ pause nghĩa là gì khi request/transaction đang chạy. Chưa có yêu cầu tua ngược dữ liệu đã commit.

Xin đề xuất phần tối thiểu nên chuẩn bị ngay và phần có thể để sau, để bản chạy giờ thực không bị biến thành một hệ thống điều phối phân tán quá sớm.

## 12. Đo tải, tính đúng đắn và giới hạn kỳ vọng

2.000 sinh viên hoạt động không đồng nghĩa 2.000 request/giây. Tải phụ thuộc thời gian chờ, số request mỗi bước, thời gian ở trong chuyến đi/phiên đỗ/sạc, phản hồi backend và các giới hạn phát tải.

Chưa có số đo chứng minh backend hoặc tool chịu được 2.000 sinh viên. Cần đo riêng tài nguyên tool và backend/DB, đặc biệt khi cùng máy. Việc login bcrypt hàng loạt cũng là một pha tải cần ramp-up và báo cáo riêng.

Các thống kê dự kiến:

- Số sinh viên mục tiêu/đã login/đang hoạt động, số lượt hành vi và request/giây thực tế.
- Request đang xử lý, backlog và độ trễ scheduler.
- Latency theo endpoint, p50/p95/p99, timeout và lỗi 5xx.
- Kết quả nghiệp vụ: hết xe/chỗ, xung đột, bị chặn no-show, trạng thái không hợp lệ; phân biệt từ chối đúng quy tắc với lỗi do tool gọi sai.
- Số reservation/trip/session tạo, hoàn tất, hủy, hết hạn và còn hoạt động lúc dừng.
- CPU/RAM, event-loop lag của tool; backend/DB metrics khi có cách đo phù hợp.

Output dự kiến cho mỗi run: `config.json` đã loại bí mật, `events.jsonl`, `summary.json`. Event gắn `runId`, actor, hành động, ID nghiệp vụ, thời gian và outcome; không ghi password/JWT. Ghi file theo luồng để lịch sử không làm tăng RAM mãi.

Một phản hồi 2xx không đủ chứng minh hệ thống đúng. Cần đề xuất cách kiểm tra allocation trùng, reservation overlap, capacity, ownership và tài nguyên bị giữ sau khi kết thúc. Có thể tách validator/snapshot ra khỏi runtime phát hành vi nếu hợp lý. Snapshot cuối không chứng minh mọi trạng thái trung gian đều đúng.

Khi kết thúc run: ngừng tạo hành vi mới, chờ request đang chạy theo timeout và báo các lượt còn dang dở. Với chỗ đỗ/sạc tối thiểu 30 phút hoặc chuyến đi dài, cần định nghĩa rõ run ngắn kết thúc như thế nào. Cleanup phải có phạm vi rõ và tránh xóa dữ liệu ngoài run; không biến mọi lần chạy seed thành reset toàn hệ thống.

Repo có `load_balancing_testing.md` mô tả hướng kiểm thử tải/correctness bằng k6, cùng một số test HTTP/service hiện có. Đây là một yêu cầu kiểm thử liên quan, không phải bằng chứng đã chạy benchmark hoặc đã có deployment nhiều backend instance. Hãy đánh giá tool Node.js này và k6 nên bổ trợ nhau như thế nào, tránh xây trùng mọi tính năng của một load-testing framework.

## 13. Tôi mong nhận được bản review theo cấu trúc sau

1. **Nhận định tổng thể:** kiến trúc hiện tại và hướng tool mới có phù hợp mục tiêu dự án không?
2. **Điểm hợp lý và vấn đề ưu tiên:** phân loại nghiêm trọng/cần làm sớm/có thể để sau; giải thích bằng tình huống cụ thể.
3. **Ranh giới trách nhiệm:** backend, tool sinh viên, simulator xe, realtime processor và Clock. Ai có quyền quyết định/ghi trạng thái nào?
4. **Kiến trúc tool đề xuất sau review:** vị trí trong repo, module tối thiểu, state machine, scheduler, limiter và luồng account/auth. Cấu trúc hiện đề xuất có quá nhiều file/lớp không?
5. **Concurrency và retry:** kiểm tra nào cần ở backend, kiểm tra nào thuộc tool; xử lý timeout sau commit, nhiều request cùng account và tranh tài nguyên.
6. **Thời gian:** thiết kế tối thiểu cho giờ thực; thay đổi thực sự cần khi chuyển sang tua nhanh; phần nào không nên dùng giờ mô phỏng.
7. **Tích hợp simulator xe tương lai:** cách bỏ bước hẹn giờ di chuyển ước tính, tránh hai bên cùng tính pin/ghi đè trạng thái và tránh lệch nguồn dữ liệu.
8. **Kế hoạch implementation từng bước:** từ vài sinh viên smoke test đến quy mô lớn hơn, với điều kiện hoàn thành rõ ràng. Đề xuất phép đo thay vì khẳng định hiệu năng chưa kiểm chứng.
9. **Những câu hỏi cần chốt với chủ dự án:** chỉ hỏi các vấn đề ảnh hưởng lớn đến kiến trúc hoặc tính đúng đắn.
10. **File cần đọc thêm:** nếu có repo, nêu đường dẫn và phát hiện cụ thể; nếu chỉ có context, liệt kê các file cần cung cấp theo thứ tự ưu tiên.

Ưu tiên thiết kế đủ đơn giản để một nhóm sinh viên có thể triển khai và vận hành local. Nếu đề xuất thêm Redis, Kafka, queue service, database mới hoặc nhiều process, hãy giải thích nhu cầu và chỉ ra điều kiện khiến giải pháp một process không còn đủ. Không coi mọi chi tiết của kiến trúc đề xuất ở trên là yêu cầu bất biến.
