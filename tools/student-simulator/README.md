# Student simulator — k6

**Giai đoạn 1–5 đã triển khai.** k6 chạy các hành vi sinh viên, các profile tải và thu bằng chứng. Node dùng cho bước xuất manifest, đọc file báo cáo, kiểm tra kiểu và test fixture.

## Chạy từ root

Cần backend/PostgreSQL đang chạy, Node.js 24+ cho tooling và **k6 2.x** trên PATH (đã kiểm thử 2.4.0). Cài k6 theo [hướng dẫn chính thức](https://grafana.com/docs/k6/latest/set-up/install-k6/); npm không cài binary k6. Trên PowerShell có thể dùng `winget install k6 --source winget`, rồi mở terminal mới.

`npm ci` cài dependency repo. Pool sinh viên phải đã được nạp từ seed trước đó. Nếu chưa có, chủ động chạy `npm run db:seed --workspace server` khi phù hợp; lệnh này nạp toàn bộ seed và có thể reset fixture khác. Tool không tự seed/reset DB.

```bash
k6 version
npm run students:prepare
```

Prepare chỉ xuất 2.000 ID/email từ `server/prisma/data/users.ts` vào `.local/accounts.json`, không tạo account trong DB và không xuất password/hash.

Bash/WSL:

```bash
export STUDENT_SIMULATOR_PASSWORD='StudentPassword123!'
npm run students:smoke
npm run students:mixed -- -e SIM_STUDENTS=5
```

PowerShell:

```powershell
$env:STUDENT_SIMULATOR_PASSWORD = 'StudentPassword123!'
npm run students:smoke
npm run students:mixed -- -e SIM_STUDENTS=5
```

Mật khẩu trên là của account mô phỏng trong seed phát triển; dùng giá trị tương ứng nếu đã đổi. **k6 không tự đọc `.env`**. Biến môi trường đặt trong terminal chạy tool, không cần thêm Node launcher.

- `students:smoke` kiểm tra đăng nhập và đồng bộ trạng thái.
- `students:simulate` chạy một hành trình xe chung cho mỗi VU theo cấu hình giai đoạn 2.
- `students:mixed` chạy hỗn hợp mượn xe, đỗ và sạc. Mỗi VU giữ phiên đăng nhập riêng và có thể thực hiện nhiều hành trình liên tiếp. Trước mỗi lượt, tool dùng snapshot mới nhất. Nếu còn hold/trip/parking/charging, kết quả là `skipped_busy` kèm ID phiên cần kiểm tra.
- `students:load` mặc định chạy baseline 5 VU trong 2 phút, liên tục đặt/hủy chỗ đỗ. Chọn profile và mức tải theo [hướng dẫn hiệu năng](LOAD_TESTING.md).
- `students:scale` chạy hỗn hợp ở một mốc cố định (mặc định 5 user); có sẵn các file cho **5, 10, 20, 50, 200, 500, 700, 1.000, 1.500 và 2.000 user**. `students:ladder` tăng lần lượt qua cả 10 mốc. `students:breakpoint` giữ trần 2.000 account nhưng tăng số hành trình bắt đầu mỗi phút cho tới khi vượt ngưỡng, để tìm điểm quá tải. Xem [quy trình tăng tải và theo dõi RAM/CPU](SCALING.md).

## Cấu hình

Ba lệnh đọc lần lượt [default.json](config/default.json), [ride.json](config/ride.json) và [mixed.json](config/mixed.json). Dùng `SIM_*` để ghi đè cấu hình chung.

```bash
npm run students:smoke -- -e SIM_STUDENTS=5 -e SIM_MAX_DURATION=30s
npm run students:simulate -- -e SIM_BASE_URL=http://localhost:4000/api/v1
```

| JSON | Biến môi trường | Mặc định |
|---|---|---|
| `baseUrl` | `SIM_BASE_URL` | `http://localhost:4000/api/v1` |
| `students` | `SIM_STUDENTS` | 5 |
| `accountOffset` | `SIM_ACCOUNT_OFFSET` | 0 |
| `accountsFile` | `SIM_ACCOUNTS` | `../.local/accounts.json` |
| `maxDuration` | `SIM_MAX_DURATION` | Smoke `30s`, ride/mixed `30m` |
| `gracefulStop` | `SIM_GRACEFUL_STOP` | Smoke `5s`, ride/mixed `2m` |
| `requestTimeout` | `SIM_REQUEST_TIMEOUT` | `5s` |
| `readRetries` | `SIM_READ_RETRIES` | 1 |
| `maxPages` | `SIM_MAX_PAGES` | 100 |

`-e SIM_CONFIG=../config/custom.json` chọn JSON khác. Đường dẫn config tương đối tính từ **entrypoint trong scenarios/**, không theo thư mục gọi npm. `accountsFile`/SIM_ACCOUNTS tương đối tính từ thư mục chứa config. Chấp nhận đường dẫn tuyệt đối/file URL và dấu cách; quote cả đối số khi đường dẫn có dấu cách.

Biến môi trường ghi đè JSON. Unknown field/biến `SIM_*` và config Node cũ bị từ chối. Các cờ cũ `--students/--duration/--max-rps/--max-in-flight` không còn dùng. `--config` của k6 là options file riêng, không phải JSON ứng dụng; không dùng nó hoặc native workload overrides như `--vus/--duration/--iterations` để đổi workload này.

Với smoke/ride/mixed, `maxDuration` là giới hạn thực **tối đa**; đủ VU kết thúc công việc thì dừng ngay. Với load, đây là thời gian duy trì workload (ít nhất 4 giây). Cho phép tối đa 24 giờ; gracefulStop thêm tối đa 2 phút (cho phép 0); timeout/request tối đa 2 phút. Duration dùng ms/s/m/h, hỗ trợ dạng `1m30s`. GET retry hữu hạn với network/timeout/429/5xx; GET 401 re-login và đọc lại một lần. Login POST và các thao tác ghi không tự retry; 403/identity không retry.

Các trường `ride` chỉnh trong JSON, không có CLI riêng:

| Trường | Mặc định / ý nghĩa |
|---|---|
| `randomSeed`, `thinkTimeSeconds` | 261, `[1,3]`; lựa chọn riêng mỗi account và khoảng chờ giữa thao tác |
| `cancelProbability` | 0.15; đặt 1 để chỉ đặt/hủy, 0 để chỉ đi/trả |
| `speedKmh` | E_BIKE 15, E_MOPED 25, E_MOTORCYCLE 30; giới hạn cấu hình 5–40 |
| `pickupHubWeights`, `destinationHubWeights` | `{}` chọn đều; khi khai báo, chỉ hub có weight > 0 được chọn; điểm đi/đến khác nhau |
| `vehicleLimit`, `selectionAttempts` | Tối đa 30 ứng viên đúng loại mỗi hub sau khi lọc tại tool; tối đa 3 lần tìm |
| `vehicleCategoryWeights` | E_BIKE 30, E_MOPED 30, E_MOTORCYCLE 40; chọn loại trước mỗi hành trình mượn xe |
| `returnAttempts` | 3; đọc lại điều kiện nếu hub đầy hoặc bị tranh chỗ trả |
| `reconcileAttempts`, `reconcileDelaySeconds` | 3 lần, chờ 1 giây để quan sát kết quả ghi chưa rõ |
| `arrivalPollSeconds` | 5; chu kỳ hỏi `GET /tracking/trips/:tripId/status` khi đang đi xe |

Sau khi lấy xe, VU **không tự quyết định đã tới nơi**: nó hỏi `GET /tracking/trips/:tripId/status` mỗi `arrivalPollSeconds` và chỉ gọi API trả xe khi backend báo `state = ARRIVED` (tức iot-simulator đã phát `trip.arrived`). Vì vậy cần chạy backend cùng iot-simulator và fake-azure. Nếu hết thời gian chạy mà chưa có `ARRIVED`, VU dừng với `blocked_return` / `ARRIVAL_NOT_REPORTED` và không trả xe.

Thời gian ước tính = estimatedDistanceKm từ backend / tốc độ × 3.600, chỉ dùng để kiểm tra trước khi đặt xe: nếu dự kiến không đủ thời gian còn lại (có chừa thời gian cho API/think time), VU báo `insufficient_time`. Tool không gửi pin/GPS hoặc `endBatterySoc`.

Một VU dùng một account theo `accountOffset + idInTest - 1`; phải đủ pool, không modulo. Giai đoạn này chỉ hỗ trợ một scenario local; chưa hỗ trợ distributed segments hoặc nhiều process cùng chia pool tự động. Nếu chủ động chạy nhiều process, dùng các khoảng offset không giao nhau; ngưỡng ready vẫn áp dụng riêng từng run.

## Cấu hình hành vi hỗn hợp

| Trường trong `mixed` | Mặc định | Ý nghĩa |
|---|---|---|
| `actionWeights` | ride 4, parking 3, charging 3 | Chọn một hành trình cho mỗi lượt. Dùng 0 để tắt nhóm. |
| `variantWeights` | normal 80, cancel 8, reschedule 6, extend 3, late 2, no_show 1 | Nhánh của đỗ/sạc. Gia hạn áp dụng cho đỗ. Xe chung dùng cấu hình `ride` riêng. |
| `journeysPerStudent`, `startJitterSeconds`, `thinkSeconds` | 1, 5 giây, 2 giây | Số lượt tối đa, độ lệch lúc bắt đầu và khoảng nghỉ giữa các lượt. |
| `hubIds` | mọi hub ACTIVE | Lọc hub cho đỗ/sạc. |
| `vehicleCategoryWeights` | E_BIKE 30, E_MOPED 30, E_MOTORCYCLE 40 | Chọn loại xe cá nhân một lần cho mỗi VU, giữ nguyên qua các lượt đỗ/sạc. |
| `bookingLeadSeconds`, `bookingMinutes`, `dwellSeconds` | 15 giây, 35 phút, 30 giây | Khoảng chuẩn bị trước giờ đặt, độ dài lịch và thời gian sử dụng trước khi kết thúc sớm. |
| `rescheduleSeconds`, `lateSeconds` | 20, 90 | Dịch lịch về sau hoặc đến muộn trong cửa sổ còn hợp lệ. |
| `noShowPollSeconds`, `noShowWaitSeconds` | 10, 120 | Khoảng đọc và giới hạn quan sát sau thời hạn đến. Worker cần chạy để lưu `EXPIRED`. |
| `issueProbability` | 0 | Xác suất báo sự cố sau một phiên đã hoàn tất. Thiết bị phải vừa được VU sử dụng và còn rảnh khi kiểm tra. Backend có thể chuyển thiết bị sang bảo trì. |

Để thử riêng một nhánh, đặt trọng số của hành trình và nhánh cần thử thành 1, rồi đặt các trọng số còn lại thành 0. Với no-show, để `maxDuration` ít nhất 20 phút để đủ thời gian chờ cửa sổ 15 phút và worker. Tránh dùng cùng tài khoản cho các lần chạy song song.

Tất cả preset đã dùng ba loại xe theo trọng số 30/30/40. `mixed.vehicleCategoryWeights` áp dụng cho xe cá nhân; `ride.vehicleCategoryWeights` áp dụng cho mượn xe chung. Xe cá nhân giữ loại trong suốt phiên VU, xe chung chọn lại mỗi hành trình. Có thể đặt weight bằng 0 để tắt một loại. Trọng số là phân phối ngẫu nhiên, không bảo đảm đúng tỷ lệ hoặc đủ ba loại trong một run 5 user. Muốn thử chắc chắn từng loại, đặt trọng số loại đó bằng 1 và hai loại còn lại bằng 0.

Config cũ `mixed.vehicleCategory` vẫn chạy như chế độ một loại; không khai báo đồng thời với `mixed.vehicleCategoryWeights`. Hết xe/chỗ đúng loại sẽ báo unavailable/no_vehicle, không âm thầm đổi loại. Log có `privateVehicleCategory`/`vehicleCategory`; summary và report có `byVehicleCategory` tách kết quả theo loại và hành vi.

Simulator dùng API backend hiện có `GET /hubs/:hubId/vehicles`, không truyền `category` hoặc `limit`. Tool nhận toàn bộ danh sách, lọc xe AVAILABLE đúng loại đã chọn rồi mới áp dụng `ride.vehicleLimit`. Backend không cần hỗ trợ lọc loại xe; nếu danh sách chỉ có loại khác thì kết quả là `no_vehicle`. Response có thể lớn hơn do lấy toàn bộ xe tại hub, cần tính chi phí này khi đọc số đo tải. Giới hạn ứng viên tại tool không làm giảm kích thước response.

## Kết quả và kiểm tra

- `student.ready`: đã login/sync đầy đủ; xem `ride.progress` để biết bot đang đặt, nhận, di chuyển hay trả xe.
- `ride.finished`: outcome completed/cancelled/rejected/no_vehicle/skipped_busy/insufficient_time/blocked_return/uncertain/failed, có stage và vehicle/reservation/trip/hub IDs.
- Với `students:mixed`, xem `journey.progress` và `journey.finished` theo `accountId`/ `step`. `run.finished.results` đếm từng outcome theo ride, parking, charging và issue. `no_show` chỉ xuất hiện sau khi API xác nhận đã lưu `EXPIRED`. Một run có thể kết thúc bình thường với vài lượt bị từ chối hoặc hết chỗ. Xem số lượt `completed` và `reported` để biết hành vi nào thực hiện được.
- `student.failed`: kind/status/code/operation đã lọc bí mật; không in body/token/password.
- `run.finished`: planned/started/ready/failed/incomplete, HTTP count/failure rate/latency và apiFailures.
- Ride thresholds: ready/finished bằng students, failed/uncertain/unfinished bằng 0, checks 100%. `run.finished.status=completed` nghĩa là các VU đã được xử lý; `outcomes.completed` mới là số hành trình thực sự trả xe. Từ chối nghiệp vụ đã biết/hết xe/skip không tính là lỗi kỹ thuật; không chấp nhận mọi 409. HTTP lỗi đã phục hồi vẫn có trong metrics.
- Timeout/network/5xx hoặc response ghi không đọc được: chỉ đối soát bằng GET, không lặp POST/PATCH. Không chứng minh được thì `uncertain`, dừng hành trình và giữ ID. Lần trả tiếp theo chỉ được thử sau từ chối NO_PARKING_AVAILABLE rõ ràng và đọc lại điều kiện.
- Hub vẫn đầy sau số lần cho phép: `blocked_return`, trip còn ONGOING và lần chạy thất bại; không chuyển xe tức thì sang hub khác. Nếu xe vừa được người khác nhận/giữ lại khi kiểm tra release, tool có thể ghi uncertain vì chưa đủ bằng chứng; giai đoạn 4 cần evidence mạnh hơn để phân biệt cạnh tranh với lỗi giải phóng.
- Ctrl+C/SIGTERM dùng lifecycle native k6, không còn cancellation/exit code của Node. Lượt bị ngắt có thể chưa phát student.failed. Xem incomplete, output k6 và exit code; tool không xóa phiên nghiệp vụ.
- K6 HTTP debug bị từ chối vì có thể lộ credential. Tránh bật debug qua công cụ bên ngoài.

```bash
npm run typecheck:student-simulator
npm run test:student-simulator
```

**Giai đoạn 3 đã kiểm tra trên API/PostgreSQL:** đỗ/sạc thông thường, hủy, đổi lịch và đến trễ, gia hạn đỗ và một báo sự cố trên chỗ đỗ. Phiên hỗn hợp 5 VU hoàn tất 5 lượt mượn xe, 2 lượt đỗ và 3 lượt sạc. Cả hai ca no-show chờ đủ 15 phút và được worker chuyển sang `EXPIRED` trong PostgreSQL, không có session. Typecheck tool/backend và 58 ca test đạt. Lịch sử kiểm tra được giữ trong DB.

**Giai đoạn 2 đã kiểm tra trên API/PostgreSQL:** một hành trình Bách Khoa → IU chờ 120 giây, một lượt đặt/hủy và hai request tranh một xe. Chỉ một request được cấp xe. Đối chiếu DB xác nhận đúng trạng thái trip, hold và chỗ đỗ.

Muốn lưu metrics k6 trực tiếp, tạo thư mục output và truyền `--summary-export output/smoke.json`. Đường dẫn output tính từ workspace `tools/student-simulator`. Có thể dùng `--out json=output/metrics.json` cho từng sample.

## Báo cáo tính đúng đắn

Chạy từ root trong Bash/WSL với một mã riêng cho mỗi lần chạy. Chế độ audit áp dụng cho `students:mixed`.

```bash
mkdir -p tools/student-simulator/output
run_id=phase4-local-01
npm run students:mixed -- -e "SIM_RUN_ID=$run_id" -e SIM_STUDENTS=5 \
  -e SIM_ENVIRONMENT=local -e "SIM_GIT_COMMIT=$(git rev-parse HEAD)" \
  --log-format=raw --console-output "output/$run_id.events.jsonl"
npm run students:report -- "$run_id"
```

`SIM_ENVIRONMENT` và `SIM_GIT_COMMIT` là tùy chọn. Commit chỉ ghi HEAD lúc chạy, nên ghi riêng nếu có thay đổi chưa commit. Sau một lượt lỗi hoặc Ctrl+C, vẫn có thể chạy lệnh report để xem phần bằng chứng đã thu được. `gracefulStop` là thời gian thêm ở cuối scenario; profile giảm VU cũng dùng cùng giá trị cho `gracefulRampDown`.

Để kiểm tra allocation, overlap lịch, sức chứa hub và cờ tài nguyên từ trạng thái toàn cục, lưu hai snapshot PostgreSQL của **cùng database mà backend đang dùng**. Chạy lệnh đầu ngay trước k6 và lệnh thứ hai sau khi k6 đã dừng, rồi mới tạo report.

```bash
audit_dir=tools/student-simulator
sudo docker exec -i pg-18-alpine psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d emobility \
  < "$audit_dir/scripts/audit-snapshot.sql" > "$audit_dir/output/$run_id.before.db.json"

# Chạy students:mixed với SIM_RUN_ID và console-output như trên.

sudo docker exec -i pg-18-alpine psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d emobility \
  < "$audit_dir/scripts/audit-snapshot.sql" > "$audit_dir/output/$run_id.after.db.json"
npm run students:report -- "$run_id"
```

Script snapshot thực hiện một lần đọc nhất quán trong transaction chỉ đọc. Chỉnh tên container, user và database theo môi trường. Nếu thiếu snapshot PostgreSQL hợp lệ, báo cáo vẫn có kết quả từ API và ghi `INCONCLUSIVE` cho phần toàn cục.

| Kết quả | Ý nghĩa |
|---|---|
| `PASS` | Các quy tắc áp dụng đạt trong phạm vi bằng chứng đã thu. |
| `FAIL` | Có hành vi lỗi hoặc phát hiện vi phạm. |
| `INCONCLUSIVE` | Thiếu bằng chứng, còn thao tác chưa xác định, hoặc baseline đã có vi phạm. |
| `NOT EXECUTED` | Chưa quan sát lượt chạy hay hành vi tương ứng. |

Mã thoát của lệnh report là 0 cho PASS, 1 cho FAIL, 2 cho INCONCLUSIVE hoặc NOT EXECUTED. Mở `output/<run-id>.report.md` để xem nhanh. File `.report.json` chứa metrics, thresholds, ID vi phạm, khác biệt snapshot và các mục `interruptedJourneys`, `unresolved`, `newActive` cần đối chiếu. Hai snapshot toàn cục chỉ đại diện cho hai thời điểm. Kiểm tra trong run dựa trên timeline từng request và khoảng thời gian thực tế của các session hoàn tất có bằng chứng. Vi phạm mới trong DB có thể đến từ hoạt động song song khác.

Nghiệm thu giai đoạn 4 gồm 64 test và một lượt API/PostgreSQL thật với 3 VU, 6 hành trình hoàn tất và 123 request. Báo cáo lượt thật ghi `INCONCLUSIVE` do `TRIP-998877` đã lệch trạng thái trong baseline. Ca SIGINT với HTTP fixture xác nhận báo cáo giữ ID booking đã tạo trước khi bị ngắt.

Giai đoạn 5 đã kiểm tra 71 ca test và typecheck; chạy thật 4 profile giới hạn 2 VU, xuất dashboard HTML và báo cáo latency từng API. Xem [cấu hình tải, số đo và giới hạn](LOAD_TESTING.md).

## Tiến độ và phần cần điều chỉnh

| Giai đoạn mới | Trạng thái | Còn lại / dependency |
|---|---|---|
| 1. k6 + tài khoản/session | **Xong** | Smoke đọc API riêng; runtime loader dùng chung cho các entrypoint k6. |
| 2. Mượn xe | **Xong** | Một hành trình/VU, hủy, đối soát, kiểm tra persisted state và metrics; giờ thực, chưa GPS. |
| 3. Đỗ/sạc/tình huống | **Đã triển khai** | Cấu hình hỗn hợp, kiểm tra bundle và trạng thái từ API. |
| 4. Correctness/report | **Đã triển khai** | Log theo run, snapshot API/DB, invariant, ID của phiên dang dở và báo cáo JSON/Markdown. |
| 5. Hiệu năng/vận hành | **Đã triển khai** | 10 profile và 10 preset quy mô 5–2.000 user, session qua nhiều iteration, arrival-rate, thresholds, thống kê theo API, dashboard k6 và báo cáo. Đã chạy tải nhỏ; sức chịu tải tại các mốc lớn cần benchmark riêng. |

Backend giai đoạn 3 bổ sung `linkedParking` vào chi tiết sạc và lọc theo loại xe nếu đổi sang chỗ sạc khác. Khởi động lại backend nếu tiến trình không có chế độ watch. Xem [kế hoạch 5 giai đoạn](IMPLEMENTATION_PLAN.md) và [ghi chú API](API_NOTES.md).
