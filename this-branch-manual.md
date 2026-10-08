# 📘 Sổ Tay Hướng Dẫn Vận Hành Nhánh (Branch Manual)

Tài liệu này hướng dẫn chi tiết cách cài đặt, khởi chạy, kiểm thử tự động và thao tác thủ công với các module đã được triển khai trên nhánh hiện tại (`user` branch).

---

## 📑 Mục lục
1. [Tổng quan tính năng đã hoàn thiện](#1-tổng-quan-tính-năng-đã-hoàn-thiện)
2. [Cài đặt & Cấu hình môi trường](#2-cài-đặt--cấu-hình-môi-trường)
3. [Khởi chạy Server](#3-khởi-chạy-server)
4. [Truy cập Swagger API Documentation](#4-truy-cập-swagger-api-documentation)
5. [Chạy kịch bản kiểm thử tự động (E2E Test)](#5-chạy-kịch-bản-kiểm-thử-tự-động-e2e-test)
6. [Hướng dẫn gọi API thủ công (cURL / Postman)](#6-hướng-dẫn-gọi-api-thủ-công-curl--postman)

---

## 1. Tổng quan tính năng đã hoàn thiện
- **Nền tảng Error & Mã lỗi tập trung:** `AppError` phân cấp (400, 401, 403, 404, 409), tích hợp mã lỗi chuẩn hóa `ErrorCode` từ shared domain.
- **Xác thực & Phân quyền (Auth & RBAC):** 
  - JWT Authentication với `verifyToken` middleware.
  - Phân quyền theo Role với `requireRole([Role...])` guard.
- **Module Admin:** Root Admin xác thực qua credentials hệ thống để khởi tạo System Operator đầu tiên.
- **Module Users:** SysOp tạo tài khoản nhân viên vận hành (Hub Operator, Maintenance Staff) theo Clean Repository Pattern.
- **Module Auth:** Đăng ký sinh viên (regex email trường ĐHQG), Đăng nhập mật khẩu băm Bcrypt, Đăng nhập Demo, Xem profile `GET /api/v1/auth/me`.
- **Tài liệu hóa OpenAPI / Swagger:** Tích hợp Swagger UI tại `/api/docs` với đầy đủ schemas, security BearerAuth và ví dụ cụ thể cho từng mã lỗi.

---

## 2. Cài đặt & Cấu hình môi trường

### 2.1. Cài đặt Dependencies
Tại thư mục gốc dự án:
```bash
npm install
```

### 2.2. File cấu hình môi trường Server (`server/.env.dev`)
Tạo file `server/.env.dev` có đầy đủ các biến môi trường sau:
```env
PORT=4000

# Cấu hình Root Admin khởi tạo hệ thống
ROOT_ADMIN_ACCOUNT=admin
ROOT_ADMIN_PASSWORD=123456

# Cấu hình JWT
JWT_SECRET=super_secret_jwt_key_for_e_mobile_hub_2026
JWT_EXPIRES_IN=3d
```

---

## 3. Khởi chạy Server

Chạy backend server ở chế độ development (tự động reload khi code thay đổi qua `tsx watch`):

```bash
# Cách 1: Chạy từ thư mục gốc
npm --workspace=@e-mobile-hub/server run dev

# Cách 2: Di chuyển vào server rồi chạy
cd server
npm run dev
```

Server sẽ khởi động tại: `http://localhost:4000`

---

## 4. Truy cập Swagger API Documentation

Khi server đang chạy, bạn có thể xem và tương tác trực tiếp với toàn bộ API qua giao diện Swagger UI:

- **Giao diện trực quan (Swagger UI):** [http://localhost:4000/api/docs](http://localhost:4000/api/docs)
- **OpenAPI Schema JSON:** [http://localhost:4000/api/docs.json](http://localhost:4000/api/docs.json)

> **Cách dùng Bearer Token trên Swagger UI:**
> 1. Gọi API `/api/v1/auth/login` để lấy `token`.
> 2. Bấm nút **Authorize 🔓** ở góc trên bên phải giao diện Swagger.
> 3. Nhập token vào ô `Value` (không cần gõ chữ `Bearer `) rồi bấm **Authorize**.

---

## 5. Chạy kịch bản kiểm thử tự động (E2E Test)

File test luồng xác thực toàn diện: [`server/src/tests/test-auth-flow.js`](file:///d:/HCMUT/251-CNPM/btl%20261/Code/e-mobile-hub/server/src/tests/test-auth-flow.js).

### Lệnh chạy test:
```bash
# Chạy trực tiếp từ thư mục gốc (đảm bảo server đang bật ở port 4000)
node server/src/tests/test-auth-flow.js
```

### Kịch bản tự động kiểm tra qua 8 bước:
1. **Bước 1:** Root Admin tạo tài khoản System Operator (`POST /admin/users/system-operators`).
2. **Bước 2:** System Operator đăng nhập qua API Login (`POST /auth/login`).
3. **Bước 3:** System Operator dùng Bearer Token tạo Hub Operator (`POST /users/staff`).
4. **Bước 4:** Hub Operator vừa tạo đăng nhập qua API Login (`POST /auth/login`).
5. **Bước 5:** Sinh viên đăng ký tài khoản mới (`POST /auth/register-student`).
6. **Bước 6:** Sinh viên đăng nhập vào hệ thống (`POST /auth/login`).
7. **Bước 7:** Sinh viên lấy thông tin cá nhân qua Bearer Token (`GET /auth/me`).
8. **Bước 8 (Phân quyền):** Kiểm tra sinh viên bị chặn (403 Forbidden) khi cố tạo tài khoản nhân viên.

---

## 6. Hướng dẫn gọi API thủ công (cURL / Postman)

### 6.1. Root Admin tạo System Operator
- **Endpoint:** `POST http://localhost:4000/api/v1/admin/users/system-operators`
- **Body:**
```json
{
  "adminAccount": "admin",
  "adminPassword": "123456",
  "fullName": "Nguyen Van SysOp",
  "email": "sysop@e-mobile-hub.com",
  "password": "password123"
}
```

### 6.2. Đăng nhập (Lấy JWT Token)
- **Endpoint:** `POST http://localhost:4000/api/v1/auth/login`
- **Body:**
```json
{
  "email": "sysop@e-mobile-hub.com",
  "password": "password123"
}
```
- **Response:**
```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOi...",
    "user": {
      "id": "...",
      "fullName": "Nguyen Van SysOp",
      "role": "SYSTEM_OPERATOR",
      "email": "sysop@e-mobile-hub.com"
    }
  }
}
```

### 6.3. System Operator tạo Hub Operator / Maintenance Staff
- **Endpoint:** `POST http://localhost:4000/api/v1/users/staff`
- **Headers:** `Authorization: Bearer <TOKEN_CỦA_SYSOP>`
- **Body:**
```json
{
  "fullName": "Tran Van HubOp",
  "email": "hubop1@e-mobile-hub.com",
  "password": "password123",
  "role": "HUB_OPERATOR",
  "managedHubId": "hub-1"
}
```

### 6.4. Đăng ký tài khoản Sinh viên
- **Endpoint:** `POST http://localhost:4000/api/v1/auth/register-student`
- **Body:**
```json
{
  "fullName": "Le Sinh Vien",
  "email": "sinhvien@hcmut.edu.vn",
  "password": "password123"
}
```

### 6.5. Xem thông tin cá nhân (`/me`)
- **Endpoint:** `GET http://localhost:4000/api/v1/auth/me`
- **Headers:** `Authorization: Bearer <TOKEN>`

---