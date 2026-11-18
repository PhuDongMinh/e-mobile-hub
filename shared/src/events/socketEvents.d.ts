export declare const SOCKET_EVENTS: {
  readonly CONNECTION: 'connection';
  readonly CONNECTED: 'connected';
  readonly VEHICLE_STATUS_CHANGED: 'vehicle.statusChanged';
  readonly HUB_RESOURCES_UPDATED: 'hub.resourcesUpdated';
  readonly RESERVATION_CREATED: 'reservation.created';
  readonly RESERVATION_CANCELLED: 'reservation.cancelled';
  readonly CHARGING_STATION_STATUS_CHANGED: 'chargingStation.statusChanged';
  readonly CHARGING_FLEET_QUEUE_UPDATED: 'charging.fleetQueueUpdated';
  readonly CHARGING_FLEET_COMPLETED: 'charging.fleetCompleted';
  readonly CHARGING_BAY_FAULT_ALERT: 'charging.bayFaultAlert';
  readonly INCIDENT_REPORTED: 'incident.reported';
  readonly DISPATCH_ASSIGNMENT_CHANGED: 'dispatch.assignmentChanged';
  readonly DASHBOARD_STATISTICS_UPDATED: 'dashboard.statisticsUpdated';
};

export default SOCKET_EVENTS;
