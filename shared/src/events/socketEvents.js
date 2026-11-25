export const SOCKET_EVENTS = {
  CONNECTION: 'connection',
  CONNECTED: 'connected',
  VEHICLE_STATUS_CHANGED: 'vehicle.statusChanged',
  HUB_RESOURCES_UPDATED: 'hub.resourcesUpdated',
  RESERVATION_CREATED: 'reservation.created',
  RESERVATION_CANCELLED: 'reservation.cancelled',
  // ADDED: Unified operational lifecycle events for real-time dashboard sync
  TRIP_STARTED: 'trip.started',
  TRIP_COMPLETED: 'trip.completed',
  PARKING_UPDATED: 'parking.updated',
  CHARGING_UPDATED: 'charging.updated',
  CHARGING_STATION_STATUS_CHANGED: 'chargingStation.statusChanged',
  CHARGING_FLEET_QUEUE_UPDATED: 'charging.fleetQueueUpdated',
  CHARGING_FLEET_COMPLETED: 'charging.fleetCompleted',
  CHARGING_BAY_FAULT_ALERT: 'charging.bayFaultAlert',
  CHARGING_POLICY_UPDATED: 'charging.policyUpdated',
  INCIDENT_REPORTED: 'incident.reported',
  INCIDENT_UPDATED: 'incident.updated',
  MAINTENANCE_TASK_UPDATED: 'maintenance.taskUpdated',
  DISPATCH_ASSIGNMENT_CHANGED: 'dispatch.assignmentChanged',
  DASHBOARD_STATISTICS_UPDATED: 'dashboard.statisticsUpdated',
  // ADDED: Broadcast accelerated simulation clock updates to connected clients
  CLOCK_UPDATED: 'system.clockUpdated',
};

export default SOCKET_EVENTS;
