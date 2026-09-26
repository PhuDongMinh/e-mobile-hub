# API Structure

The API is organized around domain modules. Each module owns its HTTP route surface, request translation, and service/repository responsibilities.

## Module layout

```text
server/src/modules/<domain>/
├── <domain>.routes.js
├── <domain>.controller.js
├── <domain>.service.js
└── <domain>.repository.js
```

## Current structure

- `auth` — demo login and role resolution
- `vehicles` — vehicle catalog and status data
- `hubs` — hub capacity and resource metadata
- `reservations` — vehicle and parking reservations
- `trips` — active trip lifecycle and completion states
- `parking` — parking availability and reservation handling
- `charging` — charging requests and station status
- `incidents` — issue reporting and resolution workflows
- `dispatch` — assignment and routing logic
- `maintenance` — scheduled and assigned maintenance tasks
- `simulation` — scenario and what-if models
- `dashboard` — aggregated network views and metrics

## Request flow

```text
HTTP request
  ↓
route
  ↓
controller
  ↓
service
  ↓
repository
  ↓
shared RAM state
```

## Notes

- Business logic is not placed directly inside route files.
- The repositories interact with the in-memory state store.
- Event emission is handled through the server event bus, not direct socket calls from service code.
