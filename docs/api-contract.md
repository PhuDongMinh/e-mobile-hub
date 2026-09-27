E-Mobile Hub API Contract
Status: MVP contract  
Version: 1.0  
Base URL: `/api`  
Content type: `application/json`
This document is the client/server contract. The React client should implement against these request and response shapes rather than depending on server-internal objects.
---
1. Common response envelope
Success
```json
{
  "success": true,
  "data": {}
}
```
List
```json
{
  "success": true,
  "data": [],
  "meta": {
    "total": 0
  }
}
```
Error
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation.",
    "details": null
  }
}
```
`details` is optional and should contain structured validation information when useful.
---
2. Common request conventions
Authentication header
All protected endpoints require:
```http
Authorization: Bearer <demo-session-token>
```
The login endpoint is the only protected-endpoint exception.
Pagination
The MVP data set is small. Pagination is not required initially.
If pagination becomes necessary later, use:
```text
?page=1&pageSize=20
```
without changing existing resource shapes.
Dates
Use ISO 8601 strings:
```text
2026-09-25T14:30:00+07:00
```
---
3. Core enums
Roles
```text
student
system_operator
hub_operator
maintenance
```
Vehicle status
```text
available
reserved
in_use
maintenance
unavailable
```
Reservation status
```text
pending
confirmed
cancelled
picked_up
completed
expired
```
Parking reservation status
```text
pending
confirmed
cancelled
active
completed
expired
```
Charging station status
```text
available
occupied
reserved
faulted
offline
```
Charging request status
```text
pending
confirmed
waiting
charging
completed
cancelled
failed
```
Incident status
```text
reported
triaged
assigned
in_progress
resolved
rejected
```
Incident severity
```text
low
medium
high
critical
```
Maintenance task status
```text
assigned
accepted
in_progress
blocked
completed
cancelled
```
Dispatch order status
```text
draft
pending_acceptance
accepted
rejected
in_transit
completed
partial
cancelled
failed
```
Simulation status
```text
draft
ready
running
paused
completed
stopped
failed
```
---
4. Authentication API
4.1 Login
```http
POST /api/auth/login
```
Request
```json
{
  "username": "student01",
  "password": "demo123"
}
```
The exact demo credentials are documented separately in `docs/demo-accounts.md` and should not be hard-coded into this contract document.
Response `200`
```json
{
  "success": true,
  "data": {
    "sessionToken": "demo-session-abc123",
    "user": {
      "id": "STU-001",
      "name": "Nguyen Van A",
      "role": "student",
      "hubId": null
    }
  }
}
```
Invalid credentials
`401 UNAUTHORIZED`
```json
{
  "success": false,
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Username or password is incorrect.",
    "details": null
  }
}
```
---
4.2 Current user
```http
GET /api/auth/me
```
Response
```json
{
  "success": true,
  "data": {
    "id": "HOP-001",
    "name": "Le Van Tai",
    "role": "hub_operator",
    "hubId": "HUB-03"
  }
}
```
---
4.3 Logout
```http
POST /api/auth/logout
```
Response
```json
{
  "success": true,
  "data": null
}
```
---
5. Vehicle API
5.1 List vehicles
```http
GET /api/vehicles
```
Query parameters
```text
hubId
status
type
```
Example:
```http
GET /api/vehicles?hubId=HUB-03&status=available&type=e-bike
```
Response
```json
{
  "success": true,
  "data": [
    {
      "id": "VEH-001",
      "hubId": "HUB-03",
      "type": "e-bike",
      "name": "E-Bike 001",
      "status": "available",
      "batteryPercent": 82
    }
  ],
  "meta": {
    "total": 1
  }
}
```
---
5.2 Vehicle detail
```http
GET /api/vehicles/:vehicleId
```
Response
```json
{
  "success": true,
  "data": {
    "id": "VEH-001",
    "hubId": "HUB-03",
    "type": "e-bike",
    "name": "E-Bike 001",
    "status": "available",
    "batteryPercent": 82,
    "lastUpdatedAt": "2026-09-25T14:32:00+07:00"
  }
}
```
---
5.3 Change vehicle status
Restricted to authorized operator flows.
```http
PATCH /api/vehicles/:vehicleId/status
```
Request
```json
{
  "status": "maintenance",
  "reason": "Battery inspection"
}
```
Response
```json
{
  "success": true,
  "data": {
    "id": "VEH-001",
    "status": "maintenance",
    "updatedAt": "2026-09-25T14:35:00+07:00"
  }
}
```
Emits:
```text
vehicle.statusChanged
hub.resourcesUpdated
```
---
6. Hub API
6.1 List hubs
```http
GET /api/hubs
```
Response
```json
{
  "success": true,
  "data": [
    {
      "id": "HUB-03",
      "name": "Dormitory Zone A",
      "status": "active",
      "availableVehicles": 14,
      "availableParkingSpaces": 5,
      "chargingAvailable": 2,
      "chargingTotal": 10
    }
  ],
  "meta": {
    "total": 1
  }
}
```
---
6.2 Hub detail
```http
GET /api/hubs/:hubId
```
Response
```json
{
  "success": true,
  "data": {
    "id": "HUB-03",
    "name": "Dormitory Zone A",
    "status": "active",
    "operator": {
      "id": "HOP-001",
      "name": "Le Van Tai"
    },
    "resources": {
      "availableVehicles": 14,
      "parking": {
        "available": 5,
        "total": 20
      },
      "charging": {
        "available": 2,
        "total": 10
      }
    }
  }
}
```
A Hub Operator receives `403` when requesting a hub other than their assigned hub.
---
6.3 Hub resources
```http
GET /api/hubs/:hubId/resources
```
Response
```json
{
  "success": true,
  "data": {
    "vehicles": [],
    "parking": {
      "available": 5,
      "total": 20
    },
    "chargingStations": []
  }
}
```
---
7. Reservation API
7.1 Create vehicle reservation
```http
POST /api/reservations
```
Student only.
Request
```json
{
  "vehicleId": "VEH-001",
  "hubId": "HUB-03",
  "startAt": "2026-09-25T15:00:00+07:00",
  "expectedReturnAt": "2026-09-25T16:00:00+07:00"
}
```
Response `201`
```json
{
  "success": true,
  "data": {
    "id": "RES-001",
    "studentId": "STU-001",
    "vehicleId": "VEH-001",
    "hubId": "HUB-03",
    "startAt": "2026-09-25T15:00:00+07:00",
    "expectedReturnAt": "2026-09-25T16:00:00+07:00",
    "status": "confirmed",
    "createdAt": "2026-09-25T14:40:00+07:00"
  }
}
```
Emits:
```text
reservation.created
vehicle.statusChanged
hub.resourcesUpdated
```
---
7.2 List reservations
```http
GET /api/reservations
```
Supported query parameters
```text
mine=true
hubId=HUB-03
status=confirmed
```
`mine=true` is available to Student.
System Operator can query the network.
Hub Operator is automatically scoped to their hub.
---
7.3 Cancel reservation
```http
PATCH /api/reservations/:reservationId/cancel
```
Response
```json
{
  "success": true,
  "data": {
    "id": "RES-001",
    "status": "cancelled",
    "cancelledAt": "2026-09-25T14:45:00+07:00"
  }
}
```
Emits:
```text
reservation.cancelled
vehicle.statusChanged
hub.resourcesUpdated
```
---
8. Trip API
8.1 Pickup
```http
POST /api/trips/:tripId/pickup
```
Response
```json
{
  "success": true,
  "data": {
    "id": "TRIP-001",
    "reservationId": "RES-001",
    "vehicleId": "VEH-001",
    "studentId": "STU-001",
    "status": "active",
    "startedAt": "2026-09-25T15:02:00+07:00"
  }
}
```
Emits:
```text
vehicle.statusChanged
hub.resourcesUpdated
```
---
8.2 Return
```http
POST /api/trips/:tripId/return
```
Request
```json
{
  "hubId": "HUB-05"
}
```
Response
```json
{
  "success": true,
  "data": {
    "id": "TRIP-001",
    "status": "completed",
    "endHubId": "HUB-05",
    "endedAt": "2026-09-25T15:40:00+07:00"
  }
}
```
Emits:
```text
vehicle.statusChanged
hub.resourcesUpdated
```
---
9. Parking API
9.1 Parking availability
```http
GET /api/parking/availability?hubId=HUB-03
```
Response
```json
{
  "success": true,
  "data": {
    "hubId": "HUB-03",
    "available": 5,
    "total": 20,
    "spaces": [
      {
        "id": "P-001",
        "type": "standard",
        "status": "available"
      }
    ]
  }
}
```
---
9.2 Create parking reservation
```http
POST /api/parking/reservations
```
Request
```json
{
  "hubId": "HUB-03",
  "parkingSpaceId": "P-001",
  "startAt": "2026-09-25T16:00:00+07:00",
  "endAt": "2026-09-25T18:00:00+07:00"
}
```
Response `201`
```json
{
  "success": true,
  "data": {
    "id": "PRES-001",
    "studentId": "STU-001",
    "hubId": "HUB-03",
    "parkingSpaceId": "P-001",
    "status": "confirmed"
  }
}
```
Emits:
```text
hub.resourcesUpdated
```
---
10. Charging API
10.1 Charging station list
```http
GET /api/charging/stations?hubId=HUB-03
```
Response
```json
{
  "success": true,
  "data": [
    {
      "id": "CP-03-01",
      "hubId": "HUB-03",
      "type": "AC",
      "powerKw": 22,
      "status": "available",
      "queueLength": 0
    }
  ],
  "meta": {
    "total": 1
  }
}
```
---
10.2 Create charging request
```http
POST /api/charging/requests
```
Request
```json
{
  "hubId": "HUB-03",
  "chargingStationId": "CP-03-01",
  "vehicleId": "VEH-001",
  "requestedStartAt": "2026-09-25T17:00:00+07:00",
  "requestedDurationMinutes": 60
}
```
Response `201`
```json
{
  "success": true,
  "data": {
    "id": "CHG-001",
    "studentId": "STU-001",
    "hubId": "HUB-03",
    "chargingStationId": "CP-03-01",
    "vehicleId": "VEH-001",
    "requestedStartAt": "2026-09-25T17:00:00+07:00",
    "requestedDurationMinutes": 60,
    "status": "pending",
    "createdAt": "2026-09-25T14:50:00+07:00"
  }
}
```
Emits:
```text
chargingStation.statusChanged
hub.resourcesUpdated
```
---
10.3 Charging policy
Get policies
```http
GET /api/charging/policies
```
Update policy
```http
PATCH /api/charging/policies/:policyId
```
Request
```json
{
  "name": "Evening peak priority v4",
  "startTime": "16:00",
  "endTime": "20:00",
  "days": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "priority": "network_peak",
  "minimumVehicleBatteryPercent": 20,
  "maximumConcurrentSessions": 12
}
```
Activate
```http
POST /api/charging/policies/:policyId/activate
```
Only System Operator may change or activate policies.
---
11. Incident API
11.1 Report incident
```http
POST /api/incidents
```
Student or authorized system actor.
Request
```json
{
  "hubId": "HUB-07",
  "resourceType": "charging_station",
  "resourceId": "CP-07-05",
  "title": "Charging point will not start",
  "description": "The session fails immediately after connection.",
  "severity": "high"
}
```
Response `201`
```json
{
  "success": true,
  "data": {
    "id": "INC-2041",
    "reportedBy": "STU-001",
    "hubId": "HUB-07",
    "resourceType": "charging_station",
    "resourceId": "CP-07-05",
    "title": "Charging point will not start",
    "description": "The session fails immediately after connection.",
    "severity": "high",
    "status": "reported",
    "createdAt": "2026-09-25T14:20:00+07:00"
  }
}
```
Emits:
```text
incident.reported
dashboard.statisticsUpdated
```
---
11.2 List incidents
```http
GET /api/incidents?status=reported&hubId=HUB-07
```
System Operator can query the network. Hub Operator may query only incidents belonging to their hub if the product later exposes incident management to that role. Student gets their own incident history through a separate `mine=true` query if needed.
---
11.3 Classify incident
```http
PATCH /api/incidents/:incidentId/classification
```
Request
```json
{
  "category": "charging_equipment",
  "severity": "critical"
}
```
Response
```json
{
  "success": true,
  "data": {
    "id": "INC-2041",
    "category": "charging_equipment",
    "severity": "critical",
    "status": "triaged"
  }
}
```
---
11.4 Dispatch maintenance response
```http
POST /api/incidents/:incidentId/dispatch
```
Request
```json
{
  "maintenanceTeamId": "MT-001"
}
```
Response
```json
{
  "success": true,
  "data": {
    "incidentId": "INC-2041",
    "maintenanceTaskId": "TASK-001",
    "status": "assigned",
    "maintenanceTeamId": "MT-001"
  }
}
```
Emits:
```text
incident.reported
```
and the maintenance task creation may also emit a task-specific event if needed.
---
12. Dispatch API
12.1 Create dispatch order
```http
POST /api/dispatch-orders
```
System Operator only.
Request
```json
{
  "sourceHubId": "HUB-03",
  "destinationHubId": "HUB-02",
  "vehicleType": "e-bike",
  "quantity": 14,
  "reason": "Forecast demand imbalance"
}
```
Response `201`
```json
{
  "success": true,
  "data": {
    "id": "RDO-319",
    "sourceHubId": "HUB-03",
    "destinationHubId": "HUB-02",
    "vehicleType": "e-bike",
    "quantity": 14,
    "status": "pending_acceptance",
    "createdAt": "2026-09-25T14:52:00+07:00"
  }
}
```
Emits:
```text
dispatch.assignmentChanged
hub.resourcesUpdated
```
---
12.2 Accept order
```http
POST /api/dispatch-orders/:orderId/accept
```
Hub Operator only, and only when the destination/source hub relationship matches their assigned hub.
Response
```json
{
  "success": true,
  "data": {
    "id": "RDO-319",
    "status": "accepted",
    "acceptedBy": "HOP-001"
  }
}
```
Emits:
```text
dispatch.assignmentChanged
```
---
12.3 Reject order
```http
POST /api/dispatch-orders/:orderId/reject
```
Request
```json
{
  "reason": "Source hub cannot spare the requested quantity."
}
```
Response
```json
{
  "success": true,
  "data": {
    "id": "RDO-319",
    "status": "rejected",
    "rejectionReason": "Source hub cannot spare the requested quantity."
  }
}
```
---
12.4 Complete order
```http
POST /api/dispatch-orders/:orderId/complete
```
Request
```json
{
  "deliveredQuantity": 12
}
```
Response
```json
{
  "success": true,
  "data": {
    "id": "RDO-319",
    "status": "partial",
    "quantity": 14,
    "deliveredQuantity": 12
  }
}
```
Emits:
```text
dispatch.assignmentChanged
hub.resourcesUpdated
vehicle.statusChanged
```
---
13. Maintenance API
13.1 Assigned tasks
```http
GET /api/maintenance/tasks
```
For the Maintenance role, this endpoint automatically filters to assigned tasks.
Response
```json
{
  "success": true,
  "data": [
    {
      "id": "TASK-001",
      "incidentId": "INC-2041",
      "hubId": "HUB-07",
      "title": "Inspect charging cabinet CC-07-A",
      "status": "assigned",
      "priority": "high",
      "assignedTeamId": "MT-001",
      "assignedAt": "2026-09-25T14:25:00+07:00"
    }
  ],
  "meta": {
    "total": 1
  }
}
```
---
13.2 Task detail
```http
GET /api/maintenance/tasks/:taskId
```
Response
```json
{
  "success": true,
  "data": {
    "id": "TASK-001",
    "incidentId": "INC-2041",
    "hubId": "HUB-07",
    "title": "Inspect charging cabinet CC-07-A",
    "description": "Check cabinet power and charger communication.",
    "status": "assigned",
    "priority": "high",
    "assignedTeamId": "MT-001",
    "createdAt": "2026-09-25T14:25:00+07:00"
  }
}
```
---
13.3 Update task status
```http
PATCH /api/maintenance/tasks/:taskId/status
```
Request
```json
{
  "status": "in_progress",
  "note": "Technician has arrived at HUB-07."
}
```
Response
```json
{
  "success": true,
  "data": {
    "id": "TASK-001",
    "status": "in_progress",
    "updatedAt": "2026-09-25T15:05:00+07:00",
    "latestNote": "Technician has arrived at HUB-07."
  }
}
```
Emits a maintenance task event if the UI requires realtime updates.
---
14. Dashboard API
14.1 Network dashboard
```http
GET /api/dashboard/network
```
System Operator only.
Response
```json
{
  "success": true,
  "data": {
    "vehicles": {
      "total": 120,
      "available": 74,
      "reserved": 19,
      "inUse": 20,
      "maintenance": 7
    },
    "hubs": {
      "total": 8,
      "active": 8,
      "degraded": 0
    },
    "parking": {
      "available": 24,
      "total": 80
    },
    "charging": {
      "available": 19,
      "occupied": 14,
      "faulted": 2,
      "total": 35
    },
    "incidents": {
      "open": 4,
      "critical": 1
    },
    "dispatch": {
      "pending": 2,
      "inTransit": 1
    },
    "generatedAt": "2026-09-25T15:10:00+07:00"
  }
}
```
Emits when relevant state changes:
```text
dashboard.statisticsUpdated
```
---
14.2 Hub dashboard
```http
GET /api/dashboard/hubs/:hubId
```
System Operator may query any hub. Hub Operator may query only their assigned hub.
---
15. What-if Simulation API
15.1 Create simulation
```http
POST /api/simulations
```
Request
```json
{
  "name": "Exam week surge",
  "durationMinutes": 180,
  "scenario": {
    "vehicleDemandMultiplier": 1.4,
    "chargingDemandMultiplier": 1.2,
    "affectedHubIds": ["HUB-02", "HUB-03", "HUB-05"]
  }
}
```
Response `201`
```json
{
  "success": true,
  "data": {
    "id": "SIM-0143",
    "name": "Exam week surge",
    "status": "draft",
    "durationMinutes": 180,
    "createdBy": "SYS-001",
    "createdAt": "2026-09-25T15:15:00+07:00"
  }
}
```
---
15.2 Generate test cases
```http
POST /api/simulations/:simulationId/generate
```
Response
```json
{
  "success": true,
  "data": {
    "simulationId": "SIM-0143",
    "status": "ready",
    "testCases": [
      {
        "id": "TC-01",
        "name": "Peak vehicle demand",
        "expectedImpact": "vehicle shortfall at HUB-03"
      }
    ]
  }
}
```
---
15.3 Run simulation
```http
POST /api/simulations/:simulationId/run
```
Response
```json
{
  "success": true,
  "data": {
    "id": "SIM-0143",
    "status": "running",
    "startedAt": "2026-09-25T15:20:00+07:00"
  }
}
```
Simulation progress may be published over Socket.IO if the UI displays live progress.
---
15.4 Results
```http
GET /api/simulations/:simulationId/results
```
Response
```json
{
  "success": true,
  "data": {
    "simulationId": "SIM-0143",
    "status": "completed",
    "summary": {
      "vehicleShortage": 18,
      "chargingShortage": 4,
      "affectedHubs": 3
    },
    "hubResults": []
  }
}
```
---
16. Socket.IO contract
16.1 Connection
The client connects to the Socket.IO server and sends its demo session token during the handshake.
Recommended client setup:
```js
io(SOCKET_URL, {
  auth: {
    sessionToken
  }
});
```
The server resolves the session and assigns the appropriate rooms.
---
16.2 Server -> client events
`vehicle.statusChanged`
```json
{
  "vehicleId": "VEH-001",
  "hubId": "HUB-03",
  "previousStatus": "available",
  "status": "reserved",
  "updatedAt": "2026-09-25T14:40:00+07:00"
}
```
`hub.resourcesUpdated`
```json
{
  "hubId": "HUB-03",
  "resources": {
    "availableVehicles": 13,
    "availableParkingSpaces": 5,
    "chargingAvailable": 2
  },
  "updatedAt": "2026-09-25T14:40:00+07:00"
}
```
`reservation.created`
```json
{
  "reservationId": "RES-001",
  "studentId": "STU-001",
  "vehicleId": "VEH-001",
  "hubId": "HUB-03",
  "status": "confirmed",
  "createdAt": "2026-09-25T14:40:00+07:00"
}
```
`reservation.cancelled`
```json
{
  "reservationId": "RES-001",
  "vehicleId": "VEH-001",
  "hubId": "HUB-03",
  "cancelledBy": "STU-001",
  "cancelledAt": "2026-09-25T14:45:00+07:00"
}
```
`chargingStation.statusChanged`
```json
{
  "stationId": "CP-03-01",
  "hubId": "HUB-03",
  "previousStatus": "available",
  "status": "occupied",
  "queueLength": 1,
  "updatedAt": "2026-09-25T15:00:00+07:00"
}
```
`incident.reported`
```json
{
  "incidentId": "INC-2041",
  "hubId": "HUB-07",
  "resourceId": "CP-07-05",
  "severity": "high",
  "status": "reported",
  "reportedAt": "2026-09-25T14:20:00+07:00"
}
```
`dispatch.assignmentChanged`
```json
{
  "orderId": "RDO-319",
  "sourceHubId": "HUB-03",
  "destinationHubId": "HUB-02",
  "status": "accepted",
  "updatedAt": "2026-09-25T15:00:00+07:00"
}
```
`dashboard.statisticsUpdated`
```json
{
  "scope": "network",
  "statistics": {
    "availableVehicles": 74,
    "openIncidents": 4,
    "availableChargingStations": 19
  },
  "updatedAt": "2026-09-25T15:10:00+07:00"
}
```
---
17. Socket room delivery rules
Event	Student	Hub Operator	System Operator	Maintenance
`vehicle.statusChanged`	Relevant public vehicles	Assigned hub	Network	Relevant task/resource only if needed
`hub.resourcesUpdated`	Relevant hubs	Assigned hub	All hubs	Relevant hub if needed
`reservation.created`	Own reservation	Assigned hub	Network	No
`reservation.cancelled`	Own reservation	Assigned hub	Network	No
`chargingStation.statusChanged`	Relevant hub	Assigned hub	Network	Relevant hub if needed
`incident.reported`	Own report	Assigned hub if permitted	Network	Relevant assigned task
`dispatch.assignmentChanged`	No	Relevant assigned hub	Network	No
`dashboard.statisticsUpdated`	No	Assigned hub dashboard	Network dashboard	No
The server decides delivery based on session role and scope. The client must never rely on hiding UI alone for authorization.
---
18. Common business errors
Recommended error codes:
```text
INVALID_CREDENTIALS
SESSION_INVALID
FORBIDDEN_ROLE
FORBIDDEN_HUB_SCOPE
RESOURCE_NOT_FOUND
VEHICLE_NOT_AVAILABLE
RESERVATION_NOT_FOUND
RESERVATION_INVALID_STATE
RESERVATION_CONFLICT
TRIP_INVALID_STATE
PARKING_NOT_AVAILABLE
CHARGING_STATION_NOT_AVAILABLE
CHARGING_REQUEST_CONFLICT
INCIDENT_NOT_FOUND
INCIDENT_INVALID_STATE
DISPATCH_INVALID_QUANTITY
DISPATCH_INVALID_STATE
MAINTENANCE_TASK_NOT_FOUND
MAINTENANCE_INVALID_STATE
SIMULATION_INVALID_CONFIGURATION
SIMULATION_INVALID_STATE
VALIDATION_ERROR
INTERNAL_ERROR
```
---
19. State transition rules
Vehicle reservation
```text
available
   |
   | reserve
   v
reserved
   |
   | pickup
   v
in_use
   |
   | return
   v
available
```
Cancellation:
```text
reserved -> available
```
A vehicle cannot be reserved when its status is not `available`.
Reservation
```text
pending -> confirmed -> picked_up -> completed
                    |
                    +-> cancelled
```
Invalid transitions should return `409 RESERVATION_INVALID_STATE`.
Charging request
```text
pending -> confirmed -> waiting -> charging -> completed
                    \                         
                     -> cancelled
```
A failed charging operation may transition to `failed`.
Incident
```text
reported -> triaged -> assigned -> in_progress -> resolved
```
An incident can be rejected from `reported` or `triaged` where the product flow requires it.
Maintenance task
```text
assigned -> accepted -> in_progress -> completed
                         |
                         -> blocked
```
---
20. Client implementation rule
The client should never assume that a successful button click means the operation succeeded.
Correct flow:
```text
User action
   ↓
API request
   ↓
Server validates role + state
   ↓
Server mutates RAM
   ↓
Server responds
   ↓
Server emits domain event
   ↓
All relevant clients update
```
Do not optimistically mutate shared business state unless the feature explicitly requires optimistic UI.
---
21. Figma-to-API mapping
UI	Primary API groups
UI-01 Login	`/auth`
UI-02 Register	Out of MVP scope
UI-03 Search Vehicle & Hub	`/vehicles`, `/hubs`
UI-04 Vehicle Detail & Reserve	`/vehicles`, `/reservations`
UI-05 My Reservations	`/reservations`
UI-06 Pickup	`/trips`, `/reservations`, `/vehicles`
UI-07 Active Trip & Return	`/trips`, `/vehicles`, `/hubs`
UI-08 Parking Reservation	`/parking`
UI-09 Charging Request	`/charging`
UI-10 Report Incident	`/incidents`
UI-11 Network Dashboard	`/dashboard`, `/hubs`, `/vehicles`, `/incidents`, `/dispatch`
UI-12 Hub & Resource Detail	`/hubs`, `/vehicles`, `/charging`, `/incidents`
UI-13 Vehicle Dispatch	`/dispatch-orders`, `/hubs`, `/vehicles`
UI-14 Incident Management	`/incidents`, `/maintenance`
UI-15 Charging Policy Config	`/charging/policies`
UI-16 What-if Simulation	`/simulations`
UI-17 Assigned Tasks	`/maintenance/tasks`
UI-18 Task Detail & Status Update	`/maintenance/tasks/:taskId`
---
22. Contract ownership
The API contract should be treated as a shared team interface.
When changing an endpoint:
Update this document first.
Update the server implementation.
Update the client API function.
Update affected pages/features.
Update Socket.IO event payloads if the change affects realtime data.
Do not silently change JSON field names or status values during implementation.