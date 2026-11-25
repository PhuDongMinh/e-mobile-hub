# API và dependency — giai đoạn 1–3

Prefix mặc định `/api/v1`. Giai đoạn 1 login/sync, giai đoạn 2 mượn xe và giai đoạn 3 thêm đỗ/sạc/issue.

## Auth và sync đang dùng

| API | Contract tool kiểm tra | Lưu ý |
|---|---|---|
| POST /auth/login | success/data.token, user.id/email/role=STUDENT | Không dùng demo-login, không tự tạo tài khoản, login sai không retry. |
| GET /auth/me | Đúng ID/email/role của account được gán | GET 401 re-login một lần; không có refresh endpoint. |
| GET /hubs | Mảng hub có id/name | Dùng kiểm tra truy cập/dữ liệu hub, chưa chọn hành trình. |
| GET /vehicles/reservations?status=active&page=N&limit=100 | items/pagination, reservationId, userId, vehicle.id, status, heldUntil | Kiểm tra userId; đọc list có thể dọn hold hết hạn theo logic backend. |
| GET /trips/active | null hoặc tripId/vehicle.id/status=ONGOING | Endpoint scoped theo token; response không có userId để xác minh độc lập. |
| GET /parking/reservations?page=N&limit=100 | id, bookingCode, hubId, slotId, status | Backend scope STUDENT theo token, không có userId trong DTO; chỉ hiện DIRECT_PARKING, ẩn CHARGING_BUNDLE. |
| GET /charging/reservations?page=N&limit=100 | reservationId, id=bookingCode, userId/source, hubId/chargerId/status, session/link IDs | Backend chỉ trả MY_EV và loại PENDING; giữ parkingReservationId/parkingBookingCode từ charging thay vì đặt/sync bundle đỗ riêng. |

Pagination phải có page đúng và hasNextPage boolean; nếu còn trang nhưng rỗng, ID trùng hoặc quá maxPages thì thất bại. Chỉ công bố snapshot sau khi đọc đủ tất cả endpoint, không tuyên bố đây là snapshot transaction. Busy là có hold/trip/parking/charging active nhìn thấy qua các API này; không đủ bằng chứng để khẳng định không có mọi loại trạng thái ẩn.

Nguồn: [auth](../../server/src/modules/auth/auth.routes.ts), [vehicle DTO](../../server/src/modules/vehicles/vehicle.dto.ts), [trip DTO](../../server/src/modules/bookings/trips/trip.dto.ts), [parking service](../../server/src/modules/parking/parking.service.ts), [charging service](../../server/src/modules/charging/charging.service.ts).

## Luồng ghi hiện có và phần triển khai sau

| Nhóm | Endpoint đã có | Điều kiện/điểm cần chú ý |
|---|---|---|
| Xe chung (đã làm) | POST /vehicles/reservations; POST /vehicles/pickup; PATCH /vehicles/reservations/:reservationId/cancel | Đặt bằng vehicleId/pickupHubId/destinationHubId; nhận bằng reservationId/vehicleCode/destinationHubId. Phân biệt hold và trip. |
| Trả xe (đã làm) | GET /trips/:tripId/return-checks; POST /trips/:tripId/return | Tool gửi returnHubId/parkingSpaceId; không gửi endBatterySoc. Đã sửa cả return-checks và transaction để lọc loại xe tương thích với chỗ đỗ. |
| Đỗ xe | GET /parking/availability; POST /parking/reservations; POST /parking/reservations/:bookingCode/check-in, /end, /cancel, /extend, /time | Dùng bookingCode cho thao tác. Policy hiện tại tối thiểu 30 phút, tối đa thông thường 4 giờ; check-in theo cửa sổ/grace, một số loại bay có policy riêng. |
| Sạc | GET /charging/availability; POST /charging/reservations; POST /charging/reservations/:id/plug-in, /stop, /cancel; PATCH /charging/reservations/:id/schedule | Phân biệt reservation ID, bookingCode và chargingSessionId; xác minh bundle và cửa sổ đỗ/sạc ở từng bước. |
| Sự cố | POST /incidents và GET /incidents/mine | Dùng ID tài nguyên từ hành trình vừa kết thúc và kiểm tra hiện còn rảnh. Xác minh người báo, tài nguyên và tham chiếu run qua danh sách của người báo. Backend có thể khóa thiết bị. |

Chi tiết đỗ trực tiếp hiển thị check-in/check-out theo session. Booking đỗ đi kèm sạc được quản lý bởi luồng sạc. `GET /charging/reservations/:id` trả `linkedParking` gồm trạng thái đã lưu, loại xe và dấu check-in/check-out. Tool kiểm tra cùng một booking đỗ qua các lần đổi lịch, plug-in và stop hoặc hủy, kèm ID phiên sạc riêng.

Nguồn: [vehicle routes](../../server/src/modules/vehicles/vehicle.routes.ts), [trip routes](../../server/src/modules/bookings/trips/trips.routes.ts), [parking routes](../../server/src/modules/parking/parking.routes.ts), [charging routes](../../server/src/modules/charging/charging.routes.ts), [incident DTO](../../server/src/modules/incidents/incident.dto.ts), [policy](../../server/src/core/configs/config.ts).

## Worker, thời gian và khả năng quan sát

- Server khởi động ParkingSweeperWorker và ChargingWorker trừ khi ENABLE_WORKERS=false. Parking mặc định 60 giây, charging theo policy/default 60 giây. No-show phải chờ đúng cửa sổ nghiệp vụ và chu kỳ worker; không giả thời gian bằng cách chỉ rút ngắn duration k6.
- Chi tiết sạc có thể tự xử lý quá hạn khi được đọc. Khi test no-show, k6 chỉ đọc danh sách sau hạn và chờ thấy trạng thái `EXPIRED` đã lưu trước khi gọi chi tiết. Nếu quá thời gian quan sát mà chưa thấy, lượt chạy báo `EXPIRY_NOT_OBSERVED`.
- Vehicle hold hết hạn có xử lý lazy trong vehicle service. Việc GET có side effect này là hành vi backend hiện tại, không phải tool ghi SQL.
- Backend vẫn dùng Date/new Date; JWT/HTTP timeout/latency dùng giờ thực. Chưa inject shared business clock hoặc tích hợp simulator xe mới.
- Telemetry/pin/GPS thuộc backend/simulator xe. Ride chờ estimatedDistanceKm/speed theo giờ thực; không tạo telemetry hay chứng minh vị trí GPS. Return-checks hiện vẫn đặt geofence/lock=true trong service, chưa phải kiểm tra IoT thực.
- Giai đoạn 2 sửa predicate allowedVehicleType trong repository trả xe và truyền category vào return-checks. Không thay schema/seed/policy. API smoke xác minh vehicle/hold/trip và chỗ trả; validator toàn hệ thống vẫn cần evidence mạnh hơn khi tài nguyên được người khác dùng lại ngay.
- Smoke contention có cảnh báo deprecation từ pg về query đồng thời trên cùng client; các request/check vẫn đạt. Cần truy vết luồng transaction/adapter trước khi nâng pg lên phiên bản loại bỏ hành vi này; chưa sửa trong giai đoạn 2.
- Quyền và transaction phải được kiểm chứng với API/DB thật trong giai đoạn 2–4; danh sách endpoint ở đây không chứng minh đúng contention hay giải phóng tài nguyên.

Nguồn: [server startup](../../server/src/server.js), [parking worker](../../server/src/modules/parking/parking.worker.ts), [charging worker](../../server/src/modules/charging/charging.worker.ts), [vehicle service](../../server/src/modules/vehicles/vehicle.service.ts).
