# API Contract Hub Operator (HO-01 My hub, HO-02 Orders)

**Note:** Mình bóc theo figma `system-operator-2` (mấy frame HO-01, HO-02). Hub Operator chỉ thấy và thao tác được hub của mình (vd HUB-03), BE tự lấy `hubId` từ token. Hub Operator ko tạo order được, chỉ nhận / từ chối / điều xe / xác nhận giao, order là do System Operator tạo.

---

## 0. Chung (header, thông báo, tìm kiếm)
*(Ref figma: header + popup Notifications)*

### 0.1 Thông báo
- **Method:** `GET /api/notifications`
- **Params:** ko cần truyền gì, chỉ trả event của hub mình ("Only HUB-03 events are shown here")
- **Response:**

```json
{
  "status": "success",
  "data": [
    {
      "id": "NTF-901",
      "orderId": "RDO-319",
      "title": "New order RDO-319",
      "text": "Send 14 e-bikes to HUB-02 Suối Tiên Metro · by 15:10",
      "isRead": false, // chấm xanh
      "createdAt": "2026-09-24T14:34:00+07:00"
    },
    {
      "id": "NTF-899",
      "orderId": "RDO-311",
      "title": "RDO-311 closed",
      "text": "6 e-bikes from HUB-01 Dĩ An checked in",
      "isRead": true,
      "createdAt": "2026-09-24T09:20:00+07:00"
    }
  ]
}
```

- **Mark all read:** `POST /api/notifications/read-all`

### 0.2 Tìm xe / order
- **Method:** `GET /api/search?q=V-0301` (ô "Search vehicle or order ID")
- **Response:**

```json
{
  "status": "success",
  "data": {
    "vehicles": [{ "id": "V-0301", "status": "available", "battery": 92 }],
    "orders": [{ "id": "RDO-319", "status": "pending_acceptance" }]
  }
}
```

### 0.3 Realtime ("Live · synced 4s ago")
BE bắn socket để màn tự cập nhật, ko cần F5:
- `dispatch.assignmentChanged`: order mới / đổi trạng thái → cập nhật list order + chuông thông báo
- `hub.resourcesUpdated`: số xe, bãi đỗ, trụ sạc của hub đổi → cập nhật mấy ô số liệu ở My hub

---

## 1. My hub (HO-01)
*(Ref figma: HO-01, HO-01B, HO-01C, HO-01D)*

### 1.1 Tổng quan hub
- **Method:** `GET /api/hubs/:hubId/overview`
- **Params:** `hubId` phải là hub của mình, khác thì `403`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "hub": {
      "id": "HUB-03",
      "name": "Dormitory Zone A",
      "address": "Block A · ground floor"
    },

    // Banner trên cùng, có 3 kiểu
    "banner": {
      "type": "needs_you", // needs_you | order_rejected | all_caught_up
      "orderId": "RDO-319",
      "title": "Send 14 e-bikes to HUB-02 Suối Tiên Metro",
      "requestedBy": "Trần Quốc Minh",
      "requestedAt": "2026-09-24T14:34:00+07:00",
      "destinationShortBy": "15:10", // HUB-02 hết xe lúc 15:10
      "keepForOwnDemand": 17 // vẫn giữ lại 17 xe cho hub mình
    },

    // 4 ô số liệu
    "stats": {
      "sharedVehicles": { "available": 31, "total": 36, "inRepair": 0 },
      "spareNext3h": { "spare": 14, "need": 17, "needUntil": "17:30" },
      "parking": { "used": 30, "total": 56, "usedPercent": 54 },
      "chargingPoints": { "online": 10, "total": 10 }
    },

    // Donut "Vehicles at HUB-03 now"
    "vehicles": {
      "available": 31,
      "reserved": 2,
      "reservedPickupBefore": "15:00",
      "charging": 3,
      "chargingReadyBy": "15:20" // lên lại trên 30% lúc 15:20
    },

    // "Why the system asked you" / "Your next 3 hours"
    "forecast": [
      { "from": "14:00", "to": "15:00", "out": 6, "back": 3 },
      { "from": "15:00", "to": "16:00", "out": 7, "back": 4 },
      { "from": "16:00", "to": "17:30", "out": 9, "back": 5 }
    ],

    // "Orders for HUB-03" (3 cái gần nhất, bấm All orders qua màn HO-02)
    "recentOrders": [
      {
        "id": "RDO-319",
        "direction": "out", // out = mình gửi đi, in = mình nhận về
        "otherHubName": "HUB-02 Suối Tiên",
        "quantity": 14,
        "deliveredCount": null,
        "time": "15:10", // deliver by / ETA / giờ xong tuỳ status
        "status": "pending_acceptance"
      }
    ]
  }
}
```

Banner `order_rejected` thì có thêm `rejectReason`, banner `all_caught_up` thì trả `title: "Nothing needs you right now"` + list order vừa xong.

---

## 2. Orders (HO-02)
*(Ref figma: HO-02, HO-02A → HO-02I)*

Status order và chữ hiện trên UI:

| status | Badge trên UI |
| --- | --- |
| `pending_acceptance` | Awaiting you |
| `accepted` | Accepted |
| `in_transit` | In transit |
| `completed` | Completed |
| `partial` | Partial |
| `rejected` | Rejected |

### 2.1 List order của hub
- **Method:** `GET /api/dispatch-orders`
- **Params:** ko cần truyền, BE lọc theo hub của mình, chia sẵn 3 nhóm như cột trái
- **Response:**

```json
{
  "status": "success",
  "data": {
    "needsYou": [
      {
        "id": "RDO-319",
        "direction": "out",
        "otherHubName": "HUB-02 Suối Tiên",
        "quantity": 14,
        "deliverBy": "15:10",
        "status": "pending_acceptance"
      }
    ],
    "active": [
      {
        "id": "RDO-318",
        "direction": "out",
        "otherHubName": "HUB-05 Library",
        "quantity": 12,
        "eta": "14:40",
        "status": "in_transit"
      }
    ],
    "doneToday": [
      {
        "id": "RDO-311",
        "direction": "in",
        "otherHubName": "HUB-01 Dĩ An",
        "quantity": 6,
        "deliveredCount": 6,
        "finishedAt": "09:20",
        "status": "completed"
      }
    ]
  }
}
```

Số badge đỏ ở menu "Orders" = `needsYou.length`.

### 2.2 Chi tiết order
- **Method:** `GET /api/dispatch-orders/:orderId`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "RDO-319",
    "status": "pending_acceptance",
    "direction": "out",
    "title": "Send 14 e-bikes to HUB-02 Suối Tiên Metro",
    "requestedBy": "Trần Quốc Minh",
    "requestedAt": "2026-09-24T14:34:00+07:00",
    "deliverBy": "15:10",
    "acceptDeadline": "14:50", // "Accepting commits you to dispatch by 14:50"

    // Thanh tiến trình 4 bước (order nhận về thì bước cuối là "Arrived")
    "steps": [
      { "name": "received", "at": "14:34", "hubId": null },
      { "name": "accepted", "at": null, "hubId": null },
      { "name": "dispatched", "at": null, "hubId": null },
      { "name": "delivered", "at": null, "eta": null }
    ],

    // "The request"
    "request": {
      "vehicleType": "e-bike",
      "quantity": 14,
      "toHub": { "id": "HUB-02", "name": "Suối Tiên Metro", "distanceKm": 5.8 },
      "travelMinutes": 18, // ~18 min by service van
      "deliverBy": "15:10"
    },
    "note": "HUB-02 drops below 15% around 15:10. Send e-bikes above 50% battery if you can.",

    // "Effect on HUB-03"
    "effect": {
      "availableBefore": 31,
      "availableAfter": 17,
      "total": 36,
      "coversDemand": true,
      "need": 17,
      "needUntil": "17:30",
      "eligibleVehicles": 17, // xe pin >= 30%
      "van": { "plate": "59-X1", "location": "at hub", "busyUntil": null },
      "staffOnShift": 2
    },

    // Có khi đang chạy / xong
    "transport": null, // giống output 2.5
    "result": null, // giống output 2.6
    "rejectReason": null,

    // "Activity"
    "activity": [
      { "at": "14:34", "text": "Order received", "by": "Trần Quốc Minh · System Operator" }
    ]
  }
}
```

### 2.3 Nhận order
- **Method:** `POST /api/dispatch-orders/:orderId/accept`
- **Body:** ko cần
- **Response:** order như 2.2, `status` = `accepted`

### 2.4 Từ chối order
*(Ref figma: HO-02A, HO-02I)*
- **Method:** `POST /api/dispatch-orders/:orderId/reject`
- **Body:**

```json
{
  "reason": "van_unavailable", // van_unavailable | not_enough_charged | no_staff | other
  "note": "Van 59-X1 is at HUB-05 until 15:30"
}
```

- **Response:** order như 2.2, `status` = `rejected`. BE báo cho System Operator để họ gửi order qua hub khác.

### 2.5 Chọn xe & điều đi
*(Ref figma: HO-02B)*

**Lấy list xe + van để chọn:**
- **Method:** `GET /api/dispatch-orders/:orderId/dispatch-options`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "required": 14,
    "minBatteryPercent": 30, // dưới mức này thì "too low", ko chọn được
    "vehicles": [
      { "id": "V-0301", "battery": 92, "eligible": true, "preselected": true }, // auto chọn theo pin cao nhất
      { "id": "V-0315", "battery": 61, "eligible": true, "preselected": false },
      { "id": "V-0319", "battery": 24, "eligible": false, "preselected": false }
    ],
    "vans": [{ "plate": "59-X1 234.56", "slots": 14 }],
    "drivers": ["Nguyễn Văn Bình"],
    "suggestedDepartAt": "14:41",
    "estimatedArrival": "15:00"
  }
}
```

**Bấm "Dispatch 14 e-bikes":**
- **Method:** `POST /api/dispatch-orders/:orderId/dispatch`
- **Body:**

```json
{
  "vehicleIds": ["V-0301", "V-0302", "V-0303"], // phải đủ = quantity
  "vanPlate": "59-X1 234.56",
  "driverName": "Nguyễn Văn Bình",
  "departAt": "14:41"
}
```

- **Response:** order như 2.2, `status` = `in_transit`, có thêm:

```json
"transport": {
  "vanPlate": "59-X1 234.56",
  "driverName": "Nguyễn Văn Bình",
  "vehicleIds": ["V-0301", "...", "V-0314"],
  "departedAt": "14:41",
  "eta": "15:00",
  "arrivedAt": null // van tới nơi thì mới được xác nhận giao
}
```

Mấy xe được chọn chuyển sang "In transit" và ko còn tính vào hub mình nữa.

### 2.6 Xác nhận giao (đủ hoặc thiếu)
*(Ref figma: HO-02C, HO-02D, HO-02E, HO-02F, HO-02G, HO-02H)*
- **Method:** `POST /api/dispatch-orders/:orderId/complete`
- Nút chỉ bấm được khi `transport.arrivedAt` có giá trị ("Unlocks when the van checks in"). Order nhận về (`direction: in`) thì đây là bước check-in xe.
- **Body giao đủ:**

```json
{
  "deliveredCount": 14
}
```

- **Body giao thiếu** ("Report fewer delivered"):

```json
{
  "deliveredCount": 11,
  "shortReason": "failed_on_the_way", // failed_on_the_way | lost | other
  "note": "V-0312, V-0313, V-0314 cut out after the Xa lộ Hà Nội ramp — brought back to HUB-03 for checks.",
  "failedVehicleIds": ["V-0312", "V-0313", "V-0314"]
}
```

`deliveredCount` < `quantity` thì bắt buộc có `shortReason`. Mấy xe trong `failedVehicleIds` về lại hub mình với status "Unavailable" để sửa.

- **Response:** order như 2.2, `status` = `completed` hoặc `partial`, có thêm:

```json
"result": {
  "deliveredCount": 11,
  "quantity": 14,
  "finishedAt": "14:58",
  "durationMinutes": 24, // "Took 24 min from request to delivery"
  "otherHubAfter": { "available": 17, "total": 38 }, // HUB-02 at 17 of 38
  "myHubAfter": { "available": 17, "total": 36, "inRepair": 3 },
  "systemOperatorNotified": true
}
```

---

## 3. Lỗi

| HTTP | Khi nào |
| --- | --- |
| 403 | Ko phải Hub Operator / order ko thuộc hub mình |
| 404 | Sai `orderId` |
| 409 | Sai bước (vd dispatch khi chưa accept, complete khi van chưa tới) |
| 400 | Chọn ko đủ xe, chọn xe pin thấp, giao thiếu mà ko có lý do |

---

P/s: Có gì hú mình sửa lại nha. Cảm ơn!
