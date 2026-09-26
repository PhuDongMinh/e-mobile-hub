# Realtime Events

The realtime layer uses Socket.IO and a small event bus abstraction to keep domain services decoupled from direct socket transport logic.

## Domain event names

```js
vehicle.statusChanged
hub.resourcesUpdated
reservation.created
reservation.cancelled
chargingStation.statusChanged
incident.reported
dispatch.assignmentChanged
dashboard.statisticsUpdated
```

## Connection event

When a client connects successfully, the server emits:

```text
connected
```

This is the initial confirmation used to prove the socket connection is active.

## Event flow

```text
service
  ↓
Event Bus
  ↓
Socket.IO server
  ↓
Connected clients
```

## Payload concept

Event payloads are intentionally lightweight objects with enough data for a client to update domain state without reloading the entire page.

Example:

```json
{
  "entityId": "vehicle-001",
  "status": "reserved",
  "updatedAt": "2026-09-25T12:00:00.000Z"
}
```

The exact payload structure will be finalized as domain workflows are implemented.
