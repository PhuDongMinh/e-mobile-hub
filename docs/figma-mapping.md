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
