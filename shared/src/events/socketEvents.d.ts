export declare const SOCKET_EVENTS: {
  readonly CONNECTION: 'connection';
  readonly CONNECTED: 'connected';
  readonly VEHICLE_STATUS_CHANGED: 'vehicle.statusChanged';
  readonly HUB_RESOURCES_UPDATED: 'hub.resourcesUpdated';
  readonly RESERVATION_CREATED: 'reservation.created';
  readonly RESERVATION_CANCELLED: 'reservation.cancelled';
  // ADDED: Unified operational lifecycle events
  readonly TRIP_STARTED: 'trip.started';
  readonly TRIP_COMPLETED: 'trip.completed';
  readonly PARKING_UPDATED: 'parking.updated';
  readonly CHARGING_UPDATED: 'charging.updated';
  readonly CHARGING_STATION_STATUS_CHANGED: 'chargingStation.statusChanged';
  readonly CHARGING_FLEET_QUEUE_UPDATED: 'charging.fleetQueueUpdated';
  readonly CHARGING_FLEET_COMPLETED: 'charging.fleetCompleted';
  readonly CHARGING_BAY_FAULT_ALERT: 'charging.bayFaultAlert';
  readonly CHARGING_POLICY_UPDATED: 'charging.policyUpdated';
  readonly INCIDENT_REPORTED: 'incident.reported';
  readonly INCIDENT_UPDATED: 'incident.updated';
  readonly MAINTENANCE_TASK_UPDATED: 'maintenance.taskUpdated';
  readonly DISPATCH_ASSIGNMENT_CHANGED: 'dispatch.assignmentChanged';
  readonly DASHBOARD_STATISTICS_UPDATED: 'dashboard.statisticsUpdated';
  // ADDED: Broadcast accelerated simulation clock updates to connected clients
  readonly CLOCK_UPDATED: 'system.clockUpdated';
};

export default SOCKET_EVENTS;
