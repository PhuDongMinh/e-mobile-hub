import { vehicleActivity, connectorActivity, chargingPointActivity, parkingSpaceActivity } from "../../core/model/index.js";

const VEHICLE_STATUS = {
  RETIRED: "INACTIVE",
  FAULT: "MAINTENANCE",
  CHARGING: "CHARGING",
  RIDING: "IN_USE",
  RELOCATING: "RELOCATING",
  PARKED: "AVAILABLE",
};

const CONNECTOR_STATUS = {
  FAULT: "FAULTED",
  CHARGING: "CHARGING",
  PLUGGED: "OCCUPIED",
  FREE: "AVAILABLE",
};

const CHARGING_POINT_STATUS = {
  OFFLINE: "OFFLINE",
  FAULT: "FAULTED",
  OK: "OPERATIONAL",
};

const PARKING_SPACE_STATUS = {
  FAULT: "MAINTENANCE",
  OCCUPIED: "OCCUPIED",
  FREE: "AVAILABLE",
};

export const vehicleStatus = (vehicle) => VEHICLE_STATUS[vehicleActivity(vehicle)];
export const connectorStatus = (connector) => CONNECTOR_STATUS[connectorActivity(connector)];
export const chargingPointStatus = (point) => CHARGING_POINT_STATUS[chargingPointActivity(point)];
export const parkingSpaceStatus = (space) => PARKING_SPACE_STATUS[parkingSpaceActivity(space)];
