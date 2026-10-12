import { chance } from "../random.js";
import { RULES } from "./params.js";

const P = RULES.chargingPoint;

export function updateChargingPoint(point, { random }) {
  const s = point.sensors;
  if (!s.fault && chance(random, P.failChance)) s.fault = true;
  else if (s.fault && chance(random, P.repairChance)) s.fault = false;

  if (s.online && chance(random, P.offlineChance)) s.online = false;
  else if (!s.online && chance(random, P.reconnectChance)) s.online = true;
}
