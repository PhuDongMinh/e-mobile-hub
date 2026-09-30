# Giải thích kiến trúc E-Mobile Hub

Tài liệu này dành cho người mới làm quen với React, Express và Socket.IO. Mục tiêu là lần theo đường đi của ứng dụng từ lúc khởi động, hiển thị một màn hình, gọi API, cho đến khi server có thể gửi cập nhật realtime.

## 1. Nhìn tổng thể

E-Mobile Hub là một **monorepo**: một kho mã nguồn chứa nhiều ứng dụng và gói dùng chung.

```text
Trình duyệt
  ├─ React + Vite (client, thường chạy ở cổng 5173)
  ├─ HTTP/JSON ───────────────> Express API (server, thường chạy ở cổng 4000)
  └─ Socket.IO connection <───> Socket.IO server

shared/ chứa một số hằng số và tên sự kiện được client/server cùng dùng.
```

- **Client** là phần chạy trong trình duyệt. React tạo giao diện từ các component; React Router chọn màn hình theo URL.
- **Server** là ứng dụng Node.js. Express nhận HTTP request, xử lý và trả response JSON. Socket.IO chạy cùng HTTP server để duy trì kết nối hai chiều.
- **Shared** giữ một số quy ước chung như vai trò, route API và tên sự kiện socket, giúp hai phía dùng cùng giá trị.
- **Docs** chứa tài liệu về API, trạng thái và thiết kế hệ thống.

## 2. Cấu trúc thư mục

```text
client/src/
  app/          Khởi tạo ứng dụng, router, routes và quy tắc quyền
  layouts/      Khung giao diện theo nhóm người dùng
  pages/        Các màn hình cụ thể
  services/     Hàm gọi HTTP API và tạo Socket.IO client
  providers/    Provider dùng chung cho cây component, ví dụ kết nối socket
  styles/       CSS và design tokens

server/src/
  app.js        Lắp middleware, endpoint, HTTP server và Socket.IO
  server.js     Khởi động server và mở cổng mạng
  modules/      Các miền nghiệp vụ như auth, vehicles, reservations
  core/         Thành phần dùng chung phía server, như EventBus
  realtime/     Thiết lập kết nối socket và handler sự kiện
  state/        Tạo dữ liệu ban đầu và lưu trạng thái trong RAM
  seed/         Dữ liệu mẫu

shared/src/
  constants/    Các hằng số dùng chung
  events/       Tên sự kiện realtime
  routes/       Tên route API dùng chung
```

Tên thư mục thể hiện ranh giới và hướng tổ chức. Không phải mọi màn hình hay miền nghiệp vụ đã được triển khai đầy đủ trong phiên bản hiện tại.

### 2.1. `shared/`: quy ước dùng chung giữa FE và BE

`shared/` là một package nội bộ trong npm workspaces ở root, có tên `@e-mobile-hub/shared`. Trường `exports` trong `shared/package.json` công khai ba điểm import:

- `@e-mobile-hub/shared/constants`: `ROLES` và `ROLE_LIST`.
- `@e-mobile-hub/shared/routes`: `API_ROUTES`, tức các path API dạng chuỗi.
- `@e-mobile-hub/shared/events`: `SOCKET_EVENTS`, tức tên sự kiện Socket.IO.

Khi client hoặc server import một trong các đường dẫn trên, Node/Vite phân giải package workspace về file tương ứng trong `shared/src/`. Vì vậy, cả hai phía dùng cùng một giá trị được định nghĩa tại một nơi; nếu đổi tên role hoặc event, cần cập nhật contract này và các nơi sử dụng.

**Luồng ở FE:** `client/src/app/permissions.js` import `ROLES` để lập map role sang nhóm quyền và `hasAccess()` so sánh role hiện tại với role yêu cầu. Đây là kiểm tra tiện cho giao diện, không phải biện pháp bảo mật. `client/src/services/apiClient.js` vẫn nhận endpoint do nơi gọi truyền vào, không tự tra `API_ROUTES`; `client/src/services/socketClient.js` chỉ mở kết nối và hiện chưa import `SOCKET_EVENTS`.

**Luồng ở BE:**

1. `server/src/seed/demoData.js` gán role từ `ROLES` cho tài khoản demo.
2. `server/src/modules/auth/auth.service.js` dùng `ROLES` để chỉ chấp nhận các role hợp lệ khi đăng nhập demo.
3. `server/src/core/auth/roleAccess.js` dùng `ROLE_LIST` làm danh sách mặc định cho middleware `requireRole`. Đây là helper đã định nghĩa nhưng hiện chưa được route nào sử dụng; các route được gắn vào `app.js` chưa có kiểm tra role này.
4. `server/src/app.js` dùng `API_ROUTES.HEALTH` cho endpoint kiểm tra tình trạng server. Các route API còn lại hiện khai báo trực tiếp dạng chuỗi trong file này.
5. `server/src/realtime/socket.js` dùng `SOCKET_EVENTS.CONNECTED` để gửi xác nhận sau khi client kết nối. Những event nghiệp vụ khác trong danh sách chưa được phát/nghe trong luồng hiện tại.

Tóm lại, `shared/` không xử lý nghiệp vụ hay truyền dữ liệu giữa FE và BE. Nó cung cấp **contract** để hai phía thống nhất cách viết role, API path và socket event. Một giá trị được khai báo ở đây chưa đồng nghĩa tính năng tương ứng đã được triển khai; cần lần theo import và nơi gọi thực tế.

## 3. Client: từ URL đến màn hình React

Điểm vào của React là `client/src/main.jsx`, sau đó ứng dụng được bọc bởi `BrowserRouter` trong `client/src/app/App.jsx`. `BrowserRouter` giúp ứng dụng đọc và thay đổi URL mà không cần tải lại toàn bộ trang.

`client/src/app/router.jsx` khai báo các đường dẫn. Ví dụ:

- `/login` mở màn hình đăng nhập.
- `/student/search` mở trang tìm xe/trạm của sinh viên.
- `/system/network` mở dashboard của system operator.
- `/maintenance/tasks/:id` mở chi tiết một tác vụ bảo trì; `:id` là một đoạn URL động.

Các route theo nhóm được đặt bên trong layout như `StudentLayout`, `OperatorLayout` hoặc `MaintenanceLayout`. Layout thường giữ phần khung chung (chẳng hạn điều hướng), còn route con hiển thị trang tương ứng. Trong React Router, layout muốn hiển thị route con thường cần có `<Outlet />`.

Một component React là một hàm trả về JSX, tức cú pháp mô tả giao diện. `UI03SearchVehicleHubPage.jsx` hiện là ví dụ màn hình còn TODO. Khi một trang được hoàn thiện, nó thường sẽ đọc dữ liệu, lưu dữ liệu đó trong state của React và render lại khi state thay đổi.

`permissions.js` cung cấp hàm so sánh vai trò. Tuy nhiên, việc nhóm route theo URL hoặc có helper phân quyền ở client **không thay thế** việc kiểm tra quyền trên server. Không nên coi dữ liệu gửi từ trình duyệt là đáng tin cậy.

## 4. Client gọi API HTTP như thế nào?

`client/src/services/apiClient.js` bọc hàm `fetch` của trình duyệt. Hàm này ghép địa chỉ server (mặc định `http://localhost:4000`) với endpoint, gửi request và chuyển response JSON thành object JavaScript.

Ví dụ khái niệm:

```js
const result = await apiClient('/api/vehicles');
```

Luồng request/response thông thường:

```mermaid
sequenceDiagram
    participant UI as React page
    participant Client as apiClient / fetch
    participant API as Express
    participant State as Server state
    UI->>Client: Yêu cầu danh sách xe
    Client->>API: GET /api/vehicles
    API->>State: Đọc dữ liệu
    State-->>API: Danh sách xe
    API-->>Client: JSON response
    Client-->>UI: Dữ liệu để cập nhật giao diện
```

HTTP phù hợp khi client chủ động yêu cầu dữ liệu hoặc gửi một thay đổi. Server xử lý request rồi trả response cho request đó. Các route nên trả JSON theo hợp đồng API để client biết cách đọc kết quả và lỗi.

## 5. Server Express: nhận và xử lý request

`server/src/server.js` gọi `createApp()` rồi mở cổng (mặc định 4000). Trong `server/src/app.js`, ứng dụng Express được cấu hình với middleware và các endpoint.

- `cors()` cho phép client ở origin khác gọi API trong môi trường phát triển.
- `express.json()` đọc JSON trong request body và đưa dữ liệu đã parse vào `req.body`.
- Middleware là hàm chạy trong quá trình xử lý request, trước hoặc giữa route và response.
- Route khớp method và URL, ví dụ `GET /api/vehicles`, rồi gửi response qua `res.json(...)`.

Trong thiết kế theo miền nghiệp vụ, một module server thường chia trách nhiệm như sau:

1. **Route** nối URL/method với controller.
2. **Controller** đọc request và quyết định response HTTP.
3. **Service** thực hiện quy tắc nghiệp vụ.
4. **Repository** đọc/ghi dữ liệu.

Ví dụ, khi tạo đặt chỗ, route nhận request, controller chuyển dữ liệu cần thiết cho service, service kiểm tra điều kiện đặt chỗ, rồi repository cập nhật trạng thái. Cách chia này giúp quy tắc nghiệp vụ không bị trộn lẫn với chi tiết HTTP hoặc nơi lưu trữ.

Đây là cách tổ chức mục tiêu của các module. Trong mã hiện tại, một số endpoint đọc dữ liệu được viết trực tiếp trong `app.js`, còn một số route/module vẫn là stub hoặc chưa được gắn vào ứng dụng. Vì vậy, hãy kiểm tra route cụ thể trước khi giả định một chức năng đã hoạt động đầy đủ.

## 6. Dữ liệu hiện nằm ở đâu?

`server/src/state/initializeState.js` lấy dữ liệu mẫu từ `server/src/seed/demoData.js` và khởi tạo users, hubs, vehicles, reservations cùng các nhóm dữ liệu khác. Trạng thái được giữ trong bộ nhớ của tiến trình Node.js, không phải cơ sở dữ liệu.

Hệ quả:

- Khởi động lại server sẽ nạp lại dữ liệu seed; các thay đổi runtime không được lưu bền vững.
- RAM của server là nguồn dữ liệu dùng chung cho các request trong cùng tiến trình.
- Không nên triển khai production theo cách này nếu cần dữ liệu tồn tại lâu dài hoặc nhiều server cùng chia sẻ dữ liệu.

## 7. Socket.IO và realtime

HTTP thường là mô hình hỏi-đáp: client gửi request, server trả response. Với Socket.IO, client và server giữ một kết nối để có thể gửi sự kiện cho nhau sau khi kết nối ban đầu đã được thiết lập.

Phía client có `socket.io-client` trong `client/src/services/socketClient.js`. Phía server, `server/src/app.js` tạo HTTP server rồi gắn Socket.IO lên server đó. `server/src/realtime/socket.js` lắng nghe kết nối mới và gửi sự kiện `connected` cho client.

Mô hình realtime dự kiến của dự án là:

```text
Service nghiệp vụ
      ↓ phát sự kiện
EventBus (giảm phụ thuộc vào Socket.IO)
      ↓
Socket.IO server
      ↓ gửi sự kiện
Các client đang kết nối
```

Ví dụ về sau: khi trạng thái xe đổi, service phát `vehicle.statusChanged`; lớp realtime chuyển sự kiện đó tới các client cần biết để giao diện cập nhật mà không phải tải lại toàn bộ trang.

**Trạng thái hiện tại:** EventBus, tên sự kiện dùng chung và khung đăng ký handler đã có, nhưng chúng chưa được nối thành luồng phát sự kiện nghiệp vụ hoàn chỉnh. Socket server hiện gửi sự kiện xác nhận kết nối `connected`; đừng hiểu danh sách event trong `docs/realtime-events.md` là tất cả đã chạy.

## 8. Khởi động dự án và lần theo luồng

Ở thư mục gốc, chạy:

```bash
npm install
npm run dev
```

Script phát triển chạy Vite cho client và Node.js cho server cùng lúc. Mặc định client ở `http://localhost:5173`, server ở `http://localhost:4000`.

Khi cần tìm hiểu một tính năng, lần theo theo thứ tự:

1. Tìm URL của màn hình trong `client/src/app/router.jsx`.
2. Mở page và layout tương ứng trong `client/src/pages/` và `client/src/layouts/`.
3. Tìm nơi page gọi `apiClient` hoặc tạo/lắng nghe socket event.
4. Tìm endpoint tương ứng trong `server/src/app.js` hoặc `server/src/modules/`.
5. Theo tiếp controller, service, repository và state nếu các lớp đó đã được triển khai.
6. Đối chiếu tên route, vai trò và sự kiện trong `shared/` và `docs/`.

## 9. Tóm tắt bằng một luồng ví dụ

Giả sử người dùng mở trang tìm xe:

1. Trình duyệt tải ứng dụng React từ Vite.
2. React Router đọc URL và chọn layout cùng page.
3. Page gọi API qua `apiClient` để lấy dữ liệu cần hiển thị.
4. Express nhận request, chạy middleware, khớp endpoint và tạo response JSON.
5. Client nhận JSON và React render lại giao diện.
6. Nếu chức năng realtime được triển khai, server có thể gửi sự kiện Socket.IO để client đang kết nối cập nhật dữ liệu. Trong mã hiện tại, bước này mới có xác nhận kết nối, chưa có cập nhật nghiệp vụ đầy đủ.

Cách nhớ ngắn gọn: **React hiển thị và tương tác; Express xử lý request/response; state/repository giữ dữ liệu; Socket.IO gửi cập nhật chủ động; shared giữ các quy ước hai phía cần thống nhất.**
