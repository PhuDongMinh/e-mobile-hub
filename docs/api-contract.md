# API Contract

This document captures the initial HTTP contract for the MVP. The routes are intentionally minimal and are meant to support early wiring, demo flows, and future feature expansion.

## Base URL

```text
http://localhost:4000/api
```

## Health

### GET /api/health

Response:

```json
{
  "success": true,
  "message": "E-Mobile Hub API is running"
}
```

## Auth

### POST /api/auth/demo-login

Request body:

```json
{
  "role": "student"
}
```

Allowed role values:

- `student`
- `system_operator`
- `hub_operator`
- `maintenance`

Response:

```json
{
  "success": true,
  "user": {
    "id": "demo-student",
    "role": "student",
    "name": "Student Demo"
  }
}
```

## Domain placeholder contracts

Additional domain endpoints are scaffolded as placeholders so the module structure is ready for future implementation.

- `GET /api/vehicles`
- `GET /api/hubs`
- `GET /api/reservations`
- `GET /api/trips`
- `GET /api/parking`
- `GET /api/charging`
- `GET /api/incidents`
- `GET /api/dispatch`
- `GET /api/maintenance`
- `GET /api/dashboard`

All of the above currently return placeholder payloads or the seeded state structure while the business logic continues to be built.
