export { createHub } from "./hub.js";
export { createVehicleType } from "./vehicle-type.js";
export { createVehicle, vehicleActivity } from "./vehicle.js";
export { createParkingSpace, parkingSpaceActivity } from "./parking-space.js";
export { createChargingPoint, chargingPointActivity } from "./charging-point.js";
export { createConnector, connectorActivity, unplug } from "./connector.js";

/**
 * Toàn bộ thế giới đang mô phỏng.
 * @typedef {Object} World
 * @property {import("./hub.js").Hub[]} hubs
 * @property {import("./vehicle-type.js").VehicleType[]} vehicleTypes
 * @property {import("./vehicle.js").Vehicle[]} vehicles
 * @property {import("./parking-space.js").ParkingSpace[]} parkingSpaces
 * @property {import("./charging-point.js").ChargingPoint[]} chargingPoints
 * @property {import("./connector.js").Connector[]} connectors
 */
