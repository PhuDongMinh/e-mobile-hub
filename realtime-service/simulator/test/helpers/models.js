import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ROOT = new URL("../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");

function parseInterface(path, name) {
  const body = read(path).match(new RegExp(`interface ${name} \\{([\\s\\S]*?)\\n\\}`))[1];
  const fields = [...body.matchAll(/^\s*(\w+)(\??):/gm)];
  return {
    required: fields.filter((f) => !f[2]).map((f) => f[1]),
    optional: fields.filter((f) => f[2]).map((f) => f[1]),
  };
}

function parseEnum(name) {
  const body = read("shared/src/domain/enum.ts").match(new RegExp(`enum ${name} \\{([\\s\\S]*?)\\}`))[1];
  return [...body.matchAll(/=\s*'([^']+)'/g)].map((m) => m[1]);
}

const MODELS = {
  hubs: ["server/src/modules/hubs/hub.model.ts", "Hub", { status: "HubStatus" }],
  vehicleTypes: ["server/src/modules/vehicles/vehicle.model.ts", "VehicleType", { category: "VehicleCategory", compatibleConnectorType: "ConnectorType" }],
  vehicles: ["server/src/modules/vehicles/vehicle.model.ts", "Vehicle", { status: "VehicleStatus" }],
  parkingSpaces: ["server/src/modules/parking/parking.model.ts", "ParkingSpace", { allocationType: "SpaceAllocationType", allowedVehicleType: "VehicleCategory", status: "ParkingSpaceStatus" }],
  chargingPoints: ["server/src/modules/charging/charging.model.ts", "ChargingPoint", { status: "ChargingPointStatus" }],
  chargingConnectors: ["server/src/modules/charging/charging.model.ts", "ChargingConnector", { connectorType: "ConnectorType", status: "ConnectorStatus" }],
  vehicleTelemetryLogs: ["server/src/realtime/model.ts", "VehicleTelemetryLog", {}],
};

export function assertMatchesModels(state) {
  for (const [key, [path, name, enums]] of Object.entries(MODELS)) {
    const { required, optional } = parseInterface(path, name);
    const allowed = new Set([...required, ...optional]);
    const enumValues = Object.fromEntries(Object.entries(enums).map(([field, e]) => [field, parseEnum(e)]));

    assert.ok(state[key].length > 0, `${key} rỗng`);
    for (const row of state[key]) {
      for (const f of required) assert.ok(f in row && row[f] !== undefined, `${key} ${row.id}: thiếu ${f}`);
      for (const f of Object.keys(row)) assert.ok(allowed.has(f), `${key} ${row.id}: field lạ ${f} (không có trong ${name})`);
      for (const [field, values] of Object.entries(enumValues)) {
        assert.ok(values.includes(row[field]), `${key} ${row.id}: ${field}=${row[field]} không thuộc ${enums[field]}`);
      }
    }
  }
}

export function assertConsistent(world) {
  const ids = (key) => new Set(world[key].map((r) => r.id));
  const hubIds = ids("hubs");
  const pointIds = ids("chargingPoints");
  const spaces = new Map(world.parkingSpaces.map((p) => [p.id, p]));
  const types = new Map(world.vehicleTypes.map((t) => [t.id, t]));

  for (const p of world.parkingSpaces) assert.ok(hubIds.has(p.hubId), `${p.slotNumber}: hub không tồn tại`);
  for (const cp of world.chargingPoints) assert.ok(hubIds.has(cp.hubId), `${cp.code}: hub không tồn tại`);
  for (const c of world.chargingConnectors) assert.ok(pointIds.has(c.chargingPointId), `connector ${c.id}: trụ không tồn tại`);

  const parkedAt = new Set();
  for (const v of world.vehicles) {
    assert.ok(types.has(v.vehicleTypeId), `${v.code}: loại xe không tồn tại`);
    assert.ok(v.currentBatterySoc >= 0 && v.currentBatterySoc <= 100, `${v.code}: pin ${v.currentBatterySoc}`);
    if (!v.currentParkingSpaceId) continue;
    const p = spaces.get(v.currentParkingSpaceId);
    assert.ok(p, `${v.code}: ô đỗ không tồn tại`);
    assert.equal(p.hubId, v.currentHubId, `${v.code}: ô ở hub khác`);
    assert.equal(p.allowedVehicleType, types.get(v.vehicleTypeId).category, `${v.code}: sai loại ô`);
    assert.notEqual(p.allocationType, "PRIVATE_ONLY", `${v.code}: đỗ ô PRIVATE_ONLY`);
    assert.ok(!parkedAt.has(p.id), `${p.slotNumber}: 2 xe cùng ô`);
    parkedAt.add(p.id);
  }
}
