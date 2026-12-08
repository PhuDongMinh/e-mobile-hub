# Build từ thư mục gốc repo (monorepo): docker build -f server/Dockerfile .
FROM node:24-bookworm-slim

WORKDIR /app

# Cài dependency trước để Docker cache lớp này khi chỉ sửa source.
# npm ci cần package.json của mọi workspace để khớp package-lock.json.
COPY package.json package-lock.json tsconfig.base.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY shared/package.json shared/
COPY tools/student-simulator/package.json tools/student-simulator/
COPY tools/iot-simulator/package.json tools/iot-simulator/
COPY tools/fake-azure/package.json tools/fake-azure/
# postinstall chạy prisma generate nên cần schema và prisma.config.ts
COPY server/prisma.config.ts server/
COPY server/prisma server/prisma
RUN npm ci

COPY shared shared
COPY server server

WORKDIR /app/server
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/server.js"]
