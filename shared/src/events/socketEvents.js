export const SOCKET_EVENTS = {
  CONNECTION: 'connection',
  CONNECTED: 'connected',
  VEHICLE_STATUS_CHANGED: 'vehicle.statusChanged',
  HUB_RESOURCES_UPDATED: 'hub.resourcesUpdated',
  RESERVATION_CREATED: 'reservation.created',
  RESERVATION_CANCELLED: 'reservation.cancelled',
  CHARGING_STATION_STATUS_CHANGED: 'chargingStation.statusChanged',
  INCIDENT_REPORTED: 'incident.reported',
  DISPATCH_ASSIGNMENT_CHANGED: 'dispatch.assignmentChanged',
  DASHBOARD_STATISTICS_UPDATED: 'dashboard.statisticsUpdated',
};

export default SOCKET_EVENTS;
