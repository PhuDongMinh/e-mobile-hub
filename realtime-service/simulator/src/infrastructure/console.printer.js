const SUMMARY = {
  "hub.observed": (d) => `${d.vehicleCountDetected} xe, ${d.occupiedParkingCount} ô có xe`,
  "vehicle.observed": (d) => `${d.motion} ${d.batteryPercent}% ${d.speedKmh} km/h ${d.health}`,
  "parking.observed": (d) => `${d.occupancy} ${d.health}`,
  "chargingpoint.heartbeat": (d) => d.state,
  "connector.observed": (d) => `${d.state} ${d.powerKw} kW`,
  "charging.progress": (d) => `${d.batteryPercent}% +${d.energyKwh} kWh`,
  "device.fault": (d) => d.faultCode ?? "recovered",
};

export function printEventTable(events) {
  console.table(
    events.map((e) => ({
      type: e.eventType,
      source: e.sourceId,
      seq: e.sequence,
      info: SUMMARY[e.eventType]?.(e.data) ?? "",
    })),
  );
}
