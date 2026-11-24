import { Navigate, Route, Routes } from 'react-router-dom';
import StudentLayout from '../layouts/StudentLayout.jsx';
import OperatorLayout from '../layouts/OperatorLayout.jsx';
import MaintenanceLayout from '../layouts/MaintenanceLayout.jsx';
import HubOperatorLayout from '../layouts/HubOperatorLayout.jsx';
import UI01LoginPage from '../pages/auth/UI01LoginPage.jsx';
import UI01ForgotPasswordPage from '../pages/auth/UI01ForgotPasswordPage.jsx';
import UI02RegisterPage from '../pages/auth/UI02RegisterPage.jsx';
import UI03SearchVehicleHubPage from '../pages/student/UI03SearchVehicleHubPage.jsx';
import UI03HubDetailPage from '../pages/student/UI03HubDetailPage.jsx';
import UI03HubVehiclePage from '../pages/student/UI03HubVehiclePage.jsx';
import UI03HubParkingChargingPage from '../pages/student/UI03HubParkingChargingPage.jsx';
import UI04VehicleDetailReservePage from '../pages/student/UI04VehicleDetailReservePage.jsx';
import UI04ReservationHoldPage from '../pages/student/UI04ReservationHoldPage.jsx';
import UI05MyReservationsPage from '../pages/student/UI05MyReservationsPage.jsx';
import UI06PickupPage from '../pages/student/UI06PickupPage.jsx';
import UI07ActiveTripReturnPage from '../pages/student/UI07ActiveTripReturnPage.jsx';
import UI07ReturnVehiclePage from '../pages/student/UI07ReturnVehiclePage.jsx';
import UI07TripSummaryPage from '../pages/student/UI07TripSummaryPage.jsx';
import UI08ParkingReservationPage from '../pages/student/UI08ParkingReservationPage.jsx';
import UI08ParkingBookingPage from '../pages/student/UI08ParkingBookingPage.jsx';
import UI09ChargingRequestPage from '../pages/student/UI09ChargingRequestPage.jsx';
import UI09ChargingSessionPage from '../pages/student/UI09ChargingSessionPage.jsx';
import UI10ReportIncidentPage from '../pages/student/UI10ReportIncidentPage.jsx';
import UI10MyReportsPage from '../pages/student/UI10MyReportsPage.jsx';
import StudentNotificationsPage from '../pages/student/StudentNotificationsPage.jsx';
import StudentProfilePage from '../pages/student/StudentProfilePage.jsx';
import StudentResultPage from '../pages/student/StudentResultPage.jsx';
import UI11NetworkDashboardPage from '../pages/system-operator/UI11NetworkDashboardPage.jsx';
import UI12HubResourceDetailPage from '../pages/system-operator/UI12HubResourceDetailPage.jsx';
import UI13VehicleDispatchPage from '../pages/system-operator/UI13VehicleDispatchPage.jsx';
import UI14IncidentManagementPage from '../pages/system-operator/UI14IncidentManagementPage.jsx';
import UI15ChargingPolicyPage from '../pages/system-operator/UI15ChargingPolicyPage.jsx';
import UI16SimulationHomePage from '../pages/system-operator/UI16SimulationHomePage.jsx';
import UI16VehicleDemandSimulationPage from '../pages/system-operator/UI16VehicleDemandSimulationPage.jsx';
import UI16WhatIfSimulationPage from '../pages/system-operator/UI16WhatIfSimulationPage.jsx';
import SO07AuditLogPage from '../pages/system-operator/SO07AuditLogPage.jsx';
import UI12HubResourceDetailPageHub from '../pages/hub-operator/UI12HubResourceDetailPage.jsx';
import UI13VehicleDispatchPageHub from '../pages/hub-operator/UI13VehicleDispatchPage.jsx';
import UI17AssignedTasksPage from '../pages/maintenance/UI17AssignedTasksPage.jsx';
import UI18TaskDetailPage from '../pages/maintenance/UI18TaskDetailPage.jsx';

export default function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<UI01LoginPage />} />
      <Route path="/forgot-password" element={<UI01ForgotPasswordPage />} />
      <Route path="/register" element={<UI02RegisterPage />} />
      <Route path="/" element={<Navigate to="/login" replace />} />

      <Route path="/student" element={<StudentLayout />}>
        <Route path="search" element={<UI03SearchVehicleHubPage />} />
        <Route path="hub/:id/vehicle" element={<UI03HubVehiclePage />} />
        <Route path="hub/:id/parking-charging" element={<UI03HubParkingChargingPage />} />
        <Route path="hub/:id" element={<UI03HubDetailPage />} />
        <Route path="vehicle/:id" element={<UI04VehicleDetailReservePage />} />
        <Route path="reservations" element={<UI05MyReservationsPage />} />
        <Route path="reservations/active" element={<UI04ReservationHoldPage />} />
        <Route path="pickup" element={<UI06PickupPage />} />
        <Route path="trip" element={<UI07ActiveTripReturnPage />} />
        <Route path="trip/return" element={<UI07ReturnVehiclePage />} />
        <Route path="trip/:id" element={<UI07TripSummaryPage />} />
        <Route path="trip/:id/summary" element={<UI07TripSummaryPage summary />} />
        <Route path="parking" element={<UI08ParkingReservationPage />} />
        <Route path="parking/:code" element={<UI08ParkingBookingPage />} />
        <Route path="charging" element={<UI09ChargingRequestPage />} />
        <Route path="charging/:id" element={<UI09ChargingSessionPage />} />
        <Route path="incidents" element={<UI10ReportIncidentPage />} />
        <Route path="incidents/reports" element={<UI10MyReportsPage />} />
        <Route path="notifications" element={<StudentNotificationsPage />} />
        <Route path="profile" element={<StudentProfilePage />} />
        <Route path="result" element={<StudentResultPage />} />
      </Route>

      <Route path="/system" element={<OperatorLayout />}>
        <Route path="network" element={<UI11NetworkDashboardPage />} />
        <Route path="hubs" element={<UI12HubResourceDetailPage />} />
        <Route path="hub/:id" element={<UI12HubResourceDetailPage />} />
        <Route path="audit" element={<SO07AuditLogPage />} />
        <Route path="dispatch" element={<UI13VehicleDispatchPage />} />
        <Route path="incidents" element={<UI14IncidentManagementPage />} />
        <Route path="charging-policy" element={<UI15ChargingPolicyPage />} />
        <Route path="simulation" element={<UI16SimulationHomePage />} />
        <Route path="simulation/parking-charging" element={<UI16WhatIfSimulationPage />} />
        <Route path="simulation/vehicle-demand" element={<UI16VehicleDemandSimulationPage />} />
      </Route>

      <Route path="/hub" element={<HubOperatorLayout />}>
        <Route index element={<Navigate to="my-hub" replace />} />
        <Route path="my-hub" element={<UI12HubResourceDetailPageHub />} />
        <Route path="dispatch" element={<UI13VehicleDispatchPageHub />} />
      </Route>

      <Route path="/maintenance" element={<MaintenanceLayout />}>
        <Route index element={<Navigate to="tasks" replace />} />
        <Route path="tasks" element={<UI17AssignedTasksPage />} />
        <Route path="tasks/:id" element={<UI18TaskDetailPage />} />
      </Route>
    </Routes>
  );
}
