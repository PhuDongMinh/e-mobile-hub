# State Model

The MVP uses server RAM as the sole storage layer. This keeps the project simple and allows the team to focus on architecture, domain boundaries, and realtime synchronization without introducing a database dependency.

## Initialization flow

```text
seed data
  ↓
initializeState()
  ↓
state/memory/
  ↓
services/repositories
```

## Memory structure

The in-memory state includes the following domains:

- users
- hubs
- vehicles
- reservations
- parking
- charging
- incidents
- maintenance
- dashboard
- system state

## Persistence behavior

- State is created when the server starts
- Data is mutated in memory while the server is running
- Data resets whenever the server process restarts
- Domain services and repositories read and write directly to the in-memory store

## Seed data

Each seed dataset is intentionally minimal but structurally valid. It includes:

- four demo users matching the required roles
- multiple hub entries
- a small fleet of vehicles
- a few reservations and trip-related records
- parking resource entries
- charging-related records
- incident examples
- maintenance task templates

This gives the project a realistic starting shape without implementing all business rules.
