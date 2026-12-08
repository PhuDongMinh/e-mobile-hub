FROM node:24-bookworm-slim AS runtime
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY tools/iot-simulator/package.json tools/iot-simulator/
COPY tools/fake-azure/package.json tools/fake-azure/
RUN npm ci --ignore-scripts --include-workspace-root --workspace shared --workspace tools/iot-simulator --workspace tools/fake-azure
USER node

FROM runtime AS fake-azure
COPY tools/fake-azure/src tools/fake-azure/src
CMD ["node", "--import", "tsx", "tools/fake-azure/src/index.ts"]

FROM runtime AS iot-simulator
COPY shared/src/time shared/src/time
COPY tools/iot-simulator/src tools/iot-simulator/src
CMD ["node", "--import", "tsx", "tools/iot-simulator/src/index.ts"]
