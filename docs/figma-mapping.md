# Figma Mapping

The project keeps the Figma screen IDs as stable domain identifiers. These map to the screen entry points in the React application.

| Screen ID | React page | Role |
| --- | --- | --- |
| UI-01 | `UI01LoginPage` | All |
| UI-02 | `UI02RegisterPage` | All |
| UI-03 | `UI03SearchVehicleHubPage` | Student |
| UI-04 | `UI04VehicleDetailReservePage` | Student |
| UI-05 | `UI05MyReservationsPage` | Student |
| UI-06 | `UI06PickupPage` | Student |
| UI-07 | `UI07ActiveTripReturnPage` | Student |
| UI-08 | `UI08ParkingReservationPage` | Student |
| UI-09 | `UI09ChargingRequestPage` | Student |
| UI-10 | `UI10ReportIncidentPage` | Student |
| UI-11 | `UI11NetworkDashboardPage` | System Operator |
| UI-12 | `UI12HubResourceDetailPage` | System Operator / Hub Operator |
| UI-13 | `UI13VehicleDispatchPage` | System Operator / Hub Operator |
| UI-14 | `UI14IncidentManagementPage` | System Operator |
| UI-15 | `UI15ChargingPolicyPage` | System Operator |
| UI-16 | `UI16WhatIfSimulationPage` | System Operator |
| UI-17 | `UI17AssignedTasksPage` | Maintenance |
| UI-18 | `UI18TaskDetailPage` | Maintenance |

The initial implementation keeps these as placeholder pages. Figma states like loading, invalid input, empty, and failed conditions are represented as component state instead of separate route-level screens.

## Student Portal Screens (UI-01 → UI-10)

### UI-01 · Login (`UC-01`)
![UI-01 Login](screen/UI01LoginPage.png)

### UI-02 · Register (`UC-01`)
![UI-02 Register](screen/UI02RegisterPage.png)

### UI-03 · Search Vehicle Hub (`UC-02, UC-09`)
![UI-03 Search Hub](screen/UI03SearchVehicleHubPage.png)

### UI-04 · Vehicle Detail & Reserve (`UC-02, UC-03`)
![UI-04 Vehicle Detail](screen/UI04VehicleDetailReservePage.png)

### UI-05 · My Reservations
![UI-05 My Reservations](screen/UI05MyReservationsPage.png)

### UI-06 · Pick Up Vehicle (`UC-04`)
![UI-06 Pick Up](screen/UI06PickupPage.png)

### UI-07 · Active Trip & Return (`UC-05`)
![UI-07 Trip Return](screen/UI07ActiveTripReturnPage.png)

### UI-08 · Parking Reservation (`UC-06`)
![UI-08 Parking Reservation](screen/UI08ParkingReservationPage.png)

### UI-09 · Request Charging (`UC-07`)
![UI-09 Request Charging](screen/UI09ChargingRequestPage.png)

### UI-10 · Report Incident (`UC-08`)
![UI-10 Report Incident](screen/UI10ReportIncidentPage.png)

## System Operator Screens (UI-11 → UI-16)

Figma source: **system operator 2 (Copy)** — page "SO Screens v2"

### UI-11 · Network Dashboard (`UC-10`)
![UI-11 Network Dashboard](screen/UI11NetworkDashboardPage.png)

### UI-12 · Hubs & Resources (`UC-09`)
![UI-12 Hub Resource Detail](screen/UI12HubResourceDetailPage.png)

### UI-13 · Vehicle Dispatch / Redistribution (`UC-11`)
![UI-13 Vehicle Dispatch](screen/UI13VehicleDispatchPage.png)

### UI-14 · Incident Management (`UC-12`)
![UI-14 Incident Management](screen/UI14IncidentManagementPage.png)

### UI-15 · Charging Policy / Smart Charging Edit (`UC-13`)
![UI-15 Charging Policy](screen/UI15ChargingPolicyPage.png)

### UI-16 · What If Simulation (`UC-14`)
![UI-16 What If Simulation](screen/UI16WhatIfSimulationPage.png)

## Hub Operator Screens (UI-17 → UI-18)

### UI-17 · Assigned Tasks (`HO-02 · Orders`)
![UI-17 Assigned Tasks](screen/UI17AssignedTasksPage.png)

### UI-18 · Task Detail (`HO-02F · Completed as partial`)
![UI-18 Task Detail](screen/UI18TaskDetailPage.png)
