# Tăng tải từ demo đến 2.000 sinh viên

Các preset mới dùng chung hành vi hỗn hợp xe chung/đỗ/sạc (trọng số 4/3/3), hủy/đổi lịch/gia hạn/đến trễ, think time và chờ nghiệp vụ theo giờ thực. Tắt no-show và issue trong các preset này để tránh phải chờ cửa sổ hết hạn dài hoặc liên tục chuyển thiết bị sang bảo trì. Các profile chuyên kiểm thử hai nhánh đó vẫn dùng được qua mixed config.

Cả xe cá nhân và xe chung dùng `vehicleCategoryWeights`: E_BIKE 30, E_MOPED 30, E_MOTORCYCLE 40. Xe cá nhân giữ một loại cho mỗi sinh viên; xe chung chọn loại cho từng hành trình. Có thể chỉnh riêng trong `mixed` và `ride`. Xem `byVehicleCategory` để phân biệt lượt đã thử/thành công/không có tài nguyên theo từng loại; đây là trọng số ngẫu nhiên, không phải quota bắt buộc.

| Nhóm | Số user / tên file trong config/scale |
| --- | --- |
| Demo | `users-5.json`, `users-10.json`, `users-20.json` |
| Các mức tải | `users-50.json`, `users-200.json`, `users-500.json`, `users-700.json`, `users-1000.json`, `users-1500.json` |
| Peak theo pool hiện tại | `users-2000.json` |

Một VU giữ một account riêng. Đây là số sinh viên đang được mô phỏng, không phải số request đồng thời; sinh viên có thể đang chờ di chuyển hoặc dùng dịch vụ. Tất cả preset giữ tải **5 phút**, tăng từ 0 đến mục tiêu trong **30 giây**, thêm tối đa 2 phút gracefulStop. Tổng phần tải mỗi preset là 5m30s. Các mốc là mục tiêu cần đo; chưa xác nhận backend chịu được mốc nào ngoài các lượt thử nhỏ đã ghi.

## 1. Chạy từng mốc, quan sát rồi quyết định tăng

Chuẩn bị như [README](README.md): backend/DB chạy, pool 2.000 account đã seed, manifest và biến `STUDENT_SIMULATOR_PASSWORD`. Chạy smoke trước. Từ root:

```bash
npm run students:smoke
npm run students:scale
npm run students:scale -- -e SIM_CONFIG=../config/scale/users-10.json
npm run students:scale -- -e SIM_CONFIG=../config/scale/users-20.json
npm run students:scale -- -e SIM_CONFIG=../config/scale/users-50.json
```

Tiếp tục thay tên file theo bảng: 200 → 500 → 700 → 1.000 → 1.500 → 2.000. Lệnh giống nhau ở Bash và PowerShell. Cách chạy từng mốc cho phép xem RAM/CPU và report trước khi tăng tiếp; **không có vòng lặp tự chạy toàn bộ các preset**.

Để có dashboard và report, tạo thư mục `tools/student-simulator/output`, đặt môi trường như bên dưới rồi dùng một run ID mới mỗi lần:

```bash
export K6_WEB_DASHBOARD=true
export K6_WEB_DASHBOARD_EXPORT=output/scale-50-a.html
npm run students:scale -- -e SIM_CONFIG=../config/scale/users-50.json -e SIM_RUN_ID=scale-50-a --log-format=raw --console-output output/scale-50-a.events.jsonl
npm run students:report -- scale-50-a
```

PowerShell đặt biến bằng `$env:K6_WEB_DASHBOARD = 'true'` và `$env:K6_WEB_DASHBOARD_EXPORT = 'output/scale-50-a.html'`; phần lệnh npm giữ nguyên. Dashboard ở `http://localhost:5665`; để cuộn đọc số liệu mà trang không bị kéo lên, chạy `npm run students:dashboard` ở terminal khác rồi mở `http://localhost:5666` (xem LOAD_TESTING.md). Report có bảng theo mốc VU, HTTP count/p95/failure rate, cùng kết quả nghiệp vụ. Audit làm tăng số request đồng bộ; giữ cách bật/tắt audit nhất quán khi so sánh.

## 2. Tăng tải liên tục bằng k6

```bash
npm run students:ladder
```

Đọc [load-ladder.json](config/load-ladder.json), tăng đúng thứ tự **5 → 10 → 20 → 50 → 200 → 500 → 700 → 1.000 → 1.500 → 2.000**, giữ mỗi mốc 5 phút. Phần tải tổng cộng **55 phút**, gracefulStop thêm tối đa 2 phút. Có thể thêm `SIM_RUN_ID`, console-output và dashboard như trên.

K6 ramping-vus chuẩn bị VU cho trần của scenario từ đầu. Vì vậy bài ladder có thể tiêu thụ RAM của máy phát tải đáng kể ngay ở mốc demo; RAM k6 trong bài này không đại diện cho chi phí khởi tạo riêng của 5 user. Dùng các preset riêng để so RAM của từng quy mô. Backend chỉ nhận hành vi từ VU đã được kích hoạt theo các stage.

Mặc định dừng sớm nếu vượt ngưỡng: p95 HTTP 2 giây, tỷ lệ lỗi kỹ thuật API 5%, student failure > 0 hoặc check thất bại. Lỗi kỹ thuật gồm timeout/network/5xx/429/auth/contract/identity. Từ chối nghiệp vụ hợp lệ vẫn được ghi riêng trong outcomes và HTTP failure rate; chúng không tự làm tăng `api_technical_failed`. Từ chối không nhận diện được vẫn làm student/journey thất bại. Với profile ladder, `load.maxFailureRate` áp dụng cho lỗi kỹ thuật; các profile cũ vẫn giữ ngưỡng HTTP failure rate như trước.

`load.stopOnThreshold` bật cơ chế `abortOnFail`, `load.abortAfter` mặc định 30 giây để tránh đánh giá quá sớm. Có ngưỡng latency/lỗi kỹ thuật riêng cho **phần giữ tải của từng mốc**, tránh để các request nhanh ở mốc nhỏ che khuất mốc lớn. Đồng thời ngưỡng tổng run vẫn áp dụng, kể cả ramp/login. K6 kiểm tra threshold định kỳ, không dừng tức thì theo từng request. Xem [tài liệu thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/).

Từng mốc cũng có ngưỡng số account ready tối thiểu bằng mục tiêu, bắt đầu đánh giá dừng sớm sau 30 giây giữ tải. Account ready nghĩa là đã login và đồng bộ; số ready tích lũy không chứng minh tất cả đang gửi request hoặc đã hoàn tất hành trình.

Khi bị abort, hành trình có thể dang dở; chạy report và giữ các ID để đối chiếu. Tool không reset database hoặc tự hủy tất cả booking/trip. `scale.lastPassedLevel` là mốc giữ tải đã chạy đủ thời gian và đạt ngưỡng HTTP; `firstFailedLevel` là mốc đã có mẫu HTTP giữ tải vượt ngưỡng. Mốc chưa có mẫu là `NOT EXECUTED`; giữ chưa đủ thời gian là `INCOMPLETE`. Ngưỡng tổng có thể dừng ngay trong ramp trước khi có mốc failed. Các trạng thái này chưa chứng minh toàn bộ sinh viên login thành công hoặc nghiệp vụ/correctness đã đạt: xem thêm ready/failed, journey outcomes và audit. Không có request khi giữ tải cũng không được tính là PASS.

Đây là tăng tải theo lịch cố định và dừng theo ngưỡng API. Nó **chưa tự chờ CPU/RAM ổn định rồi mới tăng mốc**. CPU/RAM được người chạy quan sát; nhấn Ctrl+C khi cần dừng. Khi sửa số mức/thời gian trong JSON: `students` bằng mốc cuối, `maxDuration` bằng tổng số mức × (rampDuration + holdDuration), `abortAfter` ngắn hơn holdDuration. Không dùng SIM_STUDENTS/SIM_MAX_DURATION riêng lẻ làm lệch lịch này.

## 3. Theo dõi RAM/CPU ở ba nơi

Dashboard k6 đo tải/HTTP/nghiệp vụ, không đo RAM của backend hay PostgreSQL. Mở terminal giám sát riêng trước khi chạy:

- **k6 và backend trên Linux/WSL:** dùng `top` (phím P sắp theo CPU, M theo RAM), nhận diện đúng PID của k6 và server Node; `free -h` xem RAM còn lại/swap. Node chạy client, test và backend là các tiến trình khác nhau.
- **PostgreSQL container:** `sudo docker stats pg-18-alpine` trong WSL, hoặc `docker stats <container>` ở nơi Docker CLI hoạt động. Quan sát CPU, memory usage/limit, block I/O. Tên container phải khớp máy bạn.
- **PowerShell/Windows:** Task Manager xem riêng k6 và node backend; `Get-Process k6,node -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,CPU,WorkingSet64` xem PID, CPU tích lũy theo giây và RAM working set theo byte. Nếu DB nằm trong WSL thì xem docker stats ở WSL; vmmem chỉ cho tổng VM.

Lưu mỗi mốc: user mục tiêu/ready, RPS, p95/p99, timeout/5xx, completed/rejected/unavailable/uncertain, CPU/RAM k6, CPU/RAM backend và CPU/RAM/IO PostgreSQL. Ghi thời gian, thông số máy, config, commit, worker đang bật/tắt và có bật audit hay không. Công cụ hiện chưa tự thu OS/container metrics vào report.

Chỉ tăng tiếp khi số user ready/hoạt động phù hợp mục tiêu, không có uncertain/lỗi kỹ thuật, latency/error nằm trong ngưỡng và tài nguyên còn dư. Máy phát tải hết RAM/CPU khiến k6 không tạo đủ tải thì chưa thể kết luận backend quá tải. Các hành vi bị bỏ qua vì account bận/hết xe/hết chỗ/thiếu thời gian cũng không chứng minh đã xử lý đủ nhu cầu.

Mốc đầu tiên không đạt là vùng bắt đầu suy giảm theo workload đã chọn. Sau khi phục hồi hệ thống, thử thêm các mốc giữa hai mức để tìm ranh giới, chẳng hạn giữa 700 và 1.000: 800, 900. Nếu 2.000 vẫn đạt, kết luận **đã đạt 2.000 theo bài test này**, chưa tìm thấy điểm quá tải. Muốn vượt 2.000 cần mở rộng seed/manifest và giới hạn config; không cho nhiều VU dùng chung account.

Kiểm tra triển khai: 75 test và typecheck đạt. HTTP fixture xác nhận ladder giữ session, dừng khi latency vượt ngưỡng, ghi mốc lỗi và không dừng nhầm vì conflict hết chỗ. `k6 inspect --execution-requirements` xác nhận lịch 20 stage, trần 2.000 VU, tổng tối đa 57 phút gồm gracefulStop. Chưa chạy workload 2.000 user trên backend thật; đây là cấu hình sẵn để benchmark trên môi trường của người chạy.
