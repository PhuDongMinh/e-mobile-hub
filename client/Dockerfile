# Build từ thư mục gốc repo (monorepo): docker build -f client/Dockerfile .
# Image cuối là nginx: phục vụ bản build của client và chia tải tới các backend.
FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY shared/package.json shared/
COPY tools/student-simulator/package.json tools/student-simulator/
COPY tools/iot-simulator/package.json tools/iot-simulator/
COPY tools/fake-azure/package.json tools/fake-azure/
# Bỏ postinstall (prisma generate) vì client không cần Prisma
RUN npm ci --ignore-scripts

COPY shared shared
COPY client client

# Client gọi API và Socket.IO qua nginx cùng địa chỉ
ARG VITE_API_BASE_URL=http://localhost
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build --workspace client

FROM nginx:stable-alpine
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
