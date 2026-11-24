# Kế hoạch student-simulator bằng k6 thuần

Cập nhật ngày 22/11/2026. **Giai đoạn 1–5 đã triển khai.** Workload tải đã nghiệm thu ở quy mô nhỏ; benchmark 100–2.000 VU và instrumentation backend/DB là công việc vận hành tiếp theo. Xem [README](README.md) và [hướng dẫn hiệu năng](LOAD_TESTING.md).

## Quyết định kiến trúc

- Toàn bộ bot, session, lựa chọn hành vi, chờ và phát request chạy trong k6. Không có Node controller, scheduler hoặc limiter chạy song song.
- Viết TypeScript cho k6; dùng `k6/http`, executor, lifecycle, metrics và thresholds trực tiếp. Không tạo lớp đa runtime chỉ để giữ code Node.
- Nghiệm thu theo nghiệp vụ và workload đã định nghĩa, không theo parity với runtime cũ. Chỉ giữ helper nhỏ khi phù hợp, không bắt buộc giữ class/config/event/test cũ.
- Giữ seed tĩnh và manifest tài khoản. Exporter và công cụ typecheck có thể dùng Node ở bước chuẩn bị, không điều khiển bot trong lúc chạy. Dùng output/summary k6; không mặc định xây Node reporter/validator.
- Gọi API thật, trạng thái nghiệp vụ lưu PostgreSQL. Không dùng SQL giả lập đặt xe, check-in, trả xe hoặc cập nhật pin.
- Dùng giờ thực 1:1. Tua nhanh, shared business clock liên process và viết lại simulator xe là phạm vi sau; không giữ scheduler Node để phục vụ tính năng tương lai.

## Cấu trúc đích

```text
tools/student-simulator/
├── scripts/export-accounts.ts  # Chuẩn bị manifest, không chạy bot
├── src/
│   ├── api/                   # k6 HTTP, auth/session, response checks
│   ├── journeys/              # Ride, parking, charging, issue
│   ├── student/               # Trạng thái riêng VU, hành vi, think time
│   ├── metrics/               # Metrics nghiệp vụ và summary
│   └── validation/            # Kiểm tra nghiệp vụ qua dữ liệu API
├── scenarios/                 # Smoke, students, load, contention
├── config/                    # Hành vi, workload, thresholds
├── .local/accounts.json       # Manifest không có password, Git ignore
└── output/<run-id>/            # Config đã lọc bí mật, metrics, evidence
```

Cấu trúc dự kiến, không yêu cầu tạo module rỗng trước khi có nhu cầu.

## Giai đoạn 1 — Nền k6, tài khoản và phiên người dùng

**Đầu ra:** chạy smoke bằng k6 từ root; mỗi sinh viên đăng nhập và đọc được trạng thái thật.

- Rà API/DTO, quyền STUDENT, trạng thái và lỗi của ride/parking/charging/issue; ghi rõ endpoint còn thiếu. Kiểm tra worker hết hạn/no-show và khả năng quan sát trạng thái qua API.
- Thiết lập entrypoint k6 TypeScript, config, typecheck và lệnh root. Config thiếu/sai phải thất bại sớm, không âm thầm đổi mức tải.
- Đọc manifest bằng SharedArray; kiểm tra ID/email trùng và số tài khoản. Phân vùng account theo scenario; thiếu account thì dừng, không tái sử dụng bằng modulo.
- Với profile sinh viên, một VU giữ một tài khoản/token/trạng thái riêng. Login đầu phiên, không mỗi iteration; kiểm tra ID/email/role. Đồng bộ reservation/trip/parking/charging đủ phân trang và liên kết bundle; nhận diện account đang bận.
- Có timeout, retry hữu hạn cho thao tác đọc phù hợp, HTTP metrics, route tags ổn định và summary tối thiểu từ đầu. Password/token không vào log/artifact.
- Khi chuyển lệnh chính sang k6 trong giai đoạn này, xóa Node runner/scheduler/limiter, HTTP client/CLI và test/config chỉ phục vụ runtime đó. Sửa package scripts/dependencies/tsconfig/README liên quan. Giữ exporter nếu cần; không xóa seed/backend/shared Clock vì bỏ Node runner.

**Nghiệm thu:** 5 VU login/sync đúng account; thiếu manifest, sai password, sai identity/contract đều báo lỗi rõ. Không có một account bị nhiều VU điều khiển đồng thời. Lệnh chính chỉ chạy k6, không phụ thuộc Node runner; typecheck và smoke đạt. Không yêu cầu parity với tool cũ.

## Giai đoạn 2 — Luồng mượn xe dùng chung

**Đầu ra:** sinh viên tự tìm xe, đặt, nhận, sử dụng và trả xe qua API thật.

- Hành trình: chọn hub/xe phù hợp → đặt → nhận → chờ thời gian di chuyển ước tính → kiểm tra chỗ trả → trả xe. Random chỉ chọn hành động hợp lệ theo trạng thái.
- Thêm think time, trọng số điểm đi/đến, nhánh hủy hold, hết xe/hub đầy. Phân biệt reservation ID, vehicle ID/code và trip ID.
- Không tự ghi GPS/pin hoặc coi thời gian chờ trong k6 là bằng chứng xe đã di chuyển trong simulator vật lý. Backend/simulator xe sở hữu trạng thái đó; ghi giới hạn hiện tại.
- Sau timeout/network/5xx ở thao tác ghi, đọc lại trạng thái trước khi tiếp tục. Không retry POST mù; chưa xác định được kết quả thì ghi `uncertain`.
- Có metrics hành trình bắt đầu/hoàn tất/hủy/thất bại/uncertain và thời lượng, bên cạnh latency API.

**Nghiệm thu:** chạy trọn luồng với ít account; xác minh reservation/trip/vehicle persisted qua API, hủy/trả giải phóng đúng tài nguyên. Hai sinh viên tranh một xe không tạo hai allocation hợp lệ. Phân biệt conflict đúng nghiệp vụ với lỗi tool/backend; lỗi backend sửa đúng lớp, không nới assertion để pass.

## Giai đoạn 3 — Đỗ xe, sạc và tình huống phát sinh

**Đầu ra:** đủ nhóm hành vi sinh viên, phối trộn được và có nhịp thao tác lệch nhau.

- Đỗ xe: availability → đặt → check-in → kết thúc; hủy/đổi lịch/gia hạn khi API và trạng thái cho phép. Tôn trọng loại xe, cửa sổ check-in, thời lượng tối thiểu/tối đa.
- Sạc: availability → đặt → plug-in → theo dõi → stop; hủy/đổi lịch khi hỗ trợ. Kiểm tra parking–charging bundle, không đặt thêm booking đỗ trùng cho bundle.
- Báo issue gắn với tài nguyên/ngữ cảnh sinh viên được phép tương tác; không chọn ID tùy tiện.
- Cấu hình tỷ lệ hủy, đến trễ, no-show và sự cố. No-show bỏ check-in để backend/worker xử lý; chờ theo giờ thực. Nhánh thiếu API ghi chưa hỗ trợ, không giả thành công.
- Hoàn thiện state machine riêng mỗi VU: đủ điều kiện mới chọn hành trình, tiếp tục/đối soát phiên cũ trước khi đặt mới. Seed random tái tạo lựa chọn, không cam kết tái tạo kết quả cạnh tranh.

**Nghiệm thu:** smoke từng luồng/nhánh bắt buộc, sau đó chạy hỗn hợp quy mô nhỏ; kiểm tra reservation/session, ownership và bundle qua API. Tool không chuyển trạng thái trái quy tắc. Nhánh đến trễ/no-show phải chạy đủ giờ thực và có bằng chứng backend xử lý; thiếu worker/API thì ghi phần bị chặn và module cần sửa.

## Giai đoạn 4 — Correctness, dừng phiên và báo cáo

**Đầu ra:** kết luận được phần nghiệp vụ đã kiểm chứng, cùng bằng chứng để điều tra.

- Kiểm tra trước/trong/sau run: allocation trùng, overlap trái quy tắc, capacity, ownership, bundle và tài nguyên không giải phóng đúng.
- Thu baseline/final qua API và operation evidence có run ID, account/resource/operation ID khi cần. Không giả định teardown nhận các object đã thay đổi bên trong VU hoặc dùng mutable global chia sẻ giữa VU.
- Chốt cơ chế thu bằng chứng bằng output/log k6 và API. Snapshot cuối không chứng minh mọi trạng thái trung gian đều đúng. API thiếu bằng chứng thì ghi `INCONCLUSIVE`, đề xuất truy vấn read-only hoặc API được phân quyền; không bắt buộc dựng Node validator.
- Chốt duration, timeout, `gracefulStop`/`gracefulRampDown`, lượt bị ngắt và phiên dang dở. Kết thúc test không tự hủy mọi booking/trip; report giữ ID/trạng thái để xử lý tiếp.
- Báo cáo local gồm HTTP/business metrics, checks, thresholds, invariants và PASS/FAIL/INCONCLUSIVE/NOT EXECUTED; có config đã lọc bí mật và metadata môi trường/commit khi thu được.
- Kiểm tra validator bằng dữ liệu sai đã biết. Không xóa lịch sử/reseed tự động để làm sạch sau test.

**Nghiệm thu:** phát hiện lỗi nghiệp vụ mẫu và chỉ ra record/operation liên quan; thiếu bằng chứng không báo PASS. Lỗi smoke làm lần chạy thất bại theo chính sách đã ghi. Dừng giữa hành trình báo được phần hoàn tất/bị ngắt/chưa xác định; không lộ credential hoặc ảnh hưởng dữ liệu ngoài phạm vi run.

## Giai đoạn 5 — Workload hiệu năng và vận hành

**Đầu ra:** dùng cùng hàm nghiệp vụ k6 để mô phỏng sinh viên và kiểm thử tải, có hướng dẫn chạy/đọc kết quả.

- Profile **student simulation** dùng `constant-vus`/`ramping-vus`: một VU là một sinh viên; định nghĩa iteration là bước hoặc hành trình, có think time và chờ nghiệp vụ.
- Profile **capacity/load** dùng arrival-rate: định nghĩa iteration là đơn vị công việc cụ thể, không coi iteration/giây là HTTP request/giây. Account gắn độc quyền với VU trong scenario; tính đủ pool/VU cho hành trình dài, không reset account đang bận để giữ rate.
- Cấu hình smoke, baseline, normal, peak, spike, stress có giới hạn, contention và hotspot hub. Login đầu phiên; login burst là scenario riêng nếu cần, không vô tình login mỗi iteration.
- Đo VU mục tiêu/thực tế, iteration started/completed/interrupted/dropped, RPS, latency p50/p95/p99 theo operation, lỗi kỹ thuật, từ chối nghiệp vụ, uncertain và tỷ lệ hoàn tất hành trình. Tags ít giá trị; ID chi tiết nằm trong evidence thay vì metric tags.
- Thresholds cấu hình được cho latency/error và nghiệp vụ. Phân loại auth, timeout, network, 5xx, conflict/hết tài nguyên; không chấp nhận mọi 409 là hợp lệ. Ngưỡng ví dụ chưa phải SLO dự án.
- Tăng dần từ smoke lên mốc phù hợp trong 100/500/1.000/2.000, theo dõi CPU/RAM máy phát tải. Thu backend/DB/pool metrics khi có instrumentation; không suy bottleneck DB chỉ từ HTTP latency.
- README ngắn: setup → prepare → smoke → simulate/load → report, config, giới hạn và dữ liệu dang dở. Có dashboard local; Grafana/Prometheus chỉ thêm khi cần lịch sử. Failure injection/load balancing chỉ nghiệm thu khi có hạ tầng tương ứng.

**Nghiệm thu:** người khác chạy lại được smoke, mô phỏng hỗn hợp và ít nhất một workload tải có giới hạn theo README. Báo cáo ghi tải thực đạt được, số đo, môi trường và giới hạn; không tuyên bố hỗ trợ 2.000 sinh viên khi chưa đo. Phân biệt giới hạn máy phát tải/pool account với backend. Không còn đường chạy/tài liệu yêu cầu Node điều phối bot.

## Thứ tự và thay đổi ngoài tool

Thực hiện **1 → 2 → 3 → 4 → 5**. Duy trì smoke nhỏ/metrics từ giai đoạn 1 và checks ngay khi thêm từng luồng ghi, không đợi giai đoạn 4. Cập nhật tiến độ theo 5 giai đoạn này, không tiếp tục số phase Node cũ.

- **Backend:** ghi và xử lý thiếu API/quyền/worker/khả năng quan sát, transaction/claim/ownership sai khi phát hiện. Không dùng SQL hoặc đổi precondition để che lỗi.
- **Seed:** giữ các file dữ liệu tĩnh/2.000 sinh viên, chuẩn bị trước run; không reseed trong khi chạy. Mức tải cần đủ account độc quyền và tài nguyên phù hợp.
- **Simulator xe:** là thành phần riêng; tích hợp GPS/pin/clock sau. Nếu API bắt buộc telemetry mới cho trả/sạc thì ghi dependency thật, không bịa telemetry trong student-simulator.
- **Root workspace:** cập nhật scripts/config/dependencies/docs khi bỏ Node runtime; chỉ xóa phần tool không còn dùng, không xóa module dùng chung của hệ thống.

## Nguồn kỹ thuật

- [Modules và tương thích Node](https://grafana.com/docs/k6/latest/using-k6/modules/), [TypeScript](https://grafana.com/docs/k6/latest/using-k6/javascript-typescript-compatibility-mode/).
- [Lifecycle](https://grafana.com/docs/k6/latest/using-k6/test-lifecycle/), [SharedArray](https://grafana.com/docs/k6/latest/javascript-api/k6-data/sharedarray/), [open/closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/).
- [Graceful stop](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/graceful-stop/), [metrics](https://grafana.com/docs/k6/latest/using-k6/metrics/), [thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/), [custom summary](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/).
