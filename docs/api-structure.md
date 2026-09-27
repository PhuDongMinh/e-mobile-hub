E-Mobile Hub API Structure
Status: MVP design  
Version: 1.0  
Stack: React + Express + Socket.IO  
Persistence: In-memory state only; seed data loaded at server startup  
Repository style: Monorepo with domain-based client/server architecture
---
1. Purpose
This document defines how the E-Mobile Hub backend API is organized. It separates:
REST API for request/response operations.
Socket.IO for realtime state changes.
Domain modules for business logic.
In-memory repositories for runtime state.
Role-based authorization and hub scoping.
The API is designed around business domains rather than Figma screens. A single UI screen may consume multiple domains, while the same domain can be reused by multiple roles.
---
2. High-level architecture
```text
React Client
    |
    +-------------------- REST --------------------+
    |                                               |
    |                                        Express API
    |                                               |
    |                                      Route -> Controller
    |                                               |
    |                                           Service
    |                                               |
    |                                         Repository
    |                                               |
    |                                         RAM State
    |
    +------------------ Socket.IO -----------------+
                         |
                   Domain Events
                         |
                Connected Clients
```
The server has one shared in-memory state for the whole running process. All simultaneously connected clients read and mutate the same state.
---
3. API base URL
Development:
```text
http://localhost:3000/api
```
Socket.IO endpoint:
```text
http://localhost:3000
```
The actual port can be configured by environment variable.
---
4. REST conventions
4.1 URL style
Use plural resource names:
```text
/api/vehicles
/api/hubs
/api/reservations
/api/charging-requests
/api/incidents
/api/dispatch-orders
/api/maintenance-tasks
/api/simulations
```
Nested resources should only be used where the relationship is meaningful:
```text
/api/hubs/:hubId/resources
/api/hubs/:hubId/vehicles
/api/maintenance-tasks/:taskId/status
```
Avoid screen-derived URLs such as:
```text
/api/ui12
/api/student/search-screen
```
4.2 HTTP methods
Method	Purpose
`GET`	Read resources
`POST`	Create an operation/resource
`PATCH`	Partially update state
`DELETE`	Remove/cancel where appropriate
Most state transitions are represented by `POST` or `PATCH`, depending on whether the action is a command or a partial resource update.
4.3 JSON
All request and response bodies use JSON:
```http
Content-Type: application/json
```
4.4 IDs
IDs are strings and are globally unique within their resource type.
Examples:
```text
STU-001
HUB-01
VEH-001
RES-001
INC-2041
RDO-318
TASK-001
SIM-0143
```
---
5. Authentication and authorization
The MVP does not implement real account registration, email verification, password recovery, OAuth, or production-grade security.
There are four predefined demo accounts:
```text
student
system\_operator
hub\_operator
maintenance
```
A successful login creates an in-memory demo session. The client sends the session identifier with subsequent API requests.
Recommended header:
```http
Authorization: Bearer <demo-session-token>
```
The server resolves the session to:
```json
{
  "userId": "STU-001",
  "role": "student",
  "hubId": null
}
```
For a Hub Operator:
```json
{
  "userId": "HOP-001",
  "role": "hub\_operator",
  "hubId": "HUB-03"
}
```
Role authorization belongs in middleware, not in individual controllers.
---
6. Roles and scope
Role	Scope
`student`	Own reservations, trips, parking bookings, charging requests, incidents
`system\_operator`	Entire network
`hub\_operator`	Assigned hub only
`maintenance`	Assigned maintenance tasks
Hub Operator endpoints must enforce `hubId` scope on the server. A Hub Operator must never gain access to another hub by changing a URL parameter.
Maintenance Team access is task-scoped. A maintenance user should only update tasks assigned to that team/account.
---
7. Module layout
Server modules follow the same pattern:
```text
modules/<domain>/
├── <domain>.routes.js
├── <domain>.controller.js
├── <domain>.service.js
└── <domain>.repository.js
```
Responsibility
`routes`: HTTP method/path and middleware wiring.
`controller`: translate HTTP input into service calls and send HTTP responses.
`service`: business rules and state transitions.
`repository`: read/write runtime state.
`state/memory`: actual mutable arrays/maps.
`seed`: initial demo data.
Controllers should not directly mutate RAM stores.
---
8. REST endpoint groups
8.1 Authentication
```text
POST   /api/auth/login
GET    /api/auth/me
POST   /api/auth/logout
```
`register`, `verify-email`, `forgot-password`, and password reset endpoints are out of MVP scope.
8.2 Vehicles
```text
GET    /api/vehicles
GET    /api/vehicles/:vehicleId
GET    /api/vehicles/:vehicleId/status
PATCH  /api/vehicles/:vehicleId/status
```
Filtering examples:
```text
GET /api/vehicles?hubId=HUB-01\&status=available\&type=e-bike
```
Only authorized operator flows should be allowed to mutate vehicle status.
8.3 Hubs and resources
```text
GET    /api/hubs
GET    /api/hubs/:hubId
GET    /api/hubs/:hubId/resources
GET    /api/hubs/:hubId/vehicles
GET    /api/hubs/:hubId/charging-stations
```
System Operator sees the full network. Hub Operator access is restricted to the assigned hub.
8.4 Reservations
```text
GET    /api/reservations
GET    /api/reservations/:reservationId
POST   /api/reservations
PATCH  /api/reservations/:reservationId/cancel
```
Examples:
```text
GET /api/reservations?mine=true
GET /api/reservations?hubId=HUB-03\&status=active
```
8.5 Trips
```text
GET    /api/trips/:tripId
POST   /api/trips/:tripId/pickup
POST   /api/trips/:tripId/return
```
Pickup and return are explicit commands because they cause domain state transitions and realtime events.
8.6 Parking
```text
GET    /api/parking/availability
POST   /api/parking/reservations
GET    /api/parking/reservations/:reservationId
PATCH  /api/parking/reservations/:reservationId/cancel
```
8.7 Charging
```text
GET    /api/charging/stations
GET    /api/charging/stations/:stationId
GET    /api/charging/availability
GET    /api/charging/requests
POST   /api/charging/requests
GET    /api/charging/requests/:requestId
PATCH  /api/charging/requests/:requestId/cancel
```
System Operator policy endpoints:
```text
GET    /api/charging/policies
POST   /api/charging/policies
PATCH  /api/charging/policies/:policyId
POST   /api/charging/policies/:policyId/activate
```
8.8 Incidents
Student reporting:
```text
POST   /api/incidents
GET    /api/incidents/:incidentId
```
System Operator management:
```text
GET    /api/incidents
PATCH  /api/incidents/:incidentId/classification
POST   /api/incidents/:incidentId/dispatch
PATCH  /api/incidents/:incidentId/resolve
```
8.9 Dispatch
```text
GET    /api/dispatch-orders
GET    /api/dispatch-orders/:orderId
POST   /api/dispatch-orders
POST   /api/dispatch-orders/:orderId/accept
POST   /api/dispatch-orders/:orderId/reject
POST   /api/dispatch-orders/:orderId/complete
PATCH  /api/dispatch-orders/:orderId/cancel
```
System Operator can create network-wide orders. Hub Operator can act only on orders relevant to their hub.
8.10 Maintenance
```text
GET    /api/maintenance/tasks
GET    /api/maintenance/tasks/:taskId
PATCH  /api/maintenance/tasks/:taskId/status
POST   /api/maintenance/tasks/:taskId/start
POST   /api/maintenance/tasks/:taskId/complete
```
Maintenance users should receive only their assigned tasks through the query layer.
8.11 Simulation
```text
GET    /api/simulations
POST   /api/simulations
GET    /api/simulations/:simulationId
PATCH  /api/simulations/:simulationId
POST   /api/simulations/:simulationId/generate
POST   /api/simulations/:simulationId/run
POST   /api/simulations/:simulationId/pause
POST   /api/simulations/:simulationId/stop
GET    /api/simulations/:simulationId/results
```
Simulation state is independent from live operational state unless explicitly designed otherwise. Running a what-if simulation must not mutate production/demo operational state.
8.12 Dashboard
```text
GET    /api/dashboard/network
GET    /api/dashboard/hubs/:hubId
```
Dashboard data should be calculated from current domain state rather than stored as a second copy of the truth.
---
9. Domain event model
REST commands can produce Socket.IO domain events.
```text
Reservation Service
        |
        +--> reservation.created
        +--> reservation.cancelled

Vehicle Service
        |
        +--> vehicle.statusChanged

Hub Service
        |
        +--> hub.resourcesUpdated

Charging Service
        |
        +--> chargingStation.statusChanged

Incident Service
        |
        +--> incident.reported

Dispatch Service
        |
        +--> dispatch.assignmentChanged

Dashboard Service
        |
        +--> dashboard.statisticsUpdated
```
The event publisher should live outside controllers. Business services publish events after a successful state change.
---
10. Socket.IO rooms
Use rooms to avoid broadcasting every event to every client.
Suggested rooms:
```text
user:<userId>
role:student
role:system\_operator
role:hub\_operator
role:maintenance
hub:<hubId>
network:operators
```
Examples:
```text
hub:HUB-03
network:operators
user:HOP-001
```
A Hub Operator can join only their own hub room.
A System Operator can join `network:operators` and the relevant hub rooms.
Students generally receive user-specific events plus public resource updates required by the UI.
---
11. REST and Socket.IO responsibilities
Use REST for:
Initial page load.
Querying lists and details.
Commands initiated by user actions.
One-off mutations.
Use Socket.IO for:
State changes that other connected clients need to see immediately.
Dashboard updates.
Cross-role notifications.
Live resource availability.
Do not use Socket.IO as a replacement for every REST query.
Recommended pattern:
```text
Page opens
  -> GET initial state
  -> subscribe to relevant socket events
  -> apply incoming events to client state
```
---
12. Error handling
All REST errors use a consistent envelope:
```json
{
  "success": false,
  "error": {
    "code": "RESERVATION\_NOT\_AVAILABLE",
    "message": "Vehicle VEH-001 is no longer available.",
    "details": null
  }
}
```
Success responses use:
```json
{
  "success": true,
  "data": {}
}
```
List endpoints may also include:
```json
{
  "success": true,
  "data": \[],
  "meta": {
    "total": 12
  }
}
```
---
13. Status codes
Status	Usage
`200`	Successful read/update/action
`201`	Successful creation
`204`	Successful operation with no body
`400`	Invalid request or state transition
`401`	Missing/invalid session
`403`	Role/scope violation
`404`	Resource not found
`409`	State conflict, such as already reserved
`422`	Valid JSON but failed business validation
`500`	Unexpected server error
---
14. API versioning
The MVP does not need multiple API versions. The API is versioned by a single prefix if needed:
```text
/api
```
Do not introduce `/api/v1` until there is a real backward-compatibility requirement.
---
15. Mapping to repository modules
API group	Client feature	Server module	Runtime store
Auth	`auth`	`auth`	`users.store.js`
Vehicles	`vehicles`	`vehicles`	`vehicles.store.js`
Hubs	`hubs`	`hubs`	`hubs.store.js`
Reservations	`reservations`	`reservations`	`reservations.store.js`
Trips	`trips`	`trips`	`trips.store.js`
Parking	`parking`	`parking`	`parking.store.js`
Charging	`charging`	`charging`	`charging.store.js`
Incidents	`incidents`	`incidents`	`incidents.store.js`
Dispatch	`dispatch`	`dispatch`	`dispatch.store.js`
Maintenance	`maintenance`	`maintenance`	`maintenance.store.js`
Simulation	`simulation`	`simulation`	`simulations.store.js`
Dashboard	`dashboard`	`dashboard`	Derived from other stores
---
16. Design constraints
No database is used in the MVP.
No production authentication is implemented.
All connected clients share the same server-side RAM state.
Role checks and hub scope checks happen on the server.
Domain services own business rules and state transitions.
Controllers do not directly modify runtime stores.
Socket events represent business/domain changes, not UI screen names.
Simulation does not mutate live operational state.
Initial data is deterministic enough for the team demo.
The architecture should allow replacing repositories with PostgreSQL later without rewriting the API controllers and client contracts.