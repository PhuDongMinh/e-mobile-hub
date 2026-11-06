# 🐘 Hướng Dẫn Di Chuyển Toàn Diện Sang PostgreSQL & Prisma ORM
> **E-Mobile Hub Project** | Hướng dẫn thao tác, lệnh thực thi, xử lý lỗi và lưu ý kiến trúc.

Tài liệu này tổng hợp toàn bộ quy trình thiết lập, migration schema, nạp dữ liệu mẫu (seeding) và vận hành hệ quản trị cơ sở dữ liệu **PostgreSQL 18** thông qua **Prisma ORM (v7.10.1)** thay thế cho kiến trúc In-Memory State cũ.

---

## 📑 Mục Lục
1. [Kiến Trúc & Tổng Quan Hạ Tầng](#1-kiến-trúc--tổng-quan-hạ-tầng)
2. [Hướng Dẫn Thao Tác Toàn Diện (Từng Bước)](#2-hướng-dẫn-thao-tác-toàn-diện-từng-bước)
   - [Bước 1: Thiết lập Biến Môi Trường & Docker Database](#bước-1-thiết-lập-biến-môi-trường--docker-database)
   - [Bước 2: Cấu Hình Prisma 7 & Driver Adapter](#bước-2-cấu-hình-prisma-7--driver-adapter)
   - [Bước 3: Khởi Tạo Database Schema (Migration)](#bước-3-khởi-tạo-database-schema-migration)
   - [Bước 4: Nạp Dữ Liệu Mẫu (Clean Standalone Seeder)](#bước-4-nạp-dữ-liệu-mẫu-clean-standalone-seeder)
   - [Bước 5: Kiểm Tra & Nghiệm Thu Dữ Liệu](#bước-5-kiểm-tra--nghiệm-thu-dữ-liệu)
3. [Bảng Tra Cứu Lệnh Nhanh (Cheatsheet)](#3-bảng-tra-cứu-lệnh-nhanh-cheatsheet)
4. [Phân Tích Chuyên Sâu & Xử Lý Bẫy Lỗi (Troubleshooting)](#4-phân-tích-chuyên-sâu--xử-lý-bẫy-lỗi-troubleshooting)
5. [Lưu Ý Kiến Trúc & Kế Hoạch Dọn Dẹp Tương Lai](#5-lưu-ý-kiến-trúc--kế-hoạch-dọn-dẹp-tương-lai)

---

## 1. Kiến Trúc & Tổng Quan Hạ Tầng

### 1.1. Hạ tầng Container (`docker-compose.yaml`)
Hệ thống sử dụng container **PostgreSQL 18 Alpine** được quản lý tại file [`docker-compose.yaml`](./docker-compose.yaml):
- **Container Name**: `pg-18-alpine`
- **Cổng ánh xạ**: `5432:5432`
- **Volume lưu trữ**: `postgres_data:/var/lib/postgresql`
- **Healthcheck**: Sử dụng lệnh kiểm tra kết nối định kỳ `pg_isready`.

### 1.2. Cơ chế cấu hình môi trường
Dự án tách bạch giữa cấu hình hạ tầng chung và cấu hình ứng dụng:
1. **File gốc Root [`.env`](./.env)** (Chứa thông số DB, Docker credentials):
- Tham khảo cấu hình tại [`.env.example`](./.env.example)

2. **File Backend [`server/.env.server`](./server/.env.server)**:
- Tham khảo cấu hình tại [`server/.env.server.example`](./server/.env.server.example)

---

## 2. Hướng Dẫn Thao Tác Toàn Diện (Từng Bước)

### Bước 1: Thiết lập Biến Môi Trường & Docker Database

1. Tạo các file cấu hình từ file mẫu:
```bash
# Tại thư mục gốc của dự án:
cp .env.example .env
cp server/.env.server.example server/.env.server
```

2. Khởi động Docker container:
```bash
docker compose up -d
```

3. Kiểm tra container đã ở trạng thái `healthy`:
```bash
docker compose ps
```

---

### Bước 2: Cấu Hình Prisma 7 & Driver Adapter

Dự án sử dụng phiên bản  **`prisma@^7.10.1`** và **`@prisma/client@^7.10.1`**.

1. **Prisma Config ([`server/prisma.config.ts`](./server/prisma.config.ts))**:
- Trong Prisma 7, `url` không khai báo trong `schema.prisma` mà được quản lý qua `defineConfig`:

```typescript
import { defineConfig, env } from "prisma/config";
// ... nạp dotenv và phân giải biến ...
export default defineConfig({
   migrations: {
      seed: "tsx prisma/seed.ts",
   },
   datasource: {
      url: env("DATABASE_URL"),
   },
});
```

2. **Driver Adapter PostgreSQL ([`server/src/core/database/prisma.ts`](./server/src/core/database/prisma.ts))**:
- Prisma 7 yêu cầu driver adapter JavaScript. Sử dụng kết hợp `@prisma/adapter-pg` và connection pool của thư viện `pg`:

```typescript
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { config } from '../configs/config.js';

const pool = new pg.Pool({ connectionString: config.database.url });
const adapter = new PrismaPg(pool);

export const prisma = new PrismaClient({
   adapter,
   log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});
```

---

### Bước 3: Khởi Tạo Database Schema (Migration)

Schema hoàn chỉnh bao gồm **20 Enums** và **22 Models** được định nghĩa tại [`server/prisma/schema.prisma`](./server/prisma/schema.prisma).

1. Di chuyển vào thư mục server:
```bash
cd server
```

2. Chạy lệnh migrate khởi tạo toàn bộ các bảng:
```bash
npx prisma migrate dev --name init_full_database_schema
```

3. Sinh Prisma Client types:
```bash
npx prisma generate
```

---

### Bước 4: Nạp Dữ Liệu Mẫu (Clean Standalone Seeder)

Tập lệnh seed độc lập [`server/prisma/seed.ts`](./server/prisma/seed.ts) tuân thủ quy tắc DAG (Directed Acyclic Graph) để không vi phạm ràng buộc khóa ngoại:

| Thứ tự | Thực thể nạp | Ràng buộc phụ thuộc |
| :---: | :--- | :--- |
| **1 - 2** | `Hub`, `VehicleType` | Độc lập |
| **3** | `User` | Liên kết `managedHubId` &rarr; `Hub` |
| **4 - 5** | `ParkingSpace`, `ChargingPoint` | Thuộc `Hub` |
| **6** | `ChargingConnector` | Thuộc `ChargingPoint` |
| **7** | `Vehicle` | Thuộc `VehicleType`, `Hub`, `ParkingSpace` |
| **8** | `SmartChargingPolicy` | Độc lập hoặc thuộc `Hub` |
| **9 - 11** | `VehicleReservation`, `ParkingReservation`, `ChargingReservation` | Thuộc `User`, `Vehicle`, `Hub`, `Connector` |
| **12** | `Trip` | Thuộc `VehicleReservation`, `User`, `Vehicle` |
| **13** | `DispatchOrder`, `DispatchOrderItem` | Thuộc `Hub`, `User`, `Vehicle` |
| **14** | `Incident` | Thuộc `Hub`, `User`, các thiết bị liên quan |
| **15** | `MaintenanceTask`, `MaintenanceTeam` | Thuộc `Incident`, `Hub`, `User` |

**Thực thi lệnh Seeding:**
```bash
# Cách 1: Chạy qua npm script từ thư mục server
npm run db:seed

# Cách 2: Chạy trực tiếp qua Prisma CLI
npx prisma db seed

# Cách 3: Chạy từ thư mục gốc dự án (Root)
npm run db:seed --workspace=@e-mobile-hub/server
```

---

### Bước 5: Kiểm Tra & Nghiệm Thu Dữ Liệu

#### 1. Kiểm tra bằng CLI trong Git Bash (Sử dụng `psql` trong Docker)
```bash
# Truy cập giao diện tương tác psql
winpty docker exec -it pg-18-alpine psql -U postgres -d emobility

# Các lệnh psql cơ bản:
\dt                 # Liệt kê tất cả 23 bảng (22 bảng ứng dụng + 1 bảng migrations)
\d users            # Xem chi tiết cấu trúc cột, khóa chính/ngoại của bảng users
\dT+                # Liệt kê danh sách các kiểu ENUM tùy biến
\q                  # Thoát psql
```

#### 2. Lệnh đếm nhanh số lượng bản ghi của toàn bộ bảng:
Chạy lệnh một dòng từ Git Bash:
```bash
winpty docker exec -it pg-18-alpine psql -U postgres -d emobility -c "SELECT table_name, (xpath('/row/cnt/text()', xml_count))[1]::text::int as count FROM (SELECT table_name, query_to_xml(format('select count(*) as cnt from %I', table_name), false, true, '') as xml_count FROM information_schema.tables WHERE table_schema = 'public' AND table_name != '_prisma_migrations') t ORDER BY table_name;"
```

*Số lượng bản ghi chuẩn sau khi seed:*
- `hubs`: 3
- `vehicle_types`: 3
- `users`: 4
- `parking_spaces`: 10
- `charging_points`: 5
- `charging_connectors`: 10
- `vehicles`: 10
- `smart_charging_policies`: 2
- `vehicle_reservations`: 3
- `parking_reservations`: 2
- `charging_reservations`: 2
- `trips`: 2
- `dispatch_orders`: 1 | `dispatch_order_items`: 1
- `incidents`: 11
- `maintenance_tasks`: 10
- `maintenance_teams`: 1

#### 3. Kiểm tra trực quan bằng Giao Diện Web (Prisma Studio)
```bash
cd server
npx prisma studio
```
Mở trình duyệt tại **`http://localhost:5555`** để tra cứu, lọc và chỉnh sửa trực quan mọi bảng dữ liệu.

---

## 3. Bảng Tra Cứu Lệnh Nhanh (Cheatsheet)

| Mục tiêu thao tác | Lệnh thực thi (Git Bash / PowerShell) |
| :--- | :--- |
| **Bật PostgreSQL DB** | `docker compose up -d` |
| **Dừng PostgreSQL DB** | `docker compose down` |
| **Xóa sạch DB & Volume** | `docker compose down -v` |
| **Xem log DB** | `docker logs -f pg-18-alpine` |
| **Tạo migration mới** | `cd server && npx prisma migrate dev --name <ten_migration>` |
| **Sinh Client Types** | `cd server && npx prisma generate` |
| **Nạp dữ liệu mẫu** | `cd server && npm run db:seed` |
| **Mở Prisma Studio** | `cd server && npx prisma studio` |
| **Kiểm tra type compile** | `npx tsc -p server --noEmit` |
| **Vào psql CLI** | `winpty docker exec -it pg-18-alpine psql -U postgres -d emobility` |

---

## 4. Phân Tích Chuyên Sâu & Xử Lý Bẫy Lỗi (Troubleshooting)

### 🚨 Bẫy Lỗi 1: Prisma 8 RC Breaking Changes
- **Hiện tượng**: Chạy `npm install prisma` không khóa version sẽ tự kéo bản `8.0.0-rc.30` (Prisma Platform CLI). Bản này bỏ `migrate dev`, xóa bỏ `studio`, tạo ra các thư mục lạ `.agents/`, `.claude/` và phát sinh cấu hình `contract emit`.
- **Giải pháp**: Luôn ghim cố định phiên bản tại `package.json`:
  ```json
  "dependencies": {
    "@prisma/adapter-pg": "^7.10.1",
    "@prisma/client": "^7.10.1"
  },
  "devDependencies": {
    "prisma": "^7.10.1"
  }
  ```

### 🚨 Bẫy Lỗi 2: PostgreSQL 18 Alpine Volume Crash Loop
- **Hiện tượng**: Container liên tục `Restarting (1)`. Log báo lỗi không khởi động được do thư mục volume không rỗng.
- **Nguyên nhân**: `postgres:18-alpine` cấm mount trực tiếp vào thư mục con `/var/lib/postgresql/data`.
- **Giải pháp**: Cấu hình volume mount vào thư mục cha `/var/lib/postgresql` trong [`docker-compose.yaml`](./docker-compose.yaml):
  ```yaml
  volumes:
    - postgres_data:/var/lib/postgresql
  ```

### 🚨 Bẫy Lỗi 3: Lỗi Prisma P1010 (`User was denied access`)
- **Hiện tượng**: Chạy `prisma migrate dev` báo lỗi từ chối truy cập `P1010`.
- **Nguyên nhân**: Root `.env` đặt tên biến là `POSTGRES_USERNAME`, nhưng chuỗi kết nối trong `.env.server` gọi `${POSTGRES_USER}`, dẫn đến username bị rỗng (`postgresql://:123456@localhost:5432...`).
- **Giải pháp**: Đồng bộ tên biến `${POSTGRES_USERNAME}` trong `.env.server` và bổ sung cơ chế fallback hai chiều trong [`server/prisma.config.ts`](./server/prisma.config.ts).

### 🚨 Bẫy Lỗi 4: Lỗi Compile-Time `"exactOptionalPropertyTypes": true` & JSON Null
- **Hiện tượng**: Khi chạy `tsc`, TypeScript báo lỗi gạch đỏ ở các trường optional và trường JSON nullable.
- **Nguyên nhân**:
  1. `tsconfig.base.json` bật `"exactOptionalPropertyTypes": true`, cấm truyền `undefined` cho các trường optional.
  2. Prisma phân biệt giữa SQL `NULL` và JSON `"null"`. Truyền `null` thông thường cho cột JSON sẽ bị TypeScript từ chối.
- **Giải pháp**:
  - Với trường nullable thông thường: Gán giá trị cụ thể hoặc `null` (không dùng `undefined`).
  - Với cột JSON nullable (`images`, `block`, `result`): Sử dụng hằng số **`Prisma.DbNull`** của Prisma Client.

---

## 5. Lưu Ý Kiến Trúc & Kế Hoạch Dọn Dẹp Tương Lai

> [!IMPORTANT]
> **Chính sách duy trì song song trong giai đoạn chuyển tiếp (Dual-mode Running):**
> 1. **Các file mock in-memory cũ được giữ nguyên tạm thời**:
>    - [`server/src/seed/demoData.ts`](./server/src/seed/demoData.ts)
>    - [`server/src/seed/maintenance.seed.ts`](./server/src/seed/maintenance.seed.ts)
>    - [`server/src/state/memory/state.ts`](./server/src/state/memory/state.ts)
>    *Lý do:* Một số controller và service (Hubs, Charging, Bookings...) vẫn đang đọc dữ liệu từ `state.ts` khi chạy chế độ `DATABASE_TYPE=mock`. Giữ lại các file này giúp hệ thống không bị gián đoạn hoạt động.
>
> 2. **Kế hoạch dọn dẹp khi hoàn thiện (Future Steps)**:
>    - **Bước 1**: Lần lượt hiện thực các lớp Repository bằng Prisma (`UserPrismaRepository`, `HubPrismaRepository`, `VehiclePrismaRepository`...).
>    - **Bước 2**: Chuyển biến môi trường sang `DATABASE_TYPE=postgres` và kiểm thử toàn diện các API.
>    - **Bước 3**: Xóa bỏ hoàn toàn thư mục `server/src/state/memory/` và 2 file seed in-memory cũ.
>    - **Bước 4**: Hợp nhất tài liệu này vào `README.md` chính của dự án.
