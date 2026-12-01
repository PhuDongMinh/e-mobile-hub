// CHANGED: Use React.lazy + Suspense code-splitting to reduce initial bundle size and browser RAM
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import StudentLayout from '../layouts/StudentLayout.jsx';
import OperatorLayout from '../layouts/OperatorLayout.jsx';
import MaintenanceLayout from '../layouts/MaintenanceLayout.jsx';
import HubOperatorLayout from '../layouts/HubOperatorLayout.jsx';

const UI01LoginPage = lazy(() => import('../pages/auth/UI01LoginPage.jsx'));
const UI01ForgotPasswordPage = lazy(() => import('../pages/auth/UI01ForgotPasswordPage.jsx'));
const UI02RegisterPage = lazy(() => import('../pages/auth/UI02RegisterPage.jsx'));
const UI03SearchVehicleHubPage = lazy(() => import('../pages/student/UI03SearchVehicleHubPage.jsx'));
const UI03HubDetailPage = lazy(() => import('../pages/student/UI03HubDetailPage.jsx'));
const UI03HubVehiclePage = lazy(() => import('../pages/student/UI03HubVehiclePage.jsx'));
const UI03HubParkingChargingPage = lazy(() => import('../pages/student/UI03HubParkingChargingPage.jsx'));
const UI04VehicleDetailReservePage = lazy(() => import('../pages/student/UI04VehicleDetailReservePage.jsx'));
const UI04ReservationHoldPage = lazy(() => import('../pages/student/UI04ReservationHoldPage.jsx'));
const UI05MyReservationsPage = lazy(() => import('../pages/student/UI05MyReservationsPage.jsx'));
const UI06PickupPage = lazy(() => import('../pages/student/UI06PickupPage.jsx'));
const UI07ActiveTripReturnPage = lazy(() => import('../pages/student/UI07ActiveTripReturnPage.jsx'));
const UI07ReturnVehiclePage = lazy(() => import('../pages/student/UI07ReturnVehiclePage.jsx'));
const UI07TripSummaryPage = lazy(() => import('../pages/student/UI07TripSummaryPage.jsx'));
const UI08ParkingReservationPage = lazy(() => import('../pages/student/UI08ParkingReservationPage.jsx'));
const UI08ParkingBookingPage = lazy(() => import('../pages/student/UI08ParkingBookingPage.jsx'));
const UI09ChargingRequestPage = lazy(() => import('../pages/student/UI09ChargingRequestPage.jsx'));
const UI09ChargingSessionPage = lazy(() => import('../pages/student/UI09ChargingSessionPage.jsx'));
const UI10ReportIncidentPage = lazy(() => import('../pages/student/UI10ReportIncidentPage.jsx'));
const UI10MyReportsPage = lazy(() => import('../pages/student/UI10MyReportsPage.jsx'));
const StudentNotificationsPage = lazy(() => import('../pages/student/StudentNotificationsPage.jsx'));
const StudentProfilePage = lazy(() => import('../pages/student/StudentProfilePage.jsx'));
const StudentResultPage = lazy(() => import('../pages/student/StudentResultPage.jsx'));
const UI11NetworkDashboardPage = lazy(() => import('../pages/system-operator/UI11NetworkDashboardPage.jsx'));
const UI12HubResourceDetailPage = lazy(() => import('../pages/system-operator/UI12HubResourceDetailPage.jsx'));
const UI13VehicleDispatchPage = lazy(() => import('../pages/system-operator/UI13VehicleDispatchPage.jsx'));
const UI14IncidentManagementPage = lazy(() => import('../pages/system-operator/UI14IncidentManagementPage.jsx'));
const UI15ChargingPolicyPage = lazy(() => import('../pages/system-operator/UI15ChargingPolicyPage.jsx'));
const UI16SimulationHomePage = lazy(() => import('../pages/system-operator/UI16SimulationHomePage.jsx'));
const UI16VehicleDemandSimulationPage = lazy(() => import('../pages/system-operator/UI16VehicleDemandSimulationPage.jsx'));
const UI16WhatIfSimulationPage = lazy(() => import('../pages/system-operator/UI16WhatIfSimulationPage.jsx'));
const SO08HubDemandAnalyticsPage = lazy(() => import('../pages/system-operator/SO08HubDemandAnalyticsPage.jsx'));
const SO07AuditLogPage = lazy(() => import('../pages/system-operator/SO07AuditLogPage.jsx'));
const UI12HubResourceDetailPageHub = lazy(() => import('../pages/hub-operator/UI12HubResourceDetailPage.jsx'));
const UI13VehicleDispatchPageHub = lazy(() => import('../pages/hub-operator/UI13VehicleDispatchPage.jsx'));
const UI15ChargingPolicyPageHub = lazy(() => import('../pages/hub-operator/UI15ChargingPolicyPage.jsx'));
const UI17AssignedTasksPage = lazy(() => import('../pages/maintenance/UI17AssignedTasksPage.jsx'));
const UI18TaskDetailPage = lazy(() => import('../pages/maintenance/UI18TaskDetailPage.jsx'));

function PageFallback() {
  return (
    <div className="flex h-full min-h-[240px] w-full items-center justify-center p-6 text-sm text-so-text-muted">
      Loading workspace…
    </div>
  );
}

export default function AppRouter() {
  return (
    <Suspense fallback={<PageFallback />}>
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
          <Route path="demand-analytics" element={<SO08HubDemandAnalyticsPage />} />
        </Route>

        <Route path="/hub" element={<HubOperatorLayout />}>
          <Route index element={<Navigate to="my-hub" replace />} />
          <Route path="my-hub" element={<UI12HubResourceDetailPageHub />} />
          <Route path="dispatch" element={<UI13VehicleDispatchPageHub />} />
          <Route path="charging" element={<UI15ChargingPolicyPageHub />} />
        </Route>

        <Route path="/maintenance" element={<MaintenanceLayout />}>
          <Route index element={<Navigate to="tasks" replace />} />
          <Route path="tasks" element={<UI17AssignedTasksPage />} />
          <Route path="tasks/:id" element={<UI18TaskDetailPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
