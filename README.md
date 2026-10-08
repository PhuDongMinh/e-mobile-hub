# E-Mobile Hub

This repository is a monorepo for the E-Mobile Hub university project. The architecture is organized around domains rather than screen-by-screen MVC, with each server module owning its own routes, controllers, services, and repositories.

## What is included

- Client app in `client/` using React, Vite, and Tailwind CSS v4
- Server app in `server/` using Express and Socket.IO
- Shared contracts in `shared/` for roles, constants, and realtime event names
- Architecture and API docs in `docs/`
- In-memory state seeded at startup and reset when the server restarts

## Install

```bash
npm install
```

## Run

```bash
npm run dev
```

## Rebuild shared
```bash
npx tsc --project shared/tsconfig.json
```

This starts the client and server together. The client runs on `http://localhost:5173` and the server listens on `http://localhost:4000`.

## Project layout

- `client/src/app` — router, routes, permissions, providers
- `client/src/pages` — role-based page entry points
- `client/src/features` — domain business logic and API hooks
- `client/src/services` — reusable HTTP and Socket.IO clients
- `server/src/modules` — domain module boundaries
- `server/src/state` — RAM-based application state and initialization
- `shared/src` — shared constants and event definitions

## Important files to review next

1. `server/src/app.js` — HTTP server and Socket.IO bootstrap
2. `server/src/state/initializeState.js` — seeded in-memory state
3. `shared/src/events/socketEvents.js` — realtime domain event names
4. `client/src/app/router.jsx` — client route setup and permissions
5. `docs/api-contract.md` — request/response contract reference

> Data is kept in server RAM only. It resets whenever the Node process restarts.
