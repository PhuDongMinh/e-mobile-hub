export const STEP_MIN = 5;
const DEMAND_RATE = 0.22;
const RUSH = [7, 8, 9, 16, 17, 18];
const OFF_PEAK = [0, 1, 2, 3, 4, 5, 22, 23];

export const DEFAULT_CONFIG = {
  startHour: 16,
  durationMin: 120,
  traffic: 1,
  redirectAtPct: 90,
};
export const DEFAULT_HANDLING = { redirect: true };

export const hourWeight = (hour) => (RUSH.includes(hour) ? 1 : OFF_PEAK.includes(hour) ? 0.1 : 0.5);
export const clockLabel = (minutes) => {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const isOpen = (hub) => hub.status !== 'DEACTIVATED';

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const arc = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

const roleOf = (hub) => (/ktx/i.test(hub.name) ? 'home' : /ga |metro|station/i.test(hub.name) ? 'transit' : 'campus');
const period = (hour) => (RUSH.slice(3).includes(hour) ? 'evening' : RUSH.slice(0, 3).includes(hour) ? 'morning' : 'other');
const SOURCE = { evening: { home: 0.85, campus: 1.15, transit: 1 }, morning: { home: 1.15, campus: 0.85, transit: 1 }, other: { home: 1, campus: 1, transit: 1 } };
const PULL = { evening: { home: 1.25, campus: 0.9, transit: 1 }, morning: { home: 0.9, campus: 1.25, transit: 1 }, other: { home: 1, campus: 1, transit: 1 } };
const wobble = (step, index) => 1 + 0.18 * Math.sin(step * 1.7 + index * 2.3);
const tripDelay = (km) => Math.max(2, Math.ceil((km * 60) / 15 / STEP_MIN) + 1);

function planTrips(sim, step, clockMin, carry) {
  const { hubs, config } = sim;
  const hour = Math.floor(clockMin / 60) % 24;
  const kind = period(hour);
  const weight = hourWeight(hour);
  const trips = [];
  hubs.forEach((src, index) => {
    if (!isOpen(src)) return;
    const targets = sim.near[src.id].filter((item) => isOpen(item.hub));
    const total = targets.reduce((t, item) => t + PULL[kind][roleOf(item.hub)], 0);
    const perStep = (src.fleet * DEMAND_RATE * weight * SOURCE[kind][roleOf(src)] * config.traffic * wobble(step, index) * STEP_MIN) / 60;
    targets.forEach(({ hub, km }) => {
      const key = `${src.id}>${hub.id}`;
      carry[key] = (carry[key] ?? 0) + (perStep * PULL[kind][roleOf(hub)]) / total;
      const count = Math.floor(carry[key]);
      carry[key] -= count;
      if (count > 0) trips.push({ from: src.id, to: hub.id, count, delay: tripDelay(km) });
    });
  });
  return trips;
}

const share = (total, parts, index) => Math.round((total * (index + 1)) / parts) - Math.round((total * index) / parts);

export function createSimulation(hubs, config, handling) {
  const sim = {
    hubs,
    config: { ...config },
    handling: { ...handling },
    step: 0,
    steps: Math.round(config.durationMin / STEP_MIN),
    state: Object.fromEntries(hubs.map((hub) => [hub.id, { used: hub.parkingUsed, avail: hub.vehiclesAvailable }])),
    near: Object.fromEntries(hubs.map((hub) => [hub.id, hubs.filter((other) => other.id !== hub.id && isOpen(other)).map((other) => ({ hub: other, km: distanceKm(hub, other) })).sort((a, b) => a.km - b.km)])),
    arrivals: [],
    tripCarry: {},
    bursts: [],
    frames: [],
  };
  const warm = {};
  for (let k = -8; k < 0; k++) {
    planTrips(sim, k, config.startHour * 60 + k * STEP_MIN, warm).forEach((trip) => {
      const at = k + trip.delay;
      if (at >= 0) (sim.arrivals[at] ??= []).push({ to: trip.to, count: trip.count });
    });
  }
  return sim;
}

export function injectBurst(sim, { hubId, size, spreadMin }) {
  sim.bursts.push({ hubId, size, startStep: sim.step, parts: Math.max(1, Math.ceil(spreadMin / STEP_MIN)) });
}

export const isFinished = (sim) => sim.step >= sim.steps;

export function startFrame(sim) {
  const clock = clockLabel(sim.config.startHour * 60);
  return {
    step: -1,
    clock,
    moves: [],
    rows: sim.hubs.map((hub) => ({ hubId: hub.id, base: 0, burst: 0, rentals: 0, unmet: 0, accepted: 0, redirectedOut: 0, redirectedIn: 0, turnedAway: 0, used: hub.parkingUsed, total: hub.parkingTotal, avail: hub.vehiclesAvailable, status: statusOf(hub, hub.parkingUsed, 0, sim.config) })),
  };
}

function statusOf(hub, used, turnedAway, config) {
  if (!isOpen(hub)) return 'closed';
  if (turnedAway > 0 || used >= hub.parkingTotal) return 'full';
  return (used / hub.parkingTotal) * 100 >= config.redirectAtPct ? 'tight' : 'ok';
}

export function advance(sim) {
  if (isFinished(sim)) return null;
  const { hubs, config, handling, state, near } = sim;
  const s = sim.step;
  const clockMin = config.startHour * 60 + s * STEP_MIN;
  const free = (hub) => Math.max(0, hub.parkingTotal - state[hub.id].used);
  const softRoom = (hub) => Math.max(0, Math.min(free(hub), Math.floor((hub.parkingTotal * config.redirectAtPct) / 100) - state[hub.id].used));
  const rows = Object.fromEntries(hubs.map((hub) => [hub.id, { hubId: hub.id, base: 0, burst: 0, rentals: 0, unmet: 0, accepted: 0, redirectedOut: 0, redirectedIn: 0, turnedAway: 0 }]));
  const moves = [];

  (sim.arrivals[s] ?? []).forEach(({ to, count }) => {
    rows[to].base += count;
  });
  const trips = planTrips(sim, s, clockMin, sim.tripCarry);
  const leaving = Object.fromEntries(hubs.map((hub) => [hub.id, trips.filter((trip) => trip.from === hub.id)]));
  hubs.forEach((hub) => {
    const st = state[hub.id];
    const row = rows[hub.id];
    const wanted = leaving[hub.id].reduce((t, trip) => t + trip.count, 0);
    let allowed = Math.min(wanted, st.avail, st.used);
    row.rentals = allowed;
    row.unmet = wanted - allowed;
    st.used -= allowed;
    st.avail -= allowed;
    leaving[hub.id].forEach((trip) => {
      const take = Math.min(trip.count, allowed);
      allowed -= take;
      if (take > 0) (sim.arrivals[s + trip.delay] ??= []).push({ to: trip.to, count: take });
    });
  });
  sim.bursts.forEach((burst) => {
    if (s >= burst.startStep && s < burst.startStep + burst.parts && rows[burst.hubId]) rows[burst.hubId].burst += share(burst.size, burst.parts, s - burst.startStep);
  });

  const overflow = [];
  hubs.forEach((hub) => {
    const row = rows[hub.id];
    const st = state[hub.id];
    const arrivals = row.base + row.burst;
    row.accepted = isOpen(hub) ? Math.min(free(hub), arrivals) : 0;
    st.used += row.accepted;
    st.avail += row.accepted;
    if (arrivals > row.accepted) overflow.push({ hub, left: arrivals - row.accepted });
  });

  overflow.sort((a, b) => b.left - a.left);
  overflow.forEach((item) => {
    if (handling.redirect) {
      [softRoom, free].forEach((room) => {
        near[item.hub.id].forEach(({ hub, km }) => {
          const take = Math.min(item.left, room(hub));
          if (take <= 0) return;
          state[hub.id].used += take;
          state[hub.id].avail += take;
          item.left -= take;
          rows[item.hub.id].redirectedOut += take;
          rows[hub.id].redirectedIn += take;
          moves.push({ type: 'redirect', from: item.hub.id, to: hub.id, count: take, distanceKm: km });
        });
      });
    }
    rows[item.hub.id].turnedAway = item.left;
  });

  hubs.forEach((hub) => {
    const row = rows[hub.id];
    const st = state[hub.id];
    row.used = st.used;
    row.total = hub.parkingTotal;
    row.avail = st.avail;
    row.status = statusOf(hub, st.used, row.turnedAway, config);
  });

  const frame = { step: s, clock: clockLabel(clockMin), rows: hubs.map((hub) => rows[hub.id]), moves };
  sim.frames.push(frame);
  sim.step += 1;
  return frame;
}

export function totals(frames) {
  const sum = (key) => frames.reduce((total, frame) => total + frame.rows.reduce((t, row) => t + row[key], 0), 0);
  return { burst: sum('burst'), redirected: sum('redirectedOut'), turnedAway: sum('turnedAway'), unmet: sum('unmet') };
}

export function peakLoad(hubs, frames) {
  let best = null;
  frames.forEach((frame) => frame.rows.forEach((row) => {
    const pct = Math.round((row.used / row.total) * 100);
    if (!best || pct > best.pct) best = { hubId: row.hubId, pct, clock: frame.clock };
  }));
  return best;
}
