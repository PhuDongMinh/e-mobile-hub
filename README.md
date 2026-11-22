# E-Mobile Hub

Monorepo for the **E-Mobile Hub** campus electric micro-mobility & smart parking/charging platform. The backend is organized by domain modules (`routes -> controller -> service -> Prisma repository`) backed by **PostgreSQL 18** + **Prisma ORM**.

## Architecture

- `client/` — React + Vite + Tailwind CSS v4 frontend
- `server/` — Express + Socket.IO + Swagger UI (`/api/docs`) backend
- `shared/` — Shared TypeScript domain enums, error codes, routes, and socket event contracts
- `server/prisma/` — PostgreSQL schema (`schema.prisma`), migrations, and deterministic seeder (`seed.ts`)
- `docs/` — Architecture notes, screen specs, and realtime design docs
- `tools/student-simulator/` — k6 student simulator for shared rides, private parking, charging and equipment reports, with VU/arrival-rate load profiles. See [commands and configuration](tools/student-simulator/README.md) and [performance testing](tools/student-simulator/LOAD_TESTING.md).

---

## Quickstart

### 1. Install Dependencies & Generate Prisma Client

```bash
npm install
```

`postinstall` automatically runs `npm run db:generate` to generate Prisma Client into `server/src/generated/prisma/` (gitignored). Re-run `npm run db:generate` whenever `server/prisma/schema.prisma` changes.

### 2. Start PostgreSQL & Seed Demo Data

1. Ensure **PostgreSQL** is running (Docker Engine in WSL or Docker Desktop both work).
2. Create local environment files from the templates:
```bash
   cp .env.example .env
   cp server/.env.server.example server/.env.server
```
3. Start the PostgreSQL 18 container and apply schema + seed:
```bash
   docker compose up -d
   cd server
   npx prisma migrate dev
   npm run db:seed
```
The default seed contains **8 university-village hubs, 4,000 vehicles, 4,620 parking spaces, and 320 charging points**. Site coordinates, inventory settings, source maps, and reseeding behavior are documented in [the seed guide](server/prisma/README.md).

4. *(Optional)* Inspect data in Prisma Studio (`http://localhost:51212`):
```bash
   cd server && npx prisma studio
```
Or reset the database cleanly from scratch:
```bash
   docker compose down -v && docker compose up -d
   cd server && npx prisma migrate dev && npm run db:seed
```

### 3. Run Development Servers

```bash
npm run dev
```

- Client: `http://localhost:5173`
- Server API: `http://localhost:4000`
- Swagger UI: `http://localhost:4000/api/docs` (OpenAPI JSON: `/api/docs.json`)

### 4. Typecheck, Build & E2E Verification

```bash
npm run typecheck:client
npm run typecheck:shared
npm run build
```

Run PostgreSQL integration / E2E suites from `server/`:

```bash
npx tsx src/tests/test-plan1-student-full-flow.ts
npx tsx src/tests/test-wave2a-core-mobility.ts
npx tsx src/tests/test-ui08-09-http-swagger.ts
npx tsx src/tests/test-ui09-charging-flow.ts
npx tsx src/tests/test-ui08-parking-service.ts
npx tsx src/tests/test-auth-users-postgres.ts
npx tsx src/tests/test-muc9-query-hardening.ts
```

---

## Project Layout

- `client/src/app` — router, permissions, and app providers
- `client/src/pages` & `client/src/features` — UI-01..UI-18 screens, API hooks, and modals
- `client/src/services` — HTTP (`apiClient`) and Socket.IO clients
- `server/src/composition-root.ts` — Pure DI wiring for PostgreSQL repositories, services, workers, and routers
- `server/src/modules` — Domain modules (`auth`, `users`, `hubs`, `vehicles`, `bookings/trips`, `parking`, `charging`, `incidents`, etc.)
- `server/src/core` — Prisma client, shared Prisma-to-model mappers, auth middleware, errors, Swagger config
- `server/prisma` — `schema.prisma`, SQL migrations, `seed.ts`, and `test-scenario.md`
- `shared/src` — Shared enums, error codes, and route/event definitions

## Key Entry Points

1. `server/src/app.js` — Express router mount (`/api/v1`), Swagger UI, and Socket.IO bootstrap
2. `server/src/composition-root.ts` — Dependency injection wiring for PostgreSQL modules
3. `server/prisma/schema.prisma` & `server/prisma/seed.ts` — Database schema and seeded test fixtures
4. `server/prisma/test-scenario.md` — Seeded IDs and step-by-step Swagger test scenarios
5. `client/src/app/router.jsx` — Frontend routes and RBAC guards
6. `docs/architecture.md` & `docs/api-structure.md` — System design & API structure notes
