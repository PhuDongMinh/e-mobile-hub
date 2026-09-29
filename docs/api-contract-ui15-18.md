# API Contract UI-15 đến UI-18 (Charging Policy, Simulation & Maintenance)

**Note:** UI-15, UI-16 là của System Operator, UI-17, UI-18 là của Maintenance.

---

## 1. Cấu hình chính sách sạc (UI-15)
*(Ref figma: UI-15 — Charging Policy)*

Chỉnh chính sách sạc: ưu tiên sạc, ngưỡng pin, khung giờ.

### 1.1 Lấy list policy
- **Method:** `GET /api/charging/policies`
- **Params:** ko cần truyền gì
- **Response:**

```json
{
  "status": "success",
  "data": [
    {
      "id": "POL-001",
      "name": "Default policy",
      "isActive": true,
      "startTime": "00:00",
      "endTime": "23:59"
    },
    {
      "id": "POL-004",
      "name": "Evening peak priority",
      "isActive": false,
      "startTime": "16:00",
      "endTime": "20:00"
    }
  ]
}
```

### 1.2 Xem chi tiết 1 policy
- **Method:** `GET /api/charging/policies/:policyId`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "POL-004",
    "name": "Evening peak priority",
    "isActive": false,
    "startTime": "16:00",
    "endTime": "20:00",
    "days": ["Mon", "Tue", "Wed", "Thu", "Fri"],
    "priority": "battery_first", // fifo | battery_first | departure_first
    "minimumVehicleBatteryPercent": 30, // pin dưới 30% thì được ưu tiên sạc trước
    "maximumConcurrentSessions": 12 // số xe sạc cùng lúc tối đa / hub
  }
}
```

### 1.3 Tạo / sửa policy
- **Tạo:** `POST /api/charging/policies`
- **Sửa:** `PATCH /api/charging/policies/:policyId` (chỉ gửi field nào đổi)
- **Body:**

```json
{
  "name": "Evening peak priority",
  "startTime": "16:00",
  "endTime": "20:00",
  "days": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "priority": "battery_first",
  "minimumVehicleBatteryPercent": 30,
  "maximumConcurrentSessions": 12
}
```

- **Response:** trả về policy như 1.2

### 1.4 Bật / tắt policy
- **Bật:** `POST /api/charging/policies/:policyId/activate`
- **Tắt:** `POST /api/charging/policies/:policyId/deactivate`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "POL-004",
    "isActive": true
  }
}
```

Chỉ 1 policy được bật cùng lúc: bật cái mới thì cái đang bật tự tắt. Tắt hết thì BE dùng `Default policy`.

---

## 2. Mô phỏng What-if (UI-16)
*(Ref figma: UI-16 — What-if Simulation)*

Chạy thử mạng lưới trong n ngày (mỗi ngày 24 giờ) để xem chỗ nào bị quá tải, ko đụng vào data thật (UC-14).

### 2.1 Tạo mô phỏng
- **Method:** `POST /api/simulations`
- **Body:**

```json
{
  "name": "Exam week surge",
  "days": 3, // số ngày mô phỏng
  "chargingPolicyId": "POL-004" // ko gửi thì dùng policy mặc định
}
```

- **Response:** BE tạo luôn seed + test case bất thường (thiếu xe, hub đầy, trụ sạc hỏng…) để user xem trước khi chạy

```json
{
  "status": "success",
  "data": {
    "id": "SIM-0143",
    "name": "Exam week surge",
    "days": 3,
    "chargingPolicyId": "POL-004",
    "status": "ready", // ready | running | paused | completed | stopped | failed
    "seed": 58213,
    "testCases": [
      {
        "day": 1,
        "hour": 17,
        "type": "vehicle_shortage", // vehicle_shortage | hub_full | charger_broken | hub_unavailable | demand_spike
        "hubId": "HUB-03"
      }
    ]
  }
}
```

### 2.2 Tạo lại test case (ko ưng bộ cũ)
- **Method:** `POST /api/simulations/:simulationId/regenerate`
- **Response:** giống 2.1, đổi `seed` với `testCases`

### 2.3 Chạy / tạm dừng / dừng
- **Chạy (hoặc chạy tiếp):** `POST /api/simulations/:simulationId/start`
- **Tạm dừng:** `POST /api/simulations/:simulationId/pause`
- **Dừng hẳn:** `POST /api/simulations/:simulationId/stop`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "SIM-0143",
    "status": "running",
    "currentDay": 1,
    "currentHour": 9
  }
}
```

### 2.4 Xem kết quả
- **Method:** `GET /api/simulations/:simulationId/results`
- **Response:** Dừng giữa chừng thì chỉ trả kết quả tới giờ đã chạy xong

```json
{
  "status": "success",
  "data": {
    "id": "SIM-0143",
    "status": "completed",
    "summary": {
      "totalTrips": 1840,
      "vehicleShortageHours": 6,
      "chargingQueueAvgMinutes": 12,
      "incidents": 9
    },
    "daily": [
      { "day": 1, "totalTrips": 610, "incidents": 3 }
    ],
    "recommendations": [
      "Điều thêm 5 xe từ HUB-02 sang HUB-03 lúc 16:00-18:00"
    ]
  }
}
```

---

## 3. Danh sách việc được giao (UI-17)
*(Ref figma: UI-17 — Assigned Tasks)*

### 3.1 Lấy list task của mình
- **Method:** `GET /api/maintenance/tasks`
- **Query:** (ko bắt buộc)
  - `status`: `assigned` | `in_progress` | `completed` (tab user đang chọn)
- **Params:** lấy theo token, BE chỉ trả task giao cho user đó
- **Response:**

```json
{
  "status": "success",
  "data": [
    {
      "id": "TASK-001",
      "title": "Inspect charger C-03",
      "hubName": "Campus Core Hub",
      "priority": "high", // low | medium | high | critical, để tô màu UI
      "status": "assigned",
      "assignedAt": "2026-09-25T14:25:00+07:00"
    }
  ]
}
```

---

## 4. Chi tiết task & cập nhật trạng thái (UI-18)
*(Ref figma: UI-18 — Task Detail)*

### 4.1 Xem chi tiết task
- **Method:** `GET /api/maintenance/tasks/:taskId`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "TASK-001",
    "title": "Inspect charger C-03",
    "description": "Dây sạc bị hỏng, ko nhận xe.",
    "hubName": "Campus Core Hub",
    "equipmentId": "C-03",
    "incidentId": "IR-2048", // report sự cố gốc
    "priority": "high",
    "status": "assigned",
    "photos": ["https://.../ir-2048-1.jpg"], // ảnh user chụp lúc report
    "notes": [
      { "text": "Đã tới hub", "createdAt": "2026-09-25T15:05:00+07:00" }
    ]
  }
}
```

### 4.2 Cập nhật trạng thái
- **Method:** `PATCH /api/maintenance/tasks/:taskId/status`
- **Body:**

```json
{
  "status": "in_progress", // accepted | in_progress | blocked | completed
  "note": "Đang thay dây sạc"
}
```

- Nhận task: `assigned` → `accepted`, bắt đầu làm: → `in_progress`, kẹt (thiếu đồ…): → `blocked`, xong: → `completed`
- Lúc gửi `completed` thì `note` là kết quả sửa, bắt buộc phải có
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "TASK-001",
    "status": "in_progress",
    "updatedAt": "2026-09-25T15:10:00+07:00"
  }
}
```

---

P/s: Có gì hú mình sửa lại nha. Cảm ơn!
