# 📘 Sổ Tay Triển Khai Frontend Module Xác Thực (Branch Manual: `implement_auth_frontend`)

Tài liệu này tổng hợp cấu trúc kiến trúc, các module đã triển khai, quy chuẩn kỹ thuật và hướng dẫn vận hành nhánh phát triển giao diện xác thực (**UI-01 Đăng nhập** & **UI-02 Đăng ký**) của hệ thống **Smart E-Mobility Hub**.

---

## 📑 Mục lục
1. [Tổng quan Kiến trúc & Tech Stack](#1-tổng-quan-kiến-trúc--tech-stack)
2. [Tầng Core & Nghiệp vụ (Features & Services)](#2-tầng-core--nghiệp-vụ-features--services)
3. [Bộ UI Kit Dùng Chung (Design System & Components)](#3-bộ-ui-kit-dùng-chung-design-system--components)
4. [Các Màn hình Nghiệp vụ (Pages)](#4-các-màn-hình-nghiệp-vụ-pages)
5. [Cấu hình Điều hướng & Bảo vệ Tuyến đường (Router & Guards)](#5-cấu-hình-điều-hướng--bảo-vệ-tuyến-đường-router--guards)
6. [Hướng dẫn Khởi chạy & Kiểm thử Hệ thống](#6-hướng-dẫn-khởi-chạy--kiểm-thử-hệ-thống)

---

## 1. Tổng quan Kiến trúc & Tech Stack

Dự án Frontend được xây dựng theo kiến trúc **Feature-Based Architecture (Screaming Architecture)** kết hợp với chuẩn **Clean Architecture / SOLID**, tách bạch triệt để giữa tầng logic nghiệp vụ (`features/`), tầng hiển thị thuần túy (`components/`), và tầng điều phối màn hình (`pages/`).

* **Ngôn ngữ:** TypeScript (.tsx, .ts)
* **Core Framework:** React 19.3.0.
* **Bundler & Tooling:** Vite 8.3.1.
* **Routing:** React Router DOM v7.
* **Styling & Design Tokens:** Tailwind CSS v4 kết hợp hệ thống CSS Variables theo Figma.

---

## 2. Tầng Core & Nghiệp vụ (Features & Services)

Toàn bộ logic kết nối API, kiểm tra dữ liệu và quản lý trạng thái phiên làm việc được đóng gói độc lập:

### 2.1. Quản lý Phiên Đăng Nhập (`features/auth/`)
* **[`AuthContext.tsx`](file:///client/src/features/auth/AuthContext.tsx)**: React Context quản trị *Single Source of Truth* cho phiên làm việc.
  * Cung cấp trạng thái: `user`, `token`, `isAuthenticated`, `isLoading`, `error`.
  * Cung cấp các hành động: `login()`, `registerStudent()`, `demoLogin()`, `logout()`, `restoreSession()`.
  * Cơ chế khôi phục phiên: Tự động đọc JWT từ bộ nhớ khi tải trang và gọi ngầm `/api/v1/auth/me` để nạp lại thông tin người dùng.
* **[`useAuth.ts`](file:///client/src/features/auth/useAuth.ts)**: Custom hook đóng gói `useContext(AuthContext)` an toàn, tự động cảnh báo nếu sử dụng ngoài `AuthProvider`.
* **[`authApi.ts`](file:///client/src/features/auth/authApi.ts)**: Tầng giao tiếp mạng chuẩn hóa, gọi trực tiếp các endpoint `/api/v1/auth/*` của Backend.
* **[`authValidation.ts`](file:///client/src/features/auth/authValidation.ts)**: Bộ quy tắc kiểm tra tính hợp lệ dữ liệu phía Client:
  * Email sinh viên: Khớp miền `@hcmut.edu.vn` hoặc `@hcmussh.edu.vn`.
  * Mã số sinh viên: Định dạng đúng 7 chữ số (`^\d{7}$`).
  * Mật khẩu: Tối thiểu 8 ký tự, bắt buộc chứa chữ và số (`^(?=.*[A-Za-z])(?=.*\d).{8,}$`).
  * Khớp mật khẩu xác nhận và kiểm tra họ tên đầy đủ.

### 2.2. Tầng Dịch vụ & Hạ tầng (`services/`)
* **[`apiClient.ts`](file:///client/src/services/apiClient.ts)**: Wrapper `fetch` dạng Adapter:
  * Tự động đính kèm `Authorization: Bearer <token>` vào request headers.
  * Định dạng đối tượng lỗi thống nhất `ApiError` chứa mã lỗi (`code`), thông điệp (`message`), và mã trạng thái HTTP (`status`).
* **[`tokenStorage.ts`](file:///client/src/services/tokenStorage.ts)**: Module trừu tượng hóa việc lưu/đọc/xóa JWT Token từ `localStorage` an toàn (có try/catch bao bọc).

---

## 3. Bộ UI Kit Dùng Chung (Design System & Components)

Được chia thành 2 nhóm: linh kiện dùng chung (`components/common/`) và linh kiện dành riêng cho ngữ cảnh xác thực (`components/auth/`).

### 3.1. Common UI Components (`components/common/`)
* **[`Button.tsx`](file:///client/src/components/common/Button.tsx)**: 
  * Thiết kế dạng con nhộng (Pill button `rounded-full`).
  * Nền xanh thương hiệu `#00DD00`, chữ đen đậm nét.
  * Tích hợp SVG Spinner và vô hiệu hóa nút (`disabled`) khi đang gửi yêu cầu để chống click kép (Double Submission).
  * Hỗ trợ các biến thể: `primary`, `outline`, `ghost`.
* **[`FormInput.tsx`](file:///client/src/components/common/FormInput.tsx)**:
  * Nhãn chữ in hoa 12px màu xám mực (`#5B635C`).
  * Viền xám mặc định (`#DDE3DA`), chuyển sang viền xanh lá đậm khi focus (`#057A0E`), và viền đỏ cảnh báo khi có lỗi (`#C42B2B`).
  * Nút bật/tắt hiển thị mật khẩu dạng icon con mắt với khả năng toggle linh hoạt.
  * Xử lý bo góc `rounded-xl` đồng bộ giữa thẻ bọc ngoài và thẻ input, triệt tiêu lỗi tràn viền khi trình duyệt tự động điền (Autofill).

### 3.2. Auth Layout & Bố cục (`components/auth/`)
* **[`AuthLayout.tsx`](file:///client/src/components/auth/AuthLayout.tsx)**: Khung dàn trang hai lớp chuẩn Figma với nền xám `#E7EAE4`, tự động căn giữa khung thẻ trên mọi kích thước màn hình.
* **[`AuthHeaderBanner.tsx`](file:///client/src/components/auth/AuthHeaderBanner.tsx)**: Khối biểu trưng thương hiệu trên cùng:
  * Huy hiệu tròn xanh lá chứa chữ "E" in hoa.
  * Tên hệ thống "SMART E-MOBILITY HUB" và phân hệ cổng thông tin.
  * Tiêu đề chính và tiêu đề phụ động biến đổi theo ngữ cảnh lỗi.
* **[`AuthCard.tsx`](file:///client/src/components/auth/AuthCard.tsx)**: Khối thẻ màu trắng (`#FFFFFF`) bo góc lớn `rounded-2xl`, đổ bóng mềm mại, nằm đè nhẹ lên phần banner trên.
* **[`AuthNetworkAlert.tsx`](file:///client/src/components/auth/AuthNetworkAlert.tsx)**: Huy hiệu màu đen bo góc báo mất mạng với chấm tròn đỏ nhấp nháy theo thời gian thực khi mất kết nối Internet.

### 3.3. Tokens & Styling (`styles/`)
* **[`tokens.css`](file:///client/src/styles/tokens.css)**: Khai báo toàn bộ Design Tokens theo mã hex Figma (`--color-primary-selected`, `--color-map-background`, `--color-ink`, `--color-border`, `--color-status-unavailable`,...).
* **[`globals.css`](file:///client/src/styles/globals.css)**: Thiết lập nền trắng mặc định, gán font `Inter` cho toàn bộ form controls, và ghi đè kiểu dáng User-Agent Autofill của Chrome (`-webkit-box-shadow` inset).

---

## 4. Các Màn hình Nghiệp vụ (Pages)

### 4.1. Trang Đăng Nhập ([`LoginPage.tsx`](file:///client/src/pages/auth/LoginPage.tsx) - UI-01)
* **Chức năng chính:** Tiếp nhận Email trường học và Mật khẩu từ người dùng.
* **Xử lý mã lỗi từ Server:**
  * `401 INVALID_CREDENTIALS` $\rightarrow$ Viền đỏ ô mật khẩu + thông báo: *"Email or password is incorrect."*.
  * `403 ACCOUNT_UNAVAILABLE` $\rightarrow$ Thông báo tài khoản bị khóa/đình chỉ.
  * Mất mạng $\rightarrow$ Kích hoạt banner `AuthNetworkAlert` và đổi nút sang trạng thái thử lại.
* **Điều hướng theo vai trò (Role-based Dynamic Routing):**
  * `STUDENT` $\rightarrow$ `/student/search`
  * `SYSTEM_OPERATOR` $\rightarrow$ `/system/network`
  * `HUB_OPERATOR` $\rightarrow$ `/hub/hub/hub-1`
  * `MAINTENANCE_STAFF` $\rightarrow$ `/maintenance/tasks`
* **Quick Demo Sign-In Drawer:** Bảng điều khiển thu gọn cho phép đăng nhập nhanh 1-click vào bất kỳ vai trò nào (Student, SysOp, HubOp, Maintenance) phục vụ kiểm thử và chấm điểm.

### 4.2. Trang Đăng Ký ([`RegisterPage.tsx`](file:///client/src/pages/auth/RegisterPage.tsx) - UI-02)
* **Chức năng chính:** Đăng ký tài khoản Sinh viên mới vào mạng lưới.
* **Trường dữ liệu:** Full Name, University Email, Student ID (7 số), Password, Confirm Password.
* **Kiểm tra tức thời:** Bắt lỗi client-side ngay khi blur hoặc submit (sai domain trường, sai độ dài MSSV, mật khẩu yếu, mật khẩu xác nhận không khớp).
* **Xử lý phản hồi:**
  * Mã lỗi `409 EMAIL_ALREADY_EXISTS` $\rightarrow$ Đổi tiêu đề phụ sang màu cảnh báo và báo lỗi trùng email.
  * Đăng ký thành công (`201`) $\rightarrow$ Chuyển hướng sang `/login`, tự động điền sẵn email vừa tạo kèm banner thông báo thành công màu xanh lá.

---

## 5. Cấu hình Điều hướng & Bảo vệ Tuyến đường (Router & Guards)

Hệ thống bảo vệ route được xây dựng tại `client/src/app/`:

```mermaid
flowchart TD
    Req["Truy cập URL"] --> Check{"Trạng thái xác thực?"}
    
    Check -- "Đã đăng nhập" --> IsAuthRoute{"Là /login hoặc /register?"}
    IsAuthRoute -- "Có" --> PubGuard["PublicOnlyRoute"] --> RedirDash["Tự động đẩy về Dashboard theo Role"]
    IsAuthRoute -- "Không" --> ProtGuard["ProtectedRoute"]
    ProtGuard --> RoleCheck{"Đúng Role được phép?"}
    RoleCheck -- "Đúng Role" --> RenderApp["Hiển thị màn hình chức năng"]
    RoleCheck -- "Sai Role" --> RedirRoleHome["Đẩy về trang chủ của Role hiện tại"]

    Check -- "Chưa đăng nhập" --> IsPrivate{"Là Route nghiệp vụ?"}
    IsPrivate -- "Có" --> ProtGuardDeny["ProtectedRoute"] --> RedirLogin["Chuyển hướng về /login (lưu state.from)"]
    IsPrivate -- "Không (/login, /register)" --> RenderAuth["Hiển thị Form Xác thực"]
```

### 5.1. Route Guards (`app/guards/`)
* **[`ProtectedRoute.tsx`](file:///client/src/app/guards/ProtectedRoute.tsx)**:
  * Hiển thị loading spinner trong khi đang khôi phục phiên từ server.
  * Chặn người dùng chưa đăng nhập và điều hướng về `/login` kèm vị trí cũ (`state.from`).
  * So khớp mảng `allowedRoles` (chuẩn hóa không phân biệt hoa thường). Nếu người dùng truy cập trang ngoài quyền hạn (ví dụ Sinh viên vào trang Operator), tự động chuyển hướng về trang chủ đúng quyền của họ.
* **[`PublicOnlyRoute.tsx`](file:///client/src/app/guards/PublicOnlyRoute.tsx)**:
  * Ngăn người dùng đã đăng nhập quay lại màn hình `/login` hoặc `/register`, tự động đưa họ về Dashboard tương ứng.

### 5.2. Cấu hình Định tuyến Tập trung ([`router.tsx`](file:///client/src/app/router.tsx))
* `/login`, `/register` $\rightarrow$ Bọc trong `<PublicOnlyRoute>`.
* `/student/*` $\rightarrow$ Bọc trong `<ProtectedRoute allowedRoles={['STUDENT']}>`.
* `/system/*` $\rightarrow$ Bọc trong `<ProtectedRoute allowedRoles={['SYSTEM_OPERATOR']}>`.
* `/hub/*` $\rightarrow$ Bọc trong `<ProtectedRoute allowedRoles={['HUB_OPERATOR', 'SYSTEM_OPERATOR']}>`.
* `/maintenance/*` $\rightarrow$ Bọc trong `<ProtectedRoute allowedRoles={['MAINTENANCE_STAFF']}>`.
* Wildcard `*` $\rightarrow$ Tự động chuyển hướng về `/login`.

---

## 6. Hướng dẫn Khởi chạy & Kiểm thử Hệ thống

### 6.1. Khởi động môi trường
1. Khởi động Backend (Port 4000):
   ```bash
   npm run dev:server
   ```
2. Khởi động Frontend Client (Port 5173):
   ```bash
   npm --workspace=@e-mobile-hub/client run dev
   ```

### 6.2. Kiểm tra chất lượng mã nguồn & Biên dịch (CI/CD Verification)
```bash
# Kiểm tra toàn bộ kiểu dữ liệu TypeScript (kết quả 0 lỗi)
npm --workspace=@e-mobile-hub/client run typecheck # hoặc: npx tsc --noEmit

# Kiểm tra đóng gói phiên bản Production (Vite build)
npm --workspace=@e-mobile-hub/client run build
```

### 6.3. Kịch bản kiểm thử luồng End-to-End thủ công
1. **Đăng ký:** Truy cập `/register` $\rightarrow$ Tạo tài khoản với email `@hcmut.edu.vn` $\rightarrow$ Hệ thống chuyển sang `/login` kèm email điền sẵn.
2. **Đăng nhập:** Nhập mật khẩu $\rightarrow$ Đăng nhập thành công $\rightarrow$ Hệ thống chuyển thẳng vào `/student/search`.
3. **Duy trì phiên:** Bấm F5 tại `/student/search` $\rightarrow$ Phiên đăng nhập được duy trì nguyên vẹn qua `/api/v1/auth/me`.
4. **Bảo vệ Route:** Gõ `/login` lên trình duyệt $\rightarrow$ Hệ thống tự động đẩy về lại `/student/search`.
5. **Phân quyền Role:** Gõ `/system/network` $\rightarrow$ Bị chặn do khác Role $\rightarrow$ Tự động đưa về `/student/search`.
6. **Đăng xuất:** Bấm nút **Sign out** trên header $\rightarrow$ Token được xóa, chuyển hướng an toàn về `/login`.