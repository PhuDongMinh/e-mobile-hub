import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import StudentLayout from '../layouts/StudentLayout.jsx';
import OperatorLayout from '../layouts/OperatorLayout.jsx';
import MaintenanceLayout from '../layouts/MaintenanceLayout.jsx';
import LoginPage from '../pages/auth/UI01LoginPage.js';
import RegisterPage from '../pages/auth/UI02RegisterPage.js';
import { ProtectedRoute, PublicOnlyRoute } from './guards/index.js';

// Student Pages
import UI03SearchVehicleHubPage from '../pages/student/UI03SearchVehicleHubPage.jsx';
import UI03HubDetailPage from '../pages/student/UI03HubDetailPage.jsx';
import UI04VehicleDetailReservePage from '../pages/student/UI04VehicleDetailReservePage.jsx';
import UI04ReservationHoldPage from '../pages/student/UI04ReservationHoldPage.jsx';
import UI05MyReservationsPage from '../pages/student/UI05MyReservationsPage.jsx';
import UI06PickupPage from '../pages/student/UI06PickupPage.jsx';
import UI07ActiveTripReturnPage from '../pages/student/UI07ActiveTripReturnPage.jsx';
import UI08ParkingReservationPage from '../pages/student/UI08ParkingReservationPage.jsx';
import UI09ChargingRequestPage from '../pages/student/UI09ChargingRequestPage.jsx';
import UI10ReportIncidentPage from '../pages/student/UI10ReportIncidentPage.jsx';

// System Operator Pages
import UI11NetworkDashboardPage from '../pages/system-operator/UI11NetworkDashboardPage.jsx';
import UI12HubResourceDetailPage from '../pages/system-operator/UI12HubResourceDetailPage.jsx';
import UI13VehicleDispatchPage from '../pages/system-operator/UI13VehicleDispatchPage.jsx';
import UI14IncidentManagementPage from '../pages/system-operator/UI14IncidentManagementPage.jsx';
import UI15ChargingPolicyPage from '../pages/system-operator/UI15ChargingPolicyPage.jsx';
import UI16WhatIfSimulationPage from '../pages/system-operator/UI16WhatIfSimulationPage.jsx';

// Hub Operator Pages
import UI12HubResourceDetailPageHub from '../pages/hub-operator/UI12HubResourceDetailPage.jsx';
import UI13VehicleDispatchPageHub from '../pages/hub-operator/UI13VehicleDispatchPage.jsx';

// Maintenance Pages
import UI17AssignedTasksPage from '../pages/maintenance/UI17AssignedTasksPage.jsx';
import UI18TaskDetailPage from '../pages/maintenance/UI18TaskDetailPage.jsx';

export default function AppRouter(): React.ReactElement {
  return (
    <Routes>
      {/* Public-only routes: Logged-in users are redirected to their dashboard */}
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnlyRoute>
            <RegisterPage />
          </PublicOnlyRoute>
        }
      />
      <Route path="/" element={<Navigate to="/login" replace />} />

      {/* Protected Student Portal */}
      <Route
        path="/student"
        element={
          <ProtectedRoute allowedRoles={['STUDENT']}>
            <StudentLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="search" replace />} />
        <Route path="search" element={<UI03SearchVehicleHubPage />} />
        <Route path="hub/:id" element={<UI03HubDetailPage />} />
        <Route path="vehicle/:id" element={<UI04VehicleDetailReservePage />} />
        <Route path="reservations" element={<UI05MyReservationsPage />} />
        <Route path="reservations/active" element={<UI04ReservationHoldPage />} />
        <Route path="pickup" element={<UI06PickupPage />} />
        <Route path="trip" element={<UI07ActiveTripReturnPage />} />
        <Route path="parking" element={<UI08ParkingReservationPage />} />
        <Route path="charging" element={<UI09ChargingRequestPage />} />
        <Route path="incidents" element={<UI10ReportIncidentPage />} />
      </Route>

      {/* Protected System Operator Portal */}
      <Route
        path="/system"
        element={
          <ProtectedRoute allowedRoles={['SYSTEM_OPERATOR']}>
            <OperatorLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="network" replace />} />
        <Route path="network" element={<UI11NetworkDashboardPage />} />
        <Route path="hub/:id" element={<UI12HubResourceDetailPage />} />
        <Route path="dispatch" element={<UI13VehicleDispatchPage />} />
        <Route path="incidents" element={<UI14IncidentManagementPage />} />
        <Route path="charging-policy" element={<UI15ChargingPolicyPage />} />
        <Route path="simulation" element={<UI16WhatIfSimulationPage />} />
      </Route>

      {/* Protected Hub Operator Portal */}
      <Route
        path="/hub"
        element={
          <ProtectedRoute allowedRoles={['HUB_OPERATOR', 'SYSTEM_OPERATOR']}>
            <OperatorLayout />
          </ProtectedRoute>
        }
      >
        <Route path="hub/:id" element={<UI12HubResourceDetailPageHub />} />
        <Route path="dispatch" element={<UI13VehicleDispatchPageHub />} />
      </Route>

      {/* Protected Maintenance Portal */}
      <Route
        path="/maintenance"
        element={
          <ProtectedRoute allowedRoles={['MAINTENANCE_STAFF']}>
            <MaintenanceLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="tasks" replace />} />
        <Route path="tasks" element={<UI17AssignedTasksPage />} />
        <Route path="tasks/:id" element={<UI18TaskDetailPage />} />
      </Route>

      {/* Catch-all route */}
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
