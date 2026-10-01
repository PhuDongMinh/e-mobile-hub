# Báo cáo Triển khai Giai đoạn 0: Cấu trúc Database & API

## Các module đã thực hiện
1. Cấu hình Typescript cho dự án (theo kiến trúc Monorepo)
2. Triển khai DB Schema -> TypeScript Models
  - Các schema được implement thành các file model.ts trong các modules tương ứng
  - Enum được implement vào shared 
3. Test luồng đơn giản cho UC-VehicleReservation (ReserveVehicle)

## Nghiệm thu & Kiến trúc
### 1. Folder Architecture (Tầng Server)
```text
server/src/
├── core/                  # Các thành phần cốt lõi của hệ thống
│   └── interfaces/        # Chứa Base Interfaces (ví dụ: IBaseRepository)
├── modules/               # Nơi chứa toàn bộ Business Logic (Domain-Driven Design)
│   ├── bookings/          # Domain quản lý các giao dịch sử dụng (Đặt chỗ, Chuyến đi...)
│   │   ├── reservations/  # Sub-domain: Logic liên quan đến giữ chỗ (Vehicle, Parking, Charging)
│   │   ├── sessions/      # Sub-domain: Logic phiên sử dụng (Đang sạc, Đang đỗ)
│   │   └── trips/         # Sub-domain: Các chuyến đi thực tế của hệ thống
│   ├── vehicles/          # Domain quản lý xe, trạng thái pin, vị trí...
│   ├── hubs/              # Domain quản lý trạm, hạ tầng vật lý
│   └── (auth, incidents, dispatch...) 
├── realtime/              # Phụ trách kết nối WebSockets, Telemetry Logs thời gian thực
├── seed/                  # Chứa dữ liệu mồi (demoData.ts) khởi tạo trạng thái ban đầu
└── state/                 # Nơi lưu trữ Mock Database
    └── memory/            # state.ts (Đóng vai trò là thanh RAM lưu In-Memory data)
```

### 2. Lưu ý về phiên bản Implementation hiện tại
- **Chuyển đổi Dần dần (Incremental Migration):** Hệ thống đang trong giai đoạn "bán chuyển đổi". Chỉ những module cần phục vụ trực tiếp cho luồng mẫu (Vehicles, Bookings) mới được chuyển đổi hoàn toàn sang Typescript (`.ts`). Các module cũ vẫn tạm giữ định dạng `.js` (như `app.js`, `server.js`) nhằm tránh vỡ hệ thống và đứt gãy luồng test.
- **Triết lý Repository Pattern & Khả năng Scale-up:**
  - **Giai đoạn 0** sử dụng In-Memory (`MockRepository`) để giúp team Frontend có ngay API tích hợp và chốt API Contract (Giao kèo dữ liệu).
  - Tất cả các Repository hiện tại đều implement từ một `Interface` trừu tượng (`IBaseRepository`).
  - **Tương lai (Giai đoạn 1):** Khi lắp ORM (Prisma) và PostgreSQL vào, hệ thống chỉ cần sinh thêm class `PrismaRepository` và chèn vào vị trí của Mock Repo hiện tại. Tầng `Service` và `Controller` sẽ **hoàn toàn không phải sửa một dòng code nào**. Thiết kế này đáp ứng chuẩn nguyên tắc Dependency Inversion trong SOLID.

### 3. API Contract (Mock) - Luồng Vehicle Reservation
**Endpoint:** `POST /api/bookings/reservations/vehicles`

**Request Payload:**
```json
{
  "userId": "user-student-1",
  "vehicleId": "vehicle-1",
  "pickupHubId": "hub-1",
  "destinationHubId": "hub-2"
}
```

**Response (201 Created):**
```json
{
  "success": true,
  "message": "Vehicle reserved successfully",
  "data": {
    "id": "a85ba247-a8b2-4622-b6fa-1c435268cec4",
    "userId": "user-student-1",
    "vehicleId": "vehicle-1",
    "pickupHubId": "hub-1",
    "destinationHubId": "hub-2",
    "status": "PENDING",
    "startTime": "2026-10-01T04:21:44.200Z",
    "endTime": "2026-10-01T04:36:44.200Z",
    "createdAt": "2026-10-01T04:21:44.200Z",
    "updatedAt": "2026-10-01T04:21:44.200Z"
  }
}
```

### D. Kết quả chạy thử API
![alt text](image.png)
