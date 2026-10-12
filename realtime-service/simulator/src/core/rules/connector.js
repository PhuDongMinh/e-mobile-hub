import { chance } from "../random.js";
import { unplug } from "../model/index.js";
import { RULES } from "./params.js";

const P = RULES.connector;

export function updateConnector(connector, { index, random, pluggedVehicles }) {
  const s = connector.sensors;

  if (index.chargingPoints.get(connector.chargingPointId).sensors.fault) {
    markFault(connector);
    return;
  }
  if (s.fault) {
    if (chance(random, P.repairChance)) {
      s.fault = false;
      unplug(connector);
    }
    return;
  }
  if (chance(random, P.failChance)) {
    markFault(connector);
    return;
  }

  if (pluggedVehicles.has(connector.id)) return;

  if (!s.cablePlugged && chance(random, P.plugInChance)) s.cablePlugged = true;
  else if (s.cablePlugged && !s.powerFlowing && chance(random, P.startChance)) s.powerFlowing = true;
  else if (s.powerFlowing && chance(random, P.finishChance)) unplug(connector);
}

function markFault(connector) {
  connector.sensors.fault = true;
  connector.sensors.powerFlowing = false;
}
