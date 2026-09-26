# Architecture Overview

E-Mobile Hub uses a domain-oriented monorepo layout instead of an MVC-by-screen pattern. Each major business area owns a module boundary and contains the logic needed to serve that domain.

## Repository structure

- `client/` contains the React application and UI entry points.
- `server/` contains Express routes, controllers, services, repositories, and realtime setup.
- `shared/` contains contract-level constants and shared event definitions.
- `docs/` contains the project documentation and API references.

## Domain module model

The server is split into modules such as:

- auth
- vehicles
- hubs
- reservations
- trips
- parking
- charging
- incidents
- dispatch
- maintenance
- simulation
- dashboard

Each module follows the same shape:

- `routes/` — HTTP endpoints
- `controller/` — request and response translation
- `service/` — business logic
- `repository/` — in-memory state access

This keeps business rules out of raw Express handlers and makes it easier to add real authentication and persistence later.

## Client structure

The client follows a role and feature-driven layout:

- `pages/` — role-based screens and entry points
- `features/` — domain business logic and API hooks
- `shared/` — common UI utilities and generic components
- `services/` — reusable HTTP and realtime client adapters
- `app/` — router, access rules, and provider setup

## Runtime model

The application runtime is deliberately simple:

- Server state lives in RAM
- All updates are driven by services/repositories
- Domain events are emitted through an event bus
- Socket.IO fans the events out to connected clients

This MVP intentionally avoids a database and authentication stack while preserving a clean path to real implementation.
