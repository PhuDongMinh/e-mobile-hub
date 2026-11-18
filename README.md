# E-Mobile Hub

This repository is a monorepo for the E-Mobile Hub university project. The architecture is organized around domains rather than screen-by-screen MVC, with each server module owning its own routes, controllers, services, and repositories.

## What is included

- Client app in `client/` using React, Vite, and Tailwind CSS v4
- Server app in `server/` using Express and Socket.IO
- Shared contracts in `shared/` for roles, constants, and realtime event names
- Architecture and API docs in `docs/`
- Database schema and standalone seed pipeline in `server/prisma/`

---

## 🚀 Quickstart: Cài Đặt & Khởi Chạy Dự Án

### 1. Cài Đặt Dependencies & Sinh Prisma Client

```bash
npm install
```

> 💡 **Lưu ý cho Teammates (Prisma Client):** Thư mục `server/src/generated/prisma/` là code sinh tự động (được đưa vào `.gitignore`). Lệnh `npm install` sẽ tự động chạy `postinstall` (`npm run db:generate`) để sinh Prisma Client cục bộ trong `server/src/generated/prisma/`. Mỗi khi kéo code mới có thay đổi `server/prisma/schema.prisma`, chỉ cần chạy lại:
> ```bash
> npm run db:generate
> ```

### 2. Khởi Chạy Database Với Docker
Hệ thống cơ sở dữ liệu sử dụng **PostgreSQL 18** chạy qua Docker và quản lý cấu trúc bảng bằng **Prisma ORM**. Để khởi chạy database với đầy đủ dữ liệu mẫu sẵn có, bạn chỉ cần thực hiện 4 bước sau:

#### Bước 2.1: Chuẩn Bị Docker (Nếu Máy Chưa Có)
- Tải và cài đặt **Docker Desktop**: [https://www.docker.com/products/docker-desktop/](https://www.docker.com/products/docker-desktop/)


#### Bước 2.2: Thiết Lập Biến Môi Trường (Environment Files)
Tại thư mục gốc dự án, copy 2 file cấu hình mẫu, sau đó điền các thông tin bắt đầu với your_*:
```bash
# Tạo file môi trường hạ tầng ở Root
cp .env.example .env

# Tạo file môi trường cho Backend server
cp server/.env.server.example server/.env.server
```

#### Bước 2.3: Khởi Động Container PostgreSQL
Chạy lệnh khởi động database container ở chế độ chạy nền (detached):
```bash
docker compose up -d
```
Kiểm tra container đã chạy ổn định:
```bash
docker compose ps
# Hiện trạng thái up hoặc healthy trên port 5432 -> ok
```

#### Bước 2.4: Khởi Tạo Bảng & Nạp Dữ Liệu Mẫu (Chạy 1 lần khi mới clone)
Di chuyển vào thư mục `server/` để chạy migration và nạp mock data:
```bash
cd server

# Bước A: Đồng bộ toàn bộ 22 bảng vào PostgreSQL
npx prisma migrate dev

# Bước B: Nạp sẵn toàn bộ dữ liệu mẫu vào DB
npm run db:seed
```

#### Bước 2.5: Xem Thử & Kiểm Tra Dữ Liệu
- **Cách 1: Giao diện Web trực quan Prisma Studio (Khuyên dùng)**:
```bash
# Tại root:
cd server
npx prisma studio
```
Mở trình duyệt tại **`http://localhost:51212`** để xem, tìm kiếm và chỉnh sửa dữ liệu.

- **Cách 2: Dùng CLI trong Git Bash**:
```bash
winpty docker exec -it pg-18-alpine psql -U postgres -d emobility -c "\dt"
```

> 💡 *Chi tiết kỹ thuật về toàn bộ kiến trúc di chuyển dữ liệu, xem thêm tại [DB-migration-README.md](./DB-migration-README.md)*.

---

### ⚠️ Một Số Lỗi Thường Gặp Khi Khởi Chạy Database:
- **Lỗi `cannot connect to the Docker daemon`**: Docker Desktop trên máy bạn chưa được bật. Hãy mở ứng dụng Docker Desktop lên và chờ nó khởi động xong.
- **Lỗi `port 5432 is already in use`**: Máy bạn đã cài sẵn một dịch vụ PostgreSQL từ trước chạy ở cổng 5432.
- **Muốn xóa sạch làm lại database từ đầu (Reset)**:
```bash
# Dừng và xóa toàn bộ volume container cũ
docker compose down -v

# Khởi động lại DB mới và nạp lại dữ liệu
docker compose up -d
cd server && npx prisma migrate dev && npm run db:seed
```

---

### 3. Chạy Ứng Dụng (Run)

```bash
npm run dev
```

This starts the client and server together. The client runs on `http://localhost:5173` and the server listens on `http://localhost:4000`.

### 4. Rebuild shared (khi có thay đổi ở shared package)
```bash
npx tsc --project shared/tsconfig.json
```

---

## Project layout

- `client/src/app` — router, routes, permissions, providers
- `client/src/pages` — role-based page entry points
- `client/src/features` — domain business logic and API hooks
- `client/src/services` — reusable HTTP and Socket.IO clients
- `server/src/modules` — domain module boundaries
- `server/src/state` — in-memory fallback state (dành cho chế độ DATABASE_TYPE=mock)
- `server/prisma` — database schema (`schema.prisma`) và standalone seeder (`seed.ts`)
- `shared/src` — shared constants and event definitions

## Important files to review next

1. `server/src/app.js` — HTTP server and Socket.IO bootstrap
2. `server/prisma/schema.prisma` — PostgreSQL database schema definition
3. `server/prisma/seed.ts` — Clean standalone mock data seeder
4. `server/src/state/initializeState.js` — seeded in-memory state
5. `shared/src/events/socketEvents.js` — realtime domain event names
6. `client/src/app/router.jsx` — client route setup and permissions
7. `docs/api-contract.md` — request/response contract reference
8. `DB-migration-README.md` — chi tiết kỹ thuật quá trình di chuyển cơ sở dữ liệu
