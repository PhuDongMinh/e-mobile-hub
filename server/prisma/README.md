# Seed mạng hub Làng Đại học

## Quy mô và cấu trúc

Bộ seed gồm 8 hub phục vụ các luồng metro ↔ trường, KTX ↔ trường và trường ↔ trường. Mỗi hub có 500 xe được phân bổ, 550–600 chỗ đỗ và 40 điểm sạc. Một số cặp hub dưới 1 km được giữ lại theo lựa chọn của chủ dự án vì phục vụ các điểm đến riêng biệt.

| ID | Tên | Vĩ độ | Kinh độ | Xe | Chỗ đỗ | Điểm sạc |
|---|---|---:|---:|---:|---:|---:|
| hub-1 | Bách Khoa – Cơ sở Dĩ An | 10.8807500 | 106.8045500 | 500 | 580 | 40 |
| hub-2 | KTX B – Mạc Đĩnh Chi | 10.8821500 | 106.7823500 | 500 | 600 | 40 |
| hub-3 | Ga Đại học Quốc gia – Lối vào Làng Đại học | 10.8665700 | 106.8008600 | 500 | 600 | 40 |
| hub-4 | KTX A – Tạ Quang Bửu | 10.8755680 | 106.8064000 | 500 | 600 | 40 |
| hub-5 | Công nghệ Thông tin – Hàn Thuyên | 10.8713500 | 106.8028800 | 500 | 580 | 40 |
| hub-6 | Quốc tế – Quảng trường Sáng tạo | 10.8783500 | 106.8020300 | 500 | 550 | 40 |
| hub-7 | Nhân văn – Cơ sở Thủ Đức | 10.8706000 | 106.7982500 | 500 | 560 | 40 |
| hub-8 | Khoa học Sức khỏe – Hải Thượng Lãn Ông | 10.8884820 | 106.7984634 | 500 | 550 | 40 |
| **Tổng** | | | | **4.000** | **4.620** | **320** |

Tất cả 17 tập dữ liệu seed đều là mảng object khai báo tường minh trong các file sau. Không có bước sinh thêm xe, chỗ đỗ hoặc điểm sạc khi chạy seed.

| File trong `data/` | Dữ liệu | Số bản ghi |
|---|---|---:|
| `hubs.ts` | Tên, địa chỉ, tọa độ, sức chứa và trạng thái hub | 8 |
| `vehicle-types.ts` | Loại xe, dung lượng pin, tầm hoạt động, công suất sạc | 3 |
| `vehicles.ts` | Mã xe, biển số, pin, trạng thái, hub và chỗ đỗ | 4.000 |
| `parking-spaces.ts` | Mã chỗ đỗ, hub, phân bổ dùng chung/cá nhân, loại xe, trạng thái | 4.620 |
| `charging-points.ts` | Mã trụ sạc, chỗ đỗ liên kết, model, công suất và trạng thái | 320 |
| `users.ts` | 6 tài khoản demo và 2.000 sinh viên mô phỏng | 2.006 |
| `charging-policies.ts` | Chính sách sạc | 2 |
| `vehicle-reservations.ts` | Đặt xe | 0 |
| `parking-reservations.ts` | Đặt chỗ đỗ | 0 |
| `parking-sessions.ts` | Phiên gửi xe | 0 |
| `charging-reservations.ts` | Đặt sạc | 0 |
| `trips.ts` | Chuyến đi | 0 |
| `dispatch-orders.ts` | Lệnh điều phối | 1 |
| `dispatch-order-items.ts` | Xe thuộc lệnh điều phối | 1 |
| `incidents.ts` | Sự cố | 11 |
| `maintenance-tasks.ts` | Công việc bảo trì | 10 |
| `maintenance-teams.ts` | Đội bảo trì và phạm vi hub | 1 |

Xe, chỗ đỗ và điểm sạc được chia thành từng nhóm hub trong file để dễ tìm và sửa. `data/seed-data.ts` chỉ re-export các mảng này; hàm sinh tài nguyên trong `hub-resources.ts` đã được bỏ.

`data/users.ts` chứa 10.000 object sinh viên mô phỏng khai báo trực tiếp, bên cạnh 6 tài khoản demo cũ. Pool này dùng ID `user-sim-student-0001` đến `user-sim-student-10000` (riêng tài khoản 10000 có 5 chữ số), email `sim.student0001@hcmut.edu.vn` đến `sim.student10000@hcmut.edu.vn`, mã sinh viên `2610001` đến `2620000` (bằng 2610000 + số thứ tự). Tất cả có vai trò `STUDENT`, trạng thái `ACTIVE`, không bị khóa đặt chỗ và dùng mật khẩu `StudentPassword123!` (lưu dưới dạng bcrypt hash). Chọn các ID bắt đầu bằng `user-sim-student-` khi chuẩn bị danh sách tài khoản cho tool; tài khoản demo no-show được giữ riêng. Seed chỉ đọc các object này, không có bước sinh tài khoản lúc chạy. Chỉnh file chưa tạo tài khoản trong database; chạy lệnh seed bên dưới để áp dụng.

- `data/hub-network.ts`: số xe/điểm sạc dự kiến ở mỗi hub để kiểm tra dữ liệu, cùng nguồn bản đồ; tên, địa chỉ, tọa độ và sức chứa chỉ cấu hình trong `hubs.ts`.
- `data/seed-time.ts`: mốc thời gian dùng chung. Các helper chỉ tính timestamp cho bản ghi đã khai báo, không tạo dữ liệu. Khóa tài khoản demo vẫn dùng thời gian tương đối theo lần chạy seed để giữ kịch bản thử nghiệm.
- `data/validate-network.ts`: kiểm tra sức chứa, ID trùng, liên kết xe–chỗ đỗ–trụ sạc và loại xe trước khi ghi database.
- `seed-resources.ts`: upsert tài nguyên theo lô 250 dòng để tránh hàng nghìn lượt gọi database riêng lẻ.
- `seed.ts`: nạp cấu hình và ghi toàn bộ dữ liệu trong một transaction; lỗi ở bước sau sẽ rollback các bước trước.

`Hub.totalParkingCapacity` bằng đúng số bản ghi `ParkingSpace` của hub trong seed. `fleetSize` là quy mô phân bổ trong cấu hình seed, không phải một cột giới hạn mới của database. Xe đang có chuyến đi được tính trong đội xe phân bổ nhưng không chiếm một chỗ đỗ tại hub xuất phát.

Xe có loại e-bike, e-moped và e-motorcycle; mỗi hub có chỗ đỗ riêng/flexible còn trống cho cả ba loại. Trụ sạc gắn với chỗ đỗ cụ thể, gồm khu xe dùng chung và khu xe cá nhân. Tọa độ là pin vị trí, còn sức chứa là thông số **mô phỏng**, không phải số liệu khảo sát của các bãi xe thực tế.

Ví dụ chỉnh pin ban đầu của xe `EB-2041`: mở `data/vehicles.ts`, tìm `id: "vehicle-1"` và sửa `currentBatterySoc`. Khi chạy lại seed, đúng giá trị đó được ghi vào PostgreSQL. Chỉnh file chưa làm database thay đổi cho tới khi chạy lệnh seed.

Ví dụ chỉnh chỗ đỗ: mở `data/parking-spaces.ts`, tìm `id: "parking-1"`, sửa `slotNumber`, `allocationType`, `allowedVehicleType` hoặc `status`. Chỉnh trụ sạc: mở `data/charging-points.ts`, tìm `id: "charging-1"`, sửa `maxPowerKw`, `model`, `status` hoặc `parkingSpaceId`.

Giữ ID ổn định vì các chuyến đi/sự cố mẫu có tham chiếu đến xe. Nếu đổi hub hoặc chỗ đỗ, hai trường `currentHubId` và `currentParkingSpaceId` phải cùng hub và không trùng chỗ của xe khác. Chỗ đang chứa xe phải có trạng thái `OCCUPIED` và đúng loại xe; điểm sạc phải tham chiếu chỗ đỗ cùng hub. Seed kiểm tra và báo lỗi khi liên kết sai, không tự sửa các giá trị trong file.

Khi thêm/bớt chỗ đỗ, sửa cả `totalParkingCapacity` trong `hubs.ts`. Thay đổi số xe hoặc điểm sạc mỗi hub cần cập nhật cả `fleetSize` hoặc `chargingPoints` trong `hub-network.ts`; seed báo lỗi khi không khớp thay vì tự thêm bản ghi.

## Cơ sở chọn tọa độ

Nguồn hình học: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/). Bản trích xuất phục vụ kiểm tra được lưu tại `data/hub-site-evidence.json`, lấy ngày 21/11/2026 từ hai truy vấn API:

- [Lõi khu trường, ga và KTX A](https://api.openstreetmap.org/api/0.6/map?bbox=106.785,10.863,106.813,10.889).
- [Khu KTX B](https://api.openstreetmap.org/api/0.6/map?bbox=106.775,10.879,106.788,10.892).

Tọa độ được kiểm tra bằng polygon và khoảng cách tới các đoạn đường trong dữ liệu OSM, đồng thời đối chiếu bản vẽ mặt bằng từ cùng dữ liệu. Không lấy tâm nhãn trường hoặc tâm ga làm vị trí bãi xe.

| Hub | Địa vật tham chiếu và cách đặt pin |
|---|---|
| Bách Khoa | Trong [polygon bãi xe gần thư viện](https://www.openstreetmap.org/way/488618561), ngoài các khối nhà và lối đi. |
| KTX B | Khoảng sân trong [khuôn viên KTX B](https://www.openstreetmap.org/way/1419351449), gần phía Mạc Đĩnh Chi; tránh đường và tòa nhà. |
| Metro | Khoảng sân phía bắc [lối tiếp cận ga](https://www.openstreetmap.org/node/13097684021), không nằm tại điểm tâm ga trên đường sắt. |
| KTX A | Khoảng sân trong [khuôn viên KTX A](https://www.openstreetmap.org/way/1419075735), gần điểm gửi xe A5; tránh khối nhà và các lối đi nội bộ. |
| UIT | Trong [polygon nhà xe UIT](https://www.openstreetmap.org/way/493448423), lệch khỏi đường Hàn Thuyên. |
| Quốc tế | Trong [polygon bãi xe do Đại học Quốc tế quản lý](https://www.openstreetmap.org/way/290397645). |
| Nhân văn | Trong [polygon bãi xe phía tây khuôn viên](https://www.openstreetmap.org/way/1564847836), phía bắc hồ Ánh Dương. |
| Khoa học Sức khỏe | Trong [polygon bãi xe của trường](https://www.openstreetmap.org/way/1419077158), lệch khỏi đường lưu thông chạy qua bãi. |

Kiểm tra tự động xác nhận các pin nằm ngoài mặt nước và tòa nhà đã được OSM ghi nhận, đồng thời cách tim các làn xe tối thiểu khoảng 5–7 m tùy loại đường. Với lối đi bộ, khoảng cách kiểm tra nhỏ hơn. Đây là kiểm tra bản đồ phục vụ mô phỏng; không khẳng định đã có 8 cơ sở mượn xe hoặc đã bố trí mặt bằng xây dựng tại các vị trí đó.

## Áp dụng vào database

Chạy tại thư mục gốc, với PostgreSQL và các file `.env` đã cấu hình:

```bash
npm exec --workspace=server -- prisma migrate deploy
npm run db:seed --workspace server
```

Seed giữ ID `hub-1`, `hub-2`, `hub-3` và các ID bản ghi mẫu đang được đặt chỗ/chuyến đi/sự cố tham chiếu. Tên và tọa độ ba hub cũ được cập nhật, năm hub mới được thêm vào. Không cần xóa database hoặc tạo migration mới cho thay đổi dữ liệu này.

Chạy lại seed sẽ cập nhật các bản ghi cùng ID, bao gồm trạng thái mẫu và liên kết chỗ đỗ; đây là bộ dữ liệu phát triển. Bản ghi riêng được tạo ngoài seed không tự bị xóa. Hành vi dọn đặt sạc cá nhân `MY_EV` đang `PENDING` của seed cũ vẫn được giữ nguyên. Khi thêm/bớt hub hay thay đổi quy mô, cần xem lại các quan hệ và dữ liệu đang tham chiếu trước khi xóa thủ công.

Ba mảng reservation hiện để rỗng; `trips.ts` và `parking-sessions.ts` cũng rỗng để không tham chiếu reservation đã bỏ. Xe `vehicle-2` trở về `parking-2` với trạng thái `AVAILABLE`; `parking-12` được giải phóng. Chạy seed không tạo lại các đặt chỗ mẫu. Mảng rỗng chỉ ngừng nạp dữ liệu mẫu, không tự xóa tất cả đặt chỗ đã có trong database.

Các màn hình frontend vẫn dùng mock/localStorage chưa tự chuyển sang đọc dữ liệu này; thay đổi seed tác động tới PostgreSQL và các API đang dùng Prisma.

## Kiểm tra

Không cần kết nối database để kiểm tra dữ liệu và tọa độ:

```bash
node --import tsx server/prisma/tests/seed-network.test.ts
```

Các kiểm tra bao gồm quy mô từng hub, loại xe, chỗ đỗ còn trống, tham chiếu của các kịch bản mẫu, phát hiện hai xe dùng chung chỗ đỗ, và các pin so với hình học OSM đã lưu. Khi đổi tọa độ, phải cập nhật bản trích xuất OSM liên quan và kiểm tra lại vị trí thực tế.
