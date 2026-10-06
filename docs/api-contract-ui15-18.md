# API Contract UI-15 đến UI-18 (Smart Charging, Simulation & Maintenance)

**Note:** UI-15, UI-16 mình bóc theo figma `system-operator-2` (frame SO-05, SO-06, M-03, M-04). UI-17, UI-18 (Maintenance) mình bóc theo figma frame MT-01, MT-02 + bản bạn bên Maintenance làm. Tất cả endpoint có version `/api/v1`.

UI-15, UI-16 chỉ System Operator gọi được, UI-17, UI-18 chỉ Maintenance gọi được, role khác trả `403`.

---

## 1. Smart charging (UI-15)
*(Ref figma: SO-05, SO-05A, SO-05B, SO-05C, M-04)*

Policy quyết định thứ tự xe được sạc. Mỗi policy có nhiều version (v1, v2, v3…): sửa policy là tạo bản **draft** version mới, bản cũ vẫn chạy tới khi draft được activate, lúc đó bản cũ bị **archived**.

### 1.1 List policy (màn chính)

![SO-05 Smart charging policies](images/ui15-18/so-05-smart-charging.png)

- **Method:** `GET /api/v1/charging/policies`
- **Params:** ko cần truyền gì
- **Response:**

```json
{
  "status": "success",
  "data": {
    "activeCount": 2, // "2 active · 1 draft"
    "draftCount": 1,
    "policies": [
      {
        "id": "POL-001",
        "name": "Balanced",
        "version": 2,
        "status": "active", // active | draft | archived
        "isDefault": true, // "Active · default", chạy khi ko có policy nào khác
        "hubIds": [], // rỗng = All hubs
        "window": null, // null = cả ngày
        "days": null,
        "ruleSummary": ["Battery < 20% first", "Then upcoming reservations", "Then first come, first served"],
        "editedAt": "2026-09-02T10:00:00+07:00",
        "editedBy": "Trần Quốc Minh",
        "hasDraft": false
      },
      {
        "id": "POL-004",
        "name": "Evening peak priority",
        "version": 3,
        "status": "active",
        "isDefault": false,
        "hubIds": ["HUB-02", "HUB-05"],
        "hubNames": ["HUB-02 Suối Tiên", "HUB-05 Library"],
        "window": { "start": "16:00", "end": "20:00" },
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri"],
        "ruleSummary": ["Reservations in next 60 min first", "Then battery < 15%", "Private EVs by booked end time"],
        "editedAt": "2026-09-12T09:00:00+07:00",
        "editedBy": "Trần Quốc Minh",
        "hasDraft": false
      },
      {
        "id": "POL-007",
        "name": "Night fill",
        "version": 1,
        "status": "draft", // nút "Continue draft"
        "isDefault": false,
        "hubIds": [],
        "window": { "start": "22:00", "end": "06:00" }, // qua đêm
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        "ruleSummary": ["Charge shared fleet to 90%", "Private EVs deferred to 05:00"],
        "editedAt": "2026-09-18T10:00:00+07:00",
        "editedBy": "Trần Quốc Minh",
        "hasDraft": true
      }
    ]
  }
}
```

Khung "Which policy runs when" FE tự vẽ từ `hubIds` + `window` + `days` của mấy policy này, ko cần API riêng. Draft thì vẽ nét đứt, ko bao giờ chạy.

### 1.2 Hàng đợi sạc của 1 hub (khung "Queue now")
- **Method:** `GET /api/v1/charging/queue?hubId=HUB-05`
- **Response:**

```json
{
  "status": "success",
  "data": {
    "hubId": "HUB-05",
    "hubName": "HUB-05 Library",
    "waiting": 6,
    "portsOnline": 3,
    "portsTotal": 12,
    "rankedBy": { "policyId": "POL-001", "name": "Balanced", "version": 2 },
    "nextPolicy": { "name": "Evening peak", "version": 3, "startsAt": "16:00" }, // "Evening peak v3 takes over at 16:00"
    "queue": [
      {
        "rank": 1,
        "vehicleId": "V-0233",
        "ownerName": null,
        "vehicleCategory": "E_BIKE", // E_BIKE | E_CAR ... (theo vehicle_category trong DB)
        "reservationType": "SHARED_VEHICLE", // SHARED_VEHICLE | PRIVATE_CHARGING (theo reservation_type trong DB)
        "battery": 18,
        "reservedAt": "16:40", // "reserved 16:40"
        "leavesAt": null, // xe cá nhân thì có "leaves 17:30"
        "rankedBy": "Battery < 20%", // rule nào xếp nó lên
        "getsPort": true // top 3 được trụ sạc
      },
      {
        "rank": 4,
        "vehicleId": null,
        "ownerName": "Lê M.",
        "vehicleCategory": "E_CAR",
        "reservationType": "PRIVATE_CHARGING",
        "battery": 41,
        "reservedAt": null,
        "leavesAt": "17:30",
        "rankedBy": "Reservation",
        "getsPort": false
      }
    ]
  }
}
```

### 1.3 Chi tiết policy (mở form Edit)

![SO-05A Edit policy](images/ui15-18/so-05a-edit-policy.png)

- **Method:** `GET /api/v1/charging/policies/:policyId`
- **Response:** trả version đang chạy + draft (nếu có), form đổ dữ liệu từ `draft` (chưa có draft thì từ `active`)

```json
{
  "status": "success",
  "data": {
    "id": "POL-004",
    "name": "Evening peak priority",
    "active": { "version": 3, "...": "giống config bên dưới" },
    "draft": {
      "version": 4, // "Draft v4 · v3 keeps running until you activate this draft"
      "config": {
        // SCOPE
        "hubIds": ["HUB-02", "HUB-05"],
        "window": { "start": "16:00", "end": "20:00" },
        "days": ["Mon", "Tue", "Wed", "Thu", "Fri"],

        // PRIORITY ORDER · TOP WINS (kéo thả đổi thứ tự, cái đầu thắng)
        "rules": [
          { "type": "upcoming_reservation", "withinMinutes": 60 }, // "Shared vehicle with a reservation in the next 60 min"
          { "type": "critical_battery" }, // "Any vehicle with battery below the critical level"
          { "type": "private_ev_end_time" }, // "Private EV sessions, earliest booked end time first"
          { "type": "fifo" } // "Everything else, first come first served" — luôn nằm cuối
        ],

        // BATTERY THRESHOLDS (%)
        "thresholds": {
          "criticalBelow": 15, // dưới 15% thì nhảy lên đầu hàng (rule critical_battery)
          "bookableFrom": 30, // trên 30% thì sinh viên mới đặt được xe
          "chargeTarget": 80 // sạc tới 80% thì nhả trụ
        },

        // SCHEDULING RULES
        "scheduling": {
          "maxPortUsagePercent": 90, // "Use at most 90% of ports"
          "rerankEveryMinutes": 1, // "Re-rank every 1 min"
          "neverInterruptCharging": true // "Never interrupt a session that is already charging"
        }
      },
      "editedAt": "2026-10-01T14:40:00+07:00"
    }
  }
}
```

Các `type` của rule:

| type | Hiện trên UI | Tham số |
| --- | --- | --- |
| `upcoming_reservation` | Shared vehicle with a reservation in the next X min | `withinMinutes` |
| `critical_battery` | Any vehicle with battery below the critical level | — |
| `private_ev_end_time` | Private EV sessions, earliest booked end time first | — |
| `private_ev_deferred` | Private EVs deferred to 05:00 | `until` |
| `fifo` | Everything else, first come first served | — (fixed last) |

### 1.4 Tạo policy mới
- **Method:** `POST /api/v1/charging/policies` (nút "New policy")
- **Body:** `{ "name": "Night fill", "config": { ...như 1.3 } }`
- **Response:** policy như 1.3, có `draft.version = 1`, `active = null`

### 1.5 Lưu draft
- **Method:** `PUT /api/v1/charging/policies/:policyId/draft`
- **Body:** `{ "name": "...", "config": { ...như 1.3 } }` (gửi nguyên config, chưa có draft thì BE tự tạo version mới)
- **Response:** policy như 1.3
- Dùng cho nút "Continue draft" / tự lưu khi đang sửa. Draft ko ảnh hưởng gì tới hàng đợi thật.

**Lỗi validate** (frame SO-05B):

![SO-05B Invalid thresholds](images/ui15-18/so-05b-invalid-thresholds.png)

```json
{
  "status": "error",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "1 problem to fix before this policy can be saved",
    "fields": {
      "thresholds.chargeTarget": "Charge target (25%) must be above \"Bookable from\" (30%) — otherwise vehicles stop charging before anyone can book them."
    }
  }
}
```

Rule validate: `criticalBelow` < `bookableFrom` < `chargeTarget`, `days` ít nhất 1 ngày, `fifo` phải nằm cuối `rules`.

### 1.6 Preview thứ tự mới (khung "Preview · HUB-05 at 16:10")
- **Method:** `POST /api/v1/charging/policies/:policyId/preview`
- **Body:**

```json
{
  "hubId": "HUB-05",
  "at": "16:10",
  "config": { "...": "config đang sửa trong form, chưa cần lưu" }
}
```

- **Response:** cùng hàng đợi, so thứ tự bản đang chạy (v3) với bản đang sửa

```json
{
  "status": "success",
  "data": {
    "hubName": "HUB-05",
    "at": "16:10",
    "compareVersion": 3,
    "items": [
      { "label": "V-0520", "detail": "reserved 16:25", "oldRank": 3, "newRank": 1 },
      { "label": "V-0233", "detail": "18% · reserved 16:40", "oldRank": 1, "newRank": 2 },
      { "label": "EV · Lê M.", "detail": "leaves 17:30", "oldRank": 4, "newRank": 3 }
    ],
    "summary": "4 requests change place · V-0520 now charges before its 16:25 reservation"
  }
}
```

Config sai thì trả lỗi validate giống 1.5, FE hiện "Fix the thresholds to see the new ranking". Nút "Test in simulation" thì qua UI-16, tạo mô phỏng với policy này (mục 2.2).

### 1.7 Activate draft

![M-04 Confirm activate policy v4](images/ui15-18/m-04-confirm-activate.png)

- **Method:** `POST /api/v1/charging/policies/:policyId/activate`
- **Body:**

```json
{
  "version": 4 // gửi version archived cũ thì = restore lại bản đó
}
```

- Nút "Save & activate" = gọi 1.5 (lưu) xong hiện popup M-04, bấm "Activate v4" mới gọi API này.
- Có hiệu lực từ chu kỳ xếp hàng kế tiếp (trong 1 phút), xe đang sạc ko bị ngắt, bản v3 chuyển `archived`.
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "POL-004",
    "name": "Evening peak priority",
    "version": 4,
    "status": "active",
    "archivedVersion": 3, // "Edited today 14:52 · v3 archived"
    "activatedAt": "2026-10-01T14:52:00+07:00",
    "effectiveFrom": "2026-10-01T14:53:00+07:00"
  }
}
```

![SO-05C Policy v4 activated](images/ui15-18/so-05c-policy-activated.png)

Sau khi activate, FE gọi lại 1.1 và hiện toast "Evening peak priority v4 is active at HUB-02 and HUB-05".

---

## 2. What-if Simulation (UI-16)
*(Ref figma: SO-06B, SO-06D, SO-06F, SO-06I, SO-06I2, SO-06J, M-03)*

Chạy thử mạng lưới trong n ngày × 24 giờ trên **bản sao** dữ liệu, ko đụng tới dữ liệu thật ("Isolated copy · live network unchanged"). Gồm 3 bước: **Configure → Review test cases → Run & results**.

Status của mô phỏng:

| status | Badge trên UI |
| --- | --- |
| `draft` | draft (đang cấu hình) |
| `ready` | đã sinh test case, chờ chạy |
| `running` | Running · Day 3 · 13:00 |
| `paused` | Paused · Day 3 · 13:00 |
| `stopped` | Stopped · Day 3 · 13:00 |
| `failed` | Failed · Day 5 · 08:00 |
| `completed` | Completed |

### 2.1 Lấy dữ liệu cho form Configure
- **Method:** `GET /api/v1/simulations/setup`
- **Response:** dùng cho mấy dropdown + khung "This run"

```json
{
  "status": "success",
  "data": {
    "maxDays": 30,
    "chargingPolicies": [
      { "id": "POL-001", "name": "Balanced", "version": 2, "isDefault": true },
      { "id": "POL-004", "name": "Evening peak priority", "version": 3, "isDefault": false }
    ],
    "demandProfiles": [
      { "id": "exam_week_high", "name": "Exam week · high demand" },
      { "id": "normal_week", "name": "Normal week" }
    ],
    "testCaseTypes": [
      { "type": "vehicle_shortage", "name": "Vehicle shortage", "description": "A hub drops below 15% availability" },
      { "type": "full_hub", "name": "Full hub", "description": "Parking reaches 100%" },
      { "type": "damaged_ports", "name": "Damaged charging ports", "description": "1–4 ports fault at random" },
      { "type": "unavailable_hub", "name": "Unavailable hub", "description": "A hub goes offline for 1–3 h" },
      { "type": "demand_spike", "name": "Unexpected demand increase", "description": "+30–80% trips for 1–2 h" }
    ],
    "startingState": {
      "snapshotAt": "14:40", // "Live network at 14:40"
      "hubs": 8,
      "vehicles": 264,
      "chargingPoints": 66,
      "chargingPointsLocked": 10
    }
  }
}
```

### 2.2 Tạo mô phỏng + sinh test case

![SO-06B Configure — invalid duration](images/ui15-18/so-06b-configure-invalid.png)

- **Method:** `POST /api/v1/simulations` (nút "Generate test cases")
- **Body:**

```json
{
  "name": "Exam week surge",
  "durationDays": 7, // 1–30
  "chargingPolicyId": "POL-004", // để trống = dùng policy default (Balanced v2)
  "demandProfileId": "exam_week_high",
  "testCaseTypes": ["vehicle_shortage", "full_hub", "damaged_ports", "unavailable_hub", "demand_spike"]
}
```

- **Lỗi** ngày ko hợp lệ (frame SO-06B):

```json
{
  "status": "error",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Fix the duration before test cases can be generated",
    "fields": {
      "durationDays": "Must be 1–30 days. 45 days would need 1,080 hourly intervals."
    }
  }
}
```

- **Response:** BE copy dữ liệu thật, sinh seed + test case rồi khoá lại, trả về data cho màn Review (2.3)

### 2.3 Xem test case (Review)

![SO-06D Review test cases](images/ui15-18/so-06d-review-test-cases.png)

- **Method:** `GET /api/v1/simulations/:simulationId`
- **Response:** (2.2 cũng trả đúng format này)

```json
{
  "status": "success",
  "data": {
    "id": "SIM-0143",
    "name": "Exam week surge",
    "status": "ready",
    "durationDays": 7,
    "totalHours": 168,
    "chargingPolicy": { "id": "POL-004", "name": "Evening peak priority", "version": 3 },
    "demandProfile": "exam_week_high",
    "lockedAt": "14:43",

    // Seeds
    "masterSeed": "5C19-F",
    "hourlySeedCount": 168, // "168 · derived from master"

    // Heatmap 7 days × 24 hours: mỗi ô là loại giờ, có test case thì có thêm chấm
    "grid": [
      { "day": 1, "hours": ["off_peak", "off_peak", "normal", "...24 phần tử"] } // off_peak | normal | rush
    ],

    // Bảng Test cases
    "testCaseCount": 38,
    "testCases": [
      { "id": "TC-01", "day": 1, "hour": "02:00", "type": "damaged_ports", "hubName": "HUB-08 Thảo Điền", "hourlySeed": "21F0" },
      { "id": "TC-02", "day": 1, "hour": "03:00", "type": "demand_spike", "hubName": "HUB-03 Dormitory A", "hourlySeed": "ECD1" }
    ]
  }
}
```

- Bảng chỉ hiện vài dòng đầu ("first 6 of 38"), muốn xem hết thì `GET /api/v1/simulations/:simulationId/test-cases`.

### 2.4 Sinh lại test case (ko ưng bộ cũ)
- **Method:** `POST /api/v1/simulations/:simulationId/regenerate` (nút "Regenerate data")
- **Body:** ko cần
- **Response:** giống 2.3 nhưng `masterSeed` + `testCases` mới, FE hiện toast "New seed set generated · 38 new test cases"

### 2.5 Chạy / tạm dừng / chạy tiếp / dừng

![SO-06F Paused](images/ui15-18/so-06f-paused.png)

| Nút | Method |
| --- | --- |
| Start simulation | `POST /api/v1/simulations/:simulationId/start` |
| Pause | `POST /api/v1/simulations/:simulationId/pause` |
| Resume | `POST /api/v1/simulations/:simulationId/resume` |
| Stop | `POST /api/v1/simulations/:simulationId/stop` |

- **Body:** ko cần
- **Response:** trả tiến độ như 2.6
- Pause thì giữ nguyên ngày, giờ, trạng thái; Resume chạy tiếp từ đúng chỗ đó.
- Stop phải qua popup xác nhận M-03. Đã stop thì **ko resume được**, chỉ replay (2.8).

![M-03 Confirm stop simulation](images/ui15-18/m-03-confirm-stop.png)

### 2.6 Tiến độ khi đang chạy
- **Method:** `GET /api/v1/simulations/:simulationId/progress`
- Đang chạy thì BE bắn socket `simulation.progressUpdated` mỗi giờ mô phỏng xong (payload giống response này), FE ko cần gọi liên tục.
- **Response:**

```json
{
  "status": "success",
  "data": {
    "id": "SIM-0143",
    "status": "paused",
    "masterSeed": "8241-A",
    "chargingPolicy": "Evening peak v3",
    "current": { "day": 3, "hour": "13:00" },
    "hoursDone": 61, // "61 of 168 hours · 36%"
    "totalHours": 168,

    // Lưới tiến độ: ô nào chạy rồi, có sự kiện gì
    "grid": [
      { "day": 1, "hour": 8, "events": ["full_hub"] },
      { "day": 1, "hour": 9, "events": ["vehicle_shortage"] }
    ],

    // LATEST SIMULATED EVENTS
    "latestEvents": [
      { "day": 3, "hour": "08:00", "type": "unavailable_hub", "hubName": "HUB-08 Thảo Điền" },
      { "day": 3, "hour": "03:00", "type": "full_hub", "hubName": "HUB-07 Bến Thành" }
    ],

    // 4 ô số liệu bên phải ("so far")
    "metrics": {
      "shortageHours": 6,
      "peakUtilisation": { "percent": 91, "day": 3, "hour": "08:00" },
      "incidentsDetected": 14,
      "chargingRequestsScheduled": 402
    },

    "error": null
  }
}
```

**Khi bị lỗi** (frame SO-06J): `status` = `failed`, kết quả tới giờ chạy xong cuối cùng vẫn được lưu.

![SO-06J Run failed](images/ui15-18/so-06j-run-failed.png)

```json
"error": {
  "day": 5,
  "hour": "08:00",
  "message": "The scheduler failed on this hour.",
  "savedThrough": { "day": 5, "hour": "07:00" } // "Everything through Day 5 · 07:00 (104 of 168 hours) is saved"
}
```

### 2.7 Xem kết quả

![SO-06I Partial results — stopped early](images/ui15-18/so-06i-partial-stopped.png)

- **Method:** `GET /api/v1/simulations/:simulationId/results?view=overall`
- **Query:** `view`: `overall` | `daily` | `hourly` | `incidents` (4 tab). Chạy chưa xong (stopped / failed) thì chỉ có `overall`, 3 tab kia khoá ("Other views open when a run completes").
- **Response** (`view=overall`):

```json
{
  "status": "success",
  "data": {
    "id": "SIM-0143",
    "status": "stopped",
    "savedAt": "14:44",
    "isPartial": true, // "Partial results · 61 of 168 hours"
    "hoursDone": 61,
    "totalHours": 168,

    "kpis": {
      "shortageHours": { "value": 6, "ofHours": 61, "percent": 10 },
      "peakUtilisation": { "percent": 91, "day": 3, "hour": "08:00" },
      "unservedTrips": { "value": 64, "percentOfDemand": 2.6 },
      "avgChargingWaitMinutes": { "value": 9, "target": 10 }, // vượt target thì tô cam
      "incidentsDetected": 14
    },

    // Chart "Peak utilisation by day", đường đứt = 85%
    "capacityThreshold": 85,
    "peakByDay": [
      { "day": 1, "percent": 72, "complete": true },
      { "day": 3, "percent": 85, "complete": false }, // "* day not fully simulated"
      { "day": 4, "percent": null, "complete": false } // "not run"
    ],

    // "Where it broke"
    "breakdowns": [
      { "hubName": "HUB-02 Suối Tiên", "issue": "4 h short of vehicles" },
      { "hubName": "HUB-05 Library", "issue": "2 h parking full" }
    ],
    "otherHubsNote": "Other 6 hubs · no threshold crossed",

    // Recommendations
    "recommendations": [
      {
        "id": "R1",
        "text": "Move 14 e-bikes HUB-03 → HUB-02 before 07:00 on exam days",
        "impact": "Shortage hours 6 → 2 (61 h)",
        "confidence": "low", // low khi chạy chưa hết
        "action": {
          "type": "create_dispatch_order", // nút "Create order" → tạo order điều xe
          "fromHubId": "HUB-03",
          "toHubId": "HUB-02",
          "quantity": 14
        }
      }
    ]
  }
}
```

![SO-06I2 Partial results — after failure](images/ui15-18/so-06i2-partial-failed.png)

### 2.8 Replay & Export
- **Replay:** `POST /api/v1/simulations/:simulationId/replay`
  - **Body:** `{}` = chạy lại cả phiên, hoặc `{ "day": 3, "hour": "13:00" }` = chạy lại 1 ngày / 1 giờ
  - Dùng lại đúng seed cũ nên ra kết quả y như cũ. **Response:** mô phỏng mới như 2.3 (`id` mới)
- **Export:** `GET /api/v1/simulations/:simulationId/export?format=csv` → tải file

### 2.9 Danh sách phiên (nút "Back to sessions")
- **Method:** `GET /api/v1/simulations`
- **Response:** list `{ id, name, status, durationDays, hoursDone, totalHours, chargingPolicy, createdAt }`

---

## 3. View Assigned Maintenance Tasks (UI-17 · UC-15)
*(Ref figma: MT-01, MT-01B, MT-01C, MT-01D)*

### 3.1 Thông tin chung

| Thuộc tính   | Chi tiết |
| ------------ | -------- |
| **Tên API**  | Get My Maintenance Tasks |
| **Endpoint** | `/api/v1/maintenance/tasks` |
| **Method**   | `GET` |
| **Mô tả**    | Lấy danh sách task được giao cho user đang đăng nhập (lọc theo token), theo tab đang chọn. |

#### Request Headers

```http
Authorization: Bearer <accessToken>
```

#### Query Params

| Trường     | Kiểu   | Bắt buộc | Ràng buộc |
| ---------- | ------ | -------- | --------- |
| `status`   | String | Không    | `assigned` \| `in_progress` \| `completed`. Mặc định `assigned`. Đây là **tab**. |
| `q`        | String | Không    | Tìm theo mã task hoặc mã thiết bị (ô "Search task or equipment ID"). |

![MT-01 Assigned tasks — Assigned](images/ui15-18/mt-01-assigned.png)

Mapping tab → query → status trả về (ghi chú thiết kế trong frame MT-01B):

| Tab | `status=` | Trả về |
| --- | --- | --- |
| Assigned | `assigned` | task có status `assigned` |
| In progress | `in_progress` | task có status `accepted`, `in_progress` **hoặc** `blocked` — mỗi dòng vẫn giữ badge trạng thái riêng của nó |
| Completed | `completed` | task có status `completed` |

![MT-01B Assigned tasks — In progress](images/ui15-18/mt-01b-in-progress.png)

### 3.2 Responses

#### Thành công — `200 OK`

```json
{
  "status": "success",
  "data": [
    {
      "id": "TASK-001",
      "title": "Inspect charger C-03",
      "hubName": "Campus Core Hub",
      "equipmentId": "C-03",
      "incidentId": "IR-2048",
      "priority": "high",
      "status": "assigned",
      "assignedAt": "2026-09-25T14:25:00+07:00",
      "completedAt": null
    }
  ],
  "meta": {
    "counts": { "assigned": 3, "in_progress": 3, "completed": 3 }, // số trên 3 tab
    "openCount": 6, // = assigned + in_progress, dùng cho badge đỏ "My tasks" ở sidebar
    "team": { "id": "TEAM-B", "name": "Field Maintenance B", "hubs": ["Campus Core", "Library", "Dorm A"] },
    "syncedAt": "2026-10-01T14:52:00+07:00" // "Last checked 14:52 · live"
  }
}
```

Danh sách sắp theo `priority` (critical → high → medium → low), cùng priority thì task cũ hơn lên trước ("Sorted by priority, then oldest first"). Bảng ở tab Completed đổi cột `ASSIGNED` thành `COMPLETED`, dùng `completedAt` thay `assignedAt`.

Màu chấm `priority` trên UI:

| `priority` | Màu |
| --- | --- |
| `critical` | Đỏ đậm |
| `high` | Cam |
| `medium` | Xanh dương |
| `low` | Xám |

#### Rỗng ("No new tasks")

![MT-01D Assigned tasks — empty queue](images/ui15-18/mt-01d-empty.png)

Không có task nào ở tab đang chọn → vẫn `200`, `data: []`. FE tự hiện khung "No new tasks · New assignments from the System Operator show up here, and you get a notification." + dòng `syncedAt` ở `meta`.

#### Lỗi — `403 Forbidden`

```json
{
  "status": "error",
  "errorCode": "AUTH_403",
  "message": "Bạn không có quyền truy cập chức năng bảo trì."
}
```

### 3.3 Ghi chú

> **Business Rule:** `priority` = `low | medium | high | critical`, do System Operator đặt. Khi task mới được giao hoặc bị mở lại, BE bắn socket `maintenance.taskAssigned` để chuông thông báo + badge sidebar tự cập nhật (chữ "Live · synced 4s ago" trên header).

![MT-01C Assigned tasks — Completed (after TASK-001)](images/ui15-18/mt-01c-completed.png)

---

## 4. View Task Detail (UI-18 · UC-16 → UC-18)
*(Ref figma: MT-02A, MT-02B, MT-02C, MT-02E, MT-02H)*

### 4.1 Thông tin chung

| Thuộc tính   | Chi tiết |
| ------------ | -------- |
| **Tên API**  | Get Maintenance Task Detail |
| **Endpoint** | `/api/v1/maintenance/tasks/:taskId` |
| **Method**   | `GET` |
| **Mô tả**    | Xem chi tiết task: sự cố gốc, thiết bị, ảnh, lịch sử cập nhật và các bước được phép làm tiếp. |

![MT-02A Task detail — assigned](images/ui15-18/mt-02a-task-assigned.png)

### 4.2 Responses

#### Thành công — `200 OK`

```json
{
  "status": "success",
  "data": {
    "id": "TASK-001",
    "title": "Inspect charger C-03",
    "priority": "high",
    "status": "assigned",
    "hubName": "Campus Core Hub",
    "assignedAt": "2026-09-25T14:25:00+07:00",
    "assignedBy": { "name": "Trần Quốc Minh", "role": "SYSTEM_OPERATOR" },

    // Thanh tiến trình 4 bước, timestamp null = chưa tới bước đó
    "steps": [
      { "name": "assigned", "at": "2026-09-25T14:25:00+07:00" },
      { "name": "accepted", "at": null },
      { "name": "in_progress", "at": null },
      { "name": "completed", "at": null }
    ],

    "description": "Charging cable is damaged — the charger does not detect the e-bike.", // "PROBLEM REPORTED"

    // 3 card: HUB / EQUIPMENT / INCIDENT
    "hub": { "id": "HUB-01", "name": "Campus Core Hub", "location": "charging row C" },
    "equipment": { "id": "C-03", "type": "AC charger 7 kW", "statusNote": "Unavailable since 14:22" },
    "incident": { "id": "IR-2048", "severity": "high", "reportedAt": "2026-09-25T14:12:00+07:00", "source": "student_report" },

    "photos": ["https://.../ir-2048-1.jpg", "https://.../ir-2048-2.jpg"], // "PHOTOS FROM THE REPORT"

    "draftNote": null, // nội dung ô "NOTE" ngoài form, optional, gửi kèm lần cập nhật kế tiếp

    "allowedTransitions": ["accepted"], // quyết định nút nào hiện
    "block": null, // có giá trị khi status = blocked (xem 4.3)
    "result": null, // có giá trị khi status = completed (xem 4.3)

    "activity": [
      {
        "status": "assigned",
        "actor": { "name": "Trần Quốc Minh", "role": "SYSTEM_OPERATOR" },
        "note": "From incident IR-2048 (High). C-03 locked as Unavailable.",
        "at": "2026-09-25T14:25:00+07:00"
      }
    ]
  }
}
```

#### Lỗi — `404 Not Found`

```json
{
  "status": "error",
  "errorCode": "TASK_404",
  "message": "Không tìm thấy task hoặc task không được giao cho bạn."
}
```

### 4.3 Theo từng trạng thái

`allowedTransitions` quyết định nút hiển thị và dòng chữ hướng dẫn phía dưới form:

| `status` | Nút | Chữ hướng dẫn |
| --- | --- | --- |
| `assigned` | Accept task | "The System Operator sees your answer right away" |
| `accepted` | Report blocked · Start work | "Starting work moves the task to In progress" |
| `in_progress` | Report blocked · Mark completed | "Completing asks for the result of the repair" |
| `blocked` | Resume work | "Resuming moves the task back to In progress" |
| `completed` | — (chỉ đọc) | "Read-only - the System Operator reviews the result and reopens it" |

![MT-02B Task detail — accepted](images/ui15-18/mt-02b-task-accepted.png)
![MT-02C Task detail — in progress](images/ui15-18/mt-02c-task-in-progress.png)

**`block`** có giá trị khi `status: "blocked"`:

```json
"block": {
  "reason": "missing_parts",
  "note": "Replacement cable (Type 2, 5 m) not in the van — waiting for the warehouse.",
  "blockedAt": "2026-09-25T15:40:00+07:00"
}
```

![MT-02E Task detail — blocked](images/ui15-18/mt-02e-task-blocked.png)

**`result`** có giá trị khi `status: "completed"`:

```json
"result": {
  "text": "Replaced the charging cable on C-03. Tested with 2 e-bikes — both charge normally.",
  "reportedBy": "Phạm Minh Đức",
  "reportedAt": "2026-09-25T16:45:00+07:00"
}
```

![MT-02H Task detail — completed](images/ui15-18/mt-02h-task-completed.png)

### 4.4 Ghi chú

> Equipment (`C-03`) bị khoá `Unavailable` từ lúc task được tạo tới khi task `completed` và System Operator mở lại — `equipment.statusNote` đổi thành "Unavailable until SO reopens it" ở bước `in_progress` trở đi.

---

## 5. Update Task Status (UI-18 · UC-16, UC-17, UC-18)
*(Ref figma: MT-02D, MT-02F, MT-02G)*

### 5.1 Thông tin chung

| Thuộc tính   | Chi tiết |
| ------------ | -------- |
| **Tên API**  | Update Maintenance Task Status |
| **Endpoint** | `/api/v1/maintenance/tasks/:taskId/status` |
| **Method**   | `PATCH` |
| **Mô tả**    | Nhận task, bắt đầu làm, báo kẹt, tiếp tục, hoặc báo hoàn thành kèm kết quả. |

#### Request Body (Payload)

Client gửi khi bấm **"Accept task" / "Start work" / "Mark blocked" / "Resume work" / "Complete task"**:

```json
{
  "status": "blocked",
  "note": "Replacement cable (Type 2, 5 m) not in the van — waiting for the warehouse.",
  "blockReason": "missing_parts"
}
```

#### Bảng mô tả tham số Request

| Trường        | Kiểu   | Bắt buộc | Ràng buộc |
| ------------- | ------ | -------- | --------- |
| `status`      | String | Có       | `accepted` \| `in_progress` \| `blocked` \| `completed`, phải nằm trong `allowedTransitions`. |
| `note`        | String | Khi `completed` | Tối đa 1000 ký tự. Khi `completed` đây là field `Result` trong modal, **bắt buộc**. Khi `accepted`/`in_progress` thì optional, lấy từ ô "NOTE" ngoài form nếu người dùng có gõ sẵn. |
| `blockReason` | String | Khi `blocked`   | `missing_parts` (Missing parts or tools) \| `no_access` (Cannot access the equipment) \| `safety_risk` (Safety risk - needs another team) \| `other`. |

**Report blocked** (modal MT-02D), 4 lựa chọn đúng theo UI:

![MT-02D Report blocked (modal)](images/ui15-18/mt-02d-report-blocked-modal.png)

**Report result** (modal MT-02F / MT-02G) — nút "Complete task" bị khoá tới khi `note` (Result) có nội dung:

![MT-02F Report result — empty](images/ui15-18/mt-02f-report-result-modal-empty.png)
![MT-02G Report result — filled](images/ui15-18/mt-02g-report-result-modal-filled.png)

### 5.2 Responses

#### Thành công — `200 OK`

```json
{
  "status": "success",
  "message": "Task status updated",
  "data": {
    "id": "TASK-001",
    "status": "blocked",
    "updatedAt": "2026-09-25T15:40:00+07:00",
    "allowedTransitions": ["in_progress"]
  }
}
```

#### Lỗi 1 — `409 Conflict`

**Chuyển trạng thái không hợp lệ** (VD: `assigned` → `completed`)

```json
{
  "status": "error",
  "errorCode": "TASK_INVALID_TRANSITION",
  "message": "Không thể chuyển từ assigned sang completed.",
  "details": [{ "field": "status", "issue": "Allowed: accepted" }]
}
```

#### Lỗi 2 — `400 Bad Request`

**Hoàn thành mà thiếu kết quả**

```json
{
  "status": "error",
  "errorCode": "VALIDATION_ERROR",
  "message": "Vui lòng nhập kết quả sửa chữa trước khi hoàn thành.",
  "details": [{ "field": "note", "issue": "Required when status = completed" }]
}
```

### 5.3 Ghi chú

> **Business Rule:** Luồng `assigned → accepted → in_progress → completed`; từ `accepted`/`in_progress` có thể sang `blocked`, và `blocked → in_progress` khi làm tiếp. Mỗi lần cập nhật thêm 1 dòng vào `activity` và báo cho System Operator (socket `maintenance.taskStatusChanged`). Thiết bị vẫn **Unavailable** cho tới khi SO mở lại.

---

P/s: Có gì hú mình sửa lại nha. Cảm ơn!
