export const KNOWN_HUBS = [
  { code: "HUB_HCMUT", location: { lat: 10.7721, lng: 106.6592 } },
  { code: "HUB_KTX_A", location: { lat: 10.879, lng: 106.806 } },
  { code: "HUB_METRO_DHQG", location: { lat: 10.8661, lng: 106.8018 } },
];
export const EXTRA_HUB_CENTER = { lat: 10.87, lng: 106.8, spreadDegrees: 0.02 };

export const VEHICLE_TYPES = [
  { kind: "E_MOTORCYCLE", batteryKwh: 3.9, rangeKm: 200, maxChargeKw: 1.5, plugType: "AC_STANDARD_PLUG" },
  { kind: "E_BIKE", batteryKwh: 0.5, rangeKm: 60, maxChargeKw: 0.25, plugType: "AC_STANDARD_PLUG" },
];

export const VEHICLE_CODE_PREFIX = { E_MOTORCYCLE: "EM", E_BIKE: "EB", E_CAR: "EC" };
export const VEHICLE_CODE_START = 1001;

export const USAGE_CYCLE = ["shared", "shared", "flexible", "private"];

export const CHARGING_POINT_SPEC = { maxPowerKw: 7.4 };
export const CONNECTOR_SPEC = { plugType: "AC_STANDARD_PLUG", maxOutputKw: 3.7 };

export const INITIAL_BATTERY = { min: 15, max: 100 };
export const INITIAL_ODOMETER_KM = { min: 0, max: 500 };
