# Hiệu năng và mô phỏng sinh viên

Đã bổ sung [preset 5–2.000 user và bài tăng tải theo từng mốc](SCALING.md). Dùng `students:scale` để quan sát và tăng thủ công, hoặc `students:ladder` cho lịch k6 liên tục có dừng theo ngưỡng. Các profile cũ dưới đây vẫn giữ nguyên để tương thích.

Chuẩn bị backend, database, manifest và `STUDENT_SIMULATOR_PASSWORD` theo [README](README.md). Chạy lệnh dưới đây từ root. Cấu hình tải nằm trong `config/load-*.json`; chọn **cả profile lẫn JSON** khi đổi workload.

```bash
npm run students:smoke
npm run students:load
npm run students:load -- -e SIM_PROFILE=normal -e SIM_CONFIG=../config/load-normal.json -e SIM_STUDENTS=20
npm run students:load -- -e SIM_PROFILE=arrival -e SIM_CONFIG=../config/load-arrival.json
```

Các lệnh npm dùng được trong Bash và PowerShell. `SIM_STUDENTS` là số VU cố định hoặc trần VU, tối đa 2.000 và phải đủ account sau `SIM_ACCOUNT_OFFSET`. Một VU giữ một account độc quyền; các lượt sau dùng lại token, đọc trạng thái mới rồi mới chọn hành vi. Chỉ profile `login` chủ động đăng nhập lại mỗi iteration. Request đọc gặp 401 vẫn có cơ chế đăng nhập lại như trước.

| Profile | Executor / quy mô mặc định | Công việc |
| --- | --- | --- |
| baseline | constant-vus, 5 VU / 2m | Đặt/hủy chỗ đỗ để có đường cơ sở ngắn. |
| normal | ramping-vus, tối đa 20 / 10m | Hỗn hợp xe chung, đỗ, sạc. |
| peak | ramping-vus, tối đa 50 / 10m | Tăng theo các mức 1/4 → 1/2 → toàn bộ → 0. |
| spike | ramping-vus, tối đa 50 / 4m | Tăng từ 1/4 lên toàn bộ rồi hạ về 1/4 → 0. |
| stress | ramping-vus, tối đa 100 / 10m | Tăng theo bậc, có trần; tự chỉnh các lần chạy sau. |
| arrival | constant-arrival-rate, 1 iteration/s / 2m | Đặt/hủy chỗ đỗ; cấp sẵn 5 VU, tối đa 20. |
| hotspot | ramping-vus, tối đa 20 / 5m | Tập trung điểm xuất phát và đỗ/sạc ở hub Bách Khoa. |
| contention | constant-vus, 5 / 2m | Tìm tối đa một xe ở hub Bách Khoa rồi đặt/hủy, tăng khả năng tranh tài nguyên. |
| login | constant-vus, 5 / 30s | Đăng nhập và đồng bộ trạng thái mỗi iteration, không tạo booking. |

Normal/hotspot dùng các mức 1/4 → toàn bộ → toàn bộ → 0. Bốn stage có thời gian bằng nhau, stage cuối nhận phần mili giây dư. Peak và stress khác nhau ở quy mô mặc định. Đây là workload giới hạn, chưa có điều khiển VU tự động dựa trên sức khỏe backend. Contention không bảo đảm mọi request luôn chọn cùng xe; bài test tranh đúng một xe đã có trong regression suite.

## Đơn vị công việc và giới hạn

Một iteration load gồm đồng bộ trạng thái và tối đa **một hành trình**; `mixed.journeysPerStudent` chỉ dùng ở chế độ mixed cũ. Closed model nghỉ theo `mixed.thinkSeconds` giữa các lượt; khi đang bận/hết thời gian thì nghỉ 1 giây để tránh vòng lặp dồn dập. Arrival-rate đã có bộ lập lịch k6 nên không thêm khoảng nghỉ này. Think time bên trong hành trình và chờ di chuyển/check-in vẫn dùng giờ thực.

Arrival-rate là iteration/giây, **không phải RPS hay số booking thành công/giây**. Một iteration có thể chỉ đọc rồi bỏ qua account đang bận, không tìm được tài nguyên hoặc thiếu thời gian để đi tiếp. Đọc cả `results` và `journeys` trước khi đánh giá lượng công việc đạt được. `completionRate` là số hành trình outcome `completed` chia tổng kết quả hành trình xe/đỗ/sạc, gồm cả cancel/skip/thiếu thời gian; null nếu chưa có hành trình. Run chỉ đặt/hủy có completionRate bằng 0 là đúng.

Không ép kết thúc trip hay reset account để giữ rate. Tăng `maxDuration`/gracefulStop phù hợp với hành trình thực; no-show cần ít nhất khoảng 20 phút và worker chạy. Các profile hỗn hợp mặc định 10 phút có thể bỏ qua nhánh no-show do thiếu ngân sách. Khi ramp-down ngắt một lượt, log/report giữ ID để đối chiếu; native iterations có thể tính cả lần bị ngắt khi đang nghỉ, còn `incomplete` đếm phần xử lý chưa kết thúc.

## Ngưỡng và số đo

Chỉnh JSON, không dùng native `--vus/--duration/--iterations` để ghi đè scenario:

```json
"load": {
  "rate": 1,
  "preAllocatedVUs": 5,
  "p95Ms": 2000,
  "maxFailureRate": 0.05
}
```

`rate` là số nguyên 1–1.000; `preAllocatedVUs` từ 1 đến `students`. Hai trường chỉ điều khiển executor arrival; JSON vẫn được kiểm tra hợp lệ ở các profile khác. Khi giảm students dưới preAllocatedVUs, sửa JSON tương ứng. Không phân bổ vượt pool để giữ rate.

Mọi load profile có ngưỡng p95 HTTP, tỷ lệ HTTP lỗi, student failures bằng 0 và checks 100%; arrival thêm `dropped_iterations == 0`. Ngưỡng ví dụ là lựa chọn ban đầu, chưa phải SLO. HTTP failure rate vẫn gồm 4xx bị k6 tính là lỗi, kể cả conflict nghiệp vụ đã được xử lý. `apiFailureClasses` tách auth/timeout/network/5xx/429/conflict/contract; `results` tách từ chối hợp lệ, thiếu tài nguyên, failed và uncertain. Một 409 lạ vẫn làm hành trình thất bại.

`run.finished` và metrics JSON có RPS thực, p50/p95/p99, latency/request count từng operation, VU quan sát/cấp phát, iteration started/finished/native interrupted/dropped và kết quả nghiệp vụ. `observedVUs` dùng mẫu gauge của k6; test quá ngắn có thể thiếu mẫu. Tên operation cố định, ID account/resource chỉ nằm trong log, không làm tăng số metric series. `httpRps` gồm login/đọc/ghi và đối soát; không phải throughput nghiệp vụ. K6 trả mã lỗi khi vượt threshold; không dùng riêng status `completed` để suy ra đã trả xe thành công.

## Lưu và xem báo cáo

Tạo thư mục `tools/student-simulator/output` trước khi ghi file (Bash: `mkdir -p ...`; PowerShell: `New-Item -ItemType Directory -Force ...`). Dùng run ID mới mỗi lần:

```bash
npm run students:load -- -e SIM_RUN_ID=load-local-01 --log-format=raw --console-output output/load-local-01.events.jsonl
npm run students:report -- load-local-01
```

Output tính từ workspace tool. File `.metrics.json` lưu chi tiết, `.report.md` có bảng latency từng API. `metrics.performance.status` đánh giá các ngưỡng hiệu năng riêng; verdict correctness vẫn cần bằng chứng API/DB như phase 4. Thiếu snapshot DB có thể khiến report trả `INCONCLUSIVE`/exit 2 dù ngưỡng hiệu năng đạt. Profile login không xác minh hành trình nghiệp vụ. Audit thêm request đồng bộ và log nên cần ghi rõ đã bật khi so sánh benchmark. Không tự xóa dữ liệu sau test.

Dashboard có sẵn trong k6, không cần cài Grafana server. Bash:

```bash
K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT=output/load-dashboard.html npm run students:load
```

PowerShell:

```powershell
$env:K6_WEB_DASHBOARD = 'true'
$env:K6_WEB_DASHBOARD_EXPORT = 'output/load-dashboard.html'
npm run students:load
```

Dashboard gốc của k6 (v2.4.0) kéo trang lên mỗi lần cập nhật dữ liệu. Để đọc số liệu khi cuộn xuống, mở dashboard qua proxy ở một terminal khác trong lúc k6 đang chạy:

```bash
npm run students:dashboard
```

Sau đó mở `http://localhost:5666`. Proxy chuyển tiếp tới `http://127.0.0.1:5665` (đổi bằng `DASHBOARD_TARGET`; đổi cổng proxy bằng `DASHBOARD_PROXY_PORT`) và chèn bản vá giữ vị trí cuộn, xem [scripts/dashboard-proxy.ts](scripts/dashboard-proxy.ts). Vẫn có thể mở trực tiếp `http://localhost:5665` khi đang chạy. Đóng trang nếu k6 còn chờ thoát; có thể đặt `K6_WEB_DASHBOARD_PORT=-1` để chỉ xuất HTML. Xem [tài liệu dashboard chính thức](https://grafana.com/docs/k6/latest/results-output/web-dashboard/). Để thu từng sample theo thời gian/operation, thêm `--out json=output/load-samples.json`; file này có thể lớn.

## Tăng tải và quan sát máy phát tải

Tăng dần 5 → 20 → 100 → 500 → 1.000 → 2.000 VU qua các lần chạy riêng, kiểm tra kết quả trước khi tăng. Ví dụ giữ constant-vus: `npm run students:load -- -e SIM_STUDENTS=100`. Không chạy đồng thời các process với dải account trùng nhau. Arrival cần chỉnh cả rate, VU cấp sẵn và trần VU; dropped là công việc chưa được khởi phát, không phải request đã gửi rồi bị backend từ chối.

Bash/Linux có thể đo CPU và peak RSS của cả npm/k6 bằng `/usr/bin/time -v npm run students:load`; PowerShell theo dõi process k6 trong Task Manager hoặc `Get-Process k6 | Select-Object CPU,WorkingSet64`. Lưu thông số máy, commit, config, bật/tắt audit và các workload khác cùng chạy khi so sánh.

Backend/DB hiện chưa có bộ thu CPU/RAM, connection pool, query latency hay event-loop lag gắn với báo cáo này. Cần instrumentation ở server/PostgreSQL trước khi kết luận bottleneck; HTTP latency không đủ để xác định DB nghẽn. Chưa nghiệm thu failure injection, load balancing, phân tán tải, telemetry GPS/pin hoặc quy mô 2.000 sinh viên.

## Kết quả nghiệm thu phase 5 — 22/11/2026

Môi trường: WSL2 Linux x64, Ryzen 7 7435HS / 16 logical CPU, RAM WSL khoảng 11,5 GiB, Node 24.22.3, k6 2.4.0; HEAD `28bb311` với thay đổi chưa commit. Backend hiện tại chạy cổng 4001, worker tắt, PostgreSQL trong container. Regression fixture chạy cùng thời điểm, vì vậy đây là xác minh chức năng workload và thu số đo, chưa phải benchmark cô lập.

Mỗi run qua `npm run students:load` từ root, 2 account riêng / 8 giây, gracefulStop 3 giây, request timeout 500 ms, jitter/think bằng 0, audit bật. Ba profile đầu cùng đặt/hủy chỗ đỗ để kiểm tra executor, **không dùng toàn bộ phối trộn mặc định của normal**. Các lượt thiếu ngân sách gần cuối run không tạo booking. Profile login chỉ đăng nhập/đọc.

| Profile | HTTP requests | RPS thực | p95 ms | Đặt/hủy thành công | Iterations / dropped |
| --- | --- | --- | --- | --- | --- |
| baseline | 586 | 70,41 | 22,04 | 30 | 38 / 0 |
| arrival, 1 iteration/s | 108 | 13,49 | 17,22 | 4 | 8 / 0 |
| normal, ramping 1–2 VU | 339 | 41,31 | 18,63 | 16 | 23 / 0 |
| login | 776 | 95,73 | 47,13 | — | 86 / 0 |

Cả bốn run đạt thresholds, 0 student failure/uncertain/incomplete. Baseline dùng 0,99 giây user CPU + 0,48 giây system CPU cho chuỗi npm/k6, peak RSS 74.396 KiB theo `/usr/bin/time -v`; đây không phải RAM tổng của backend/DB. CPU trung bình tiến trình theo time khoảng 16% của một core. Không ngoại suy số đo này thành sức chứa 2.000 VU.

Artifacts local: `output/phase5-final-<profile>.{events.jsonl,metrics.json,resource.txt}`; baseline có thêm `.dashboard.html` và `.report.{json,md}`. Report baseline ghi hiệu năng PASS, đỗ/hủy PASS, correctness toàn cục INCONCLUSIVE do chưa thu snapshot DB. Có 71 ca regression/config/report đạt và typecheck đạt; trong đó test HTTP fixture xác nhận session qua nhiều lượt, arrival/ramping/login, từ chối native override và không lộ credential. Không reseed/reset database khi chạy nghiệm thu.
