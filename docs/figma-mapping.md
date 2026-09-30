# Figma Mapping

The project keeps the Figma screen IDs as stable domain identifiers. These map to the screen entry points in the React application.

| Screen ID | React page | Role |
| --- | --- | --- |
| UI-01 | `LoginPage` | All |
| UI-02 | `RegisterPage` | All |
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

## System Operator Screens (UI-11 → UI-14)

Figma source: **system operator 2 (Copy)** — page "SO Screens v2"

### UI-11 · Network Dashboard (`SO-01E · Network overview`)
![UI-11 Network Dashboard](screen/UI11NetworkDashboardPage.png)

### UI-12 · Hubs & Resources (`SO-02F · HUB-09 created as draft`)
![UI-12 Hub Resource Detail](screen/UI12HubResourceDetailPage.png)

### UI-13 · Vehicle Dispatch / Redistribution (`SO-04M2 · New order`)
![UI-13 Vehicle Dispatch](screen/UI13VehicleDispatchPage.png)

### UI-14 · Smart Charging Policy (`SO-05 · Smart charging policies`)
![UI-14 Incident Management](screen/UI14IncidentManagementPage.png)
