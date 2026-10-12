import { chance } from "../random.js";
import { RULES } from "./params.js";

const P = RULES.parking;

export function updateParkingSpace(space, { random, docked }) {
  const s = space.sensors;
  if (s.fault) {
    if (chance(random, P.repairChance)) s.fault = false;
    return;
  }

  if (space.usage === "private") {
    if (chance(random, P.privateToggleChance)) s.occupied = !s.occupied;
  } else {
    s.occupied = docked.has(space.id);
  }

  if (chance(random, P.failChance)) s.fault = true;
}
