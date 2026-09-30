# API Contract UI-11 đến UI-14 (Dashboard & Hub Explorer)

**Note:** Mình check theo figma mới nhất bản Mobile 2 nha. Các param và data trả về mình bóc ra từ UI luôn r đó. Bên BE xem ổn ko thì báo lại nha.

---

## 1. Màn hình chủ / Tìm xe & bãi đỗ (UI-11)
*(Ref figma: 00A, 00B, 00C)*

Gồm 2 API chính: 1 cái lấy mấy đơn đặt hiện tại của mình (đang giữ xe/đỗ xe), 1 cái lấy list hub gần đây.

### 1.1 Lấy đồ mình đang đặt (Active reservations)
- **Method:** `GET /api/reservations/active`
- **Params:** ko cần truyền gì, lấy token của user
- **Response:** (trả về cả 3 loại nếu có)

```json
{
  "status": "success",
  "data": {
    "vehicles": [
      {
        "id": "res-101",
        "vehicleId": "EB-2041",
        "hubName": "Campus Core Hub",
        "status": "reserved", // giữ chỗ chờ lấy
        "heldUntil": "2026-09-20T09:15:00Z"
      }
    ],
    "parking": [
      {
        "slotType": "standard",
        "hubName": "Campus Core Hub",
        "status": "held" // đang giữ
      }
    ],
    "charging": [
      {
        "chargerId": "C-03",
        "status": "queued", // đang xếp hàng
        "queuePosition": 2
      }
    ]
  }
}
```

### 1.2 Lấy danh sách Hub & tổng quan (Explore)
- **Method:** `GET /api/hubs/explore`
- **Query:** 
  - `focus`: `ride` | `park` | `charge` (tab user đang chọn để DB query nhanh hơn)
- **Response:** Cục data cơ bản cho cái danh sách ngoài home
```json
{
  "status": "success",
  "data": {
    "hubs": [
      {
        "hubId": "hub-01",
        "name": "Campus Core Hub",
        "distanceMeters": 120, // backend tự tính khoảng cách nhé
        "availableBikes": 3,
        "availableScooters": 2,
        "availableEBikes": 1
      }
    ]
  }
}
```

---

## 2. Chi tiết Hub (UI-12)
*(Ref figma: 14 — Hub Detail / Vehicles / Parking / Charging)*

Khi bấm vào 1 hub sẽ gọi mấy API này để lấy thông tin chi tiết từng tab nha.

### 2.1 Thông tin cơ bản của 1 Hub
- **Method:** `GET /api/hubs/:hubId`
- **Response:**
```json
{
  "hubId": "hub-01",
  "name": "Campus Core Hub",
  "address": "Main campus",
  "isOpen": true
}
```

### 2.2 Tab xe (Vehicles)
- **Method:** `GET /api/hubs/:hubId/vehicles`
- **Response:** trả về list xe đang ở hub
```json
[
  {
    "vehicleId": "EB-2041",
    "type": "E-bike",
    "rangeKm": 32,
    "battery": 68,
    "status": "available" // available, in-use, charging..
  }
]
```

### 2.3 Tab Bãi đỗ (Parking) & Trạm sạc (Charging)
- **Method Bãi đỗ:** `GET /api/hubs/:hubId/parking`
- **Method Trạm sạc:** `GET /api/hubs/:hubId/charging`
- **Response ví dụ (Của trạm sạc):**
```json
{
  "summary": { "active": 4, "total": 6 }, // trên UI có cục này
  "chargers": [
    {
      "id": "C-01",
      "power": "7.4 kW",
      "status": "available", // xanh lá
      "text": "Available now" 
    },
    {
      "id": "C-02",
      "power": "22 kW",
      "status": "charging", // xanh biển
      "text": "In use - 34 min remaining"
    }
  ]
}
```

---

## 3. Tạo báo cáo sự cố (UI-14)
*(Ref figma: 26 — Incident Report, 27 — My Incident Reports)*

Bên figma phần report này là UC-10.

### 3.1 Nộp report mới
- **Method:** `POST /api/incidents`
- **Body:** multipart form do có thể gửi ảnh
```json
{
  "equipmentType": "charger",
  "equipmentId": "C-03", // Id xe hoặc trụ sạc
  "hubId": "hub-01",
  "issueType": "mechanical_damage", // value từ dropdown
  "description": "Dây sạc bị hỏng...",
  "photos": ["... file ..."] // BE up lên cloud r lưu db nha
}
```

### 3.2 Lịch sử report của tui
- **Method:** `GET /api/incidents/my-reports`
- **Response:** Trả list theo ngày tháng
```json
[
  {
    "id": "IR-2048",
    "equipment": "Charger C-03",
    "hub": "Campus Core Hub",
    "date": "2026-09-20T10:00:00Z",
    "status": "review" 
  },
  {
    "id": "IR-2012",
    "equipment": "E-bike EB-2041",
    "hub": "Library Hub",
    "date": "2026-09-16T14:30:00Z",
    "status": "fixed" // status để tô màu UI
  }
]
```

P/s: Cái UI-13 điều phối (Dispatch) bên figma ko vẽ nên mình ko làm contract vô đây nha, BE chốt schema sao thì làm. Có gì hú mình sửa lại. Cảm ơn nhé!
