// UC-14 What-if engine. Runs entirely on a copy of the network snapshot (NFR-05: live data is never touched).
// All n × 24 hourly seeds and test cases are derived up front and locked before playback (main flow 7–12),
// so replaying a session, a day or an hour with the same master seed gives the same frames (A5 / A6).

import { DEFAULT_SETTINGS, isShort } from './networkService.js';

export const MAX_DAYS = 14;

export const EVENT_TYPES = {
  shortage: { label: 'Vehicle shortage', color: '#a86100', shape: 'dot' },
  fullHub: { label: 'Full hub', color: '#6d28d9', shape: 'square' },
  damagedPorts: { label: 'Damaged ports', color: '#c42b2b', shape: 'diamond' },
  unavailable: { label: 'Unavailable hub', color: '#1f2a24', shape: 'ring' },
  demandSpike: { label: 'Demand spike', color: '#2f5fd0', shape: 'bar' },
};

export const POLICIES = [
  { id: 'evening-peak-v3', label: 'Evening peak v3', throughput: 1, offPeakBias: 0.7 },
  { id: 'balanced-v2', label: 'Balanced v2', throughput: 0.9, offPeakBias: 0.5 },
  { id: 'fifo-default', label: 'FIFO (default)', throughput: 0.8, offPeakBias: 0 },
];
export const DEFAULT_POLICY = POLICIES[2];

// Demand multipliers per hour, from the rush / normal / off-peak profiles (precondition 3).
const PROFILE = { rush: 1, normal: 0.5, offPeak: 0.1 };
export function profileOf(hour) {
  if ((hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 19)) return 'rush';
  if (hour >= 22 || hour <= 5) return 'offPeak';
  return 'normal';
}

const SHORTAGE_RATIO = 0.15;
const PARKING_PER_VEHICLE = 0.3;

export const FORECAST_HORIZONS = [3, 6, 12];
export const DISPATCH_DEFAULTS = { horizon: 6, reservePct: 0.15, maxTakePct: 0.3, safety: 1.28, minMove: 2, maxDonorHarm: 0, maxDonorHourlyHarm: 0, redirectAt: 0.9, redirectWeight: 0.15 };
const FULL_RATIO = 0.95;

export function validateConfig({ days, policyId }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n <= 0 || n > MAX_DAYS) {
    return { error: `Duration must be a whole number of days between 1 and ${MAX_DAYS}.` };
  }
  // E3 / A2: an unknown or missing policy falls back to the default instead of blocking the run.
  const policy = POLICIES.find((p) => p.id === policyId) ?? DEFAULT_POLICY;
  return { days: n, policy };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(...parts) {
  let h = 2166136261;
  for (const part of parts) {
    for (const ch of String(part)) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x9e3779b9;
  }
  return h >>> 0;
}

export function newMasterSeed() {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

export const formatSeed = (seed) => `${(seed % 10000).toString().padStart(4, '0')}-${String.fromCharCode(65 + (seed % 26))}`;

const pick = (rand, items) => items[Math.floor(rand() * items.length)];
const poisson = (rand, mean) => {
  if (mean <= 0) return 0;
  const limit = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rand();
  } while (p > limit && k < 200);
  return k - 1;
};

export function hourlySeeds(masterSeed, days) {
  return Array.from({ length: days }, (_, d) => Array.from({ length: 24 }, (_, h) => hashSeed(masterSeed, d + 1, h)));
}

/**
 * Abnormal test cases for the whole period (main flow 9–11). Each one starts at an hour,
 * lasts 1–4 hours and targets one hub; the hour's own seed decides whether one starts.
 */
export function generateTestCases(network, masterSeed, days) {
  const seeds = hourlySeeds(masterSeed, days);
  const types = Object.keys(EVENT_TYPES).filter((t) => t !== 'shortage' && t !== 'fullHub');
  const cases = [];
  seeds.forEach((daySeeds, d) => {
    daySeeds.forEach((seed, h) => {
      const rand = mulberry32(seed);
      // Rush hours carry more scheduled disruptions than the night.
      const chance = { rush: 0.22, normal: 0.12, offPeak: 0.05 }[profileOf(h)];
      if (rand() >= chance) return;
      const type = pick(rand, types);
      const hub = pick(rand, network.hubs);
      cases.push({
        id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
        type,
        hubId: hub.id,
        start: d * 24 + h,
        duration: 1 + Math.floor(rand() * (type === 'unavailable' ? 3 : 4)),
        magnitude: type === 'demandSpike' ? 1.8 + rand() * 1.4 : type === 'damagedPorts' ? 0.5 + rand() * 0.5 : 1,
      });
    });
  });
  return { seeds, cases };
}

// Hubs whose name sounds residential feed the campus in the morning and take riders back in the evening.
const RESIDENTIAL = /dorm|ktx|zone|market|thảo điền|ký túc/i;
function hubRole(hub, index) {
  if (RESIDENTIAL.test(hub.name)) return 'home';
  return index % 3 === 2 ? 'home' : 'work';
}

function destinationWeights(hubs, from, hour, roles) {
  const morning = hour >= 6 && hour <= 11;
  const evening = hour >= 16 && hour <= 21;
  return hubs.map((hub, i) => {
    if (hub.id === from.id) return 0;
    const role = roles[i];
    if (morning) return role === 'work' ? 3 : 1;
    if (evening) return role === 'home' ? 3 : 1;
    return 1;
  });
}

function weightedPick(rand, items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function expectedDemand(fleet, hubId, t, cases) {
  const active = cases.filter((c) => c.hubId === hubId && t >= c.start && t < c.start + c.duration);
  if (active.some((c) => c.type === 'unavailable')) return 0;
  const spike = active.find((c) => c.type === 'demandSpike');
  return fleet * 0.22 * PROFILE[profileOf(t % 24)] * (spike ? spike.magnitude : 1);
}

function forecastInventory(state, hubs, roles, cases, t, totalHours, cfg, plannedMoves = []) {
  let stock = state.map((s) => s.available);
  const paths = state.map(() => []);
  const byId = Object.fromEntries(state.map((s, i) => [s.id, i]));
  const steps = Math.min(cfg.horizon, totalHours - t);

  for (let step = 0; step < steps; step++) {
    const at = t + step;
    plannedMoves.filter((m) => m.arriveAt === step).forEach((m) => {
      stock[byId[m.to]] += m.count;
    });
    plannedMoves.filter((m) => m.departAt === step).forEach((m) => {
      stock[byId[m.from]] -= m.count;
    });

    const open = state.map((s) => !cases.some((c) => c.type === 'unavailable' && c.hubId === s.id && at >= c.start && at < c.start + c.duration));
    const demandMean = stock.map((_, i) => (open[i] ? expectedDemand(state[i].fleet, state[i].id, at, cases) : 0));
    // Protect against a high-demand hour and avoid treating forecast returns as guaranteed.
    const demandUpper = demandMean.map((mean) => Math.ceil(mean + cfg.safety * Math.sqrt(mean)));
    const served = stock.map((available, i) => Math.min(Math.max(0, available), demandUpper[i]));
    const afterDemand = stock.map((available, i) => Math.max(0, available - served[i]));
    const returnMean = stock.map(() => 0);

    hubs.forEach((hub, i) => {
      if (!served[i]) return;
      const weights = destinationWeights(hubs, hub, at % 24, roles).map((w, k) => (open[k] ? w : 0));
      const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
      if (weightTotal <= 0) return;
      weights.forEach((weight, k) => {
        returnMean[k] += (served[i] * weight) / weightTotal;
      });
    });
    const returnsLower = returnMean.map((mean) => Math.floor(Math.max(0, mean - cfg.safety * Math.sqrt(mean))));

    state.forEach((s, i) => {
      const reserve = Math.ceil(cfg.reservePct * s.fleet);
      paths[i].push({ step, at, open: open[i], beforeDemand: stock[i], afterDemand: afterDemand[i], returns: returnsLower[i], reserve });
    });
    stock = afterDemand.map((available, i) => available + returnsLower[i]);
  }

  return Object.fromEntries(state.map((s, i) => {
    const path = paths[i];
    const low = path.reduce((best, point) => (point.afterDemand < best.afterDemand ? point : best), path[0]);
    return [s.id, { reserve: Math.ceil(cfg.reservePct * s.fleet), floor: low?.afterDemand ?? s.available, at: low?.at ?? t, path }];
  }));
}

const distance = (a, b) => (a.lat != null && b.lat != null ? (a.lat - b.lat) ** 2 + (a.lng - b.lng) ** 2 : 0);

function planMoves(state, hubs, roles, cases, t, totalHours, cfg) {
  const baseline = forecastInventory(state, hubs, roles, cases, t, totalHours, cfg);
  const used = state.map((s) => s.parkingUsed);
  const redirectAt = hubs.map((h) => (h.settings?.redirectAt ?? cfg.redirectAt * 100) / 100);
  const freeSlots = (j, limit) => (state[j].parkingTotal ? Math.max(0, Math.floor(limit * state[j].parkingTotal) - used[j]) : Infinity);
  const slotsToVehicles = (slots) => (Number.isFinite(slots) ? Math.floor((slots + 0.49) / PARKING_PER_VEHICLE) : Infinity);
  const byDistance = (from) => (a, b) => distance(hubs[a], hubs[from]) - distance(hubs[b], hubs[from]);
  const moves = [];
  const blocked = [];
  const donorViolation = (candidateMoves, forecast) => {
    const donors = [...new Set(candidateMoves.map((m) => m.from))];
    for (const id of donors) {
      const path = forecast[id]?.path ?? [];
      for (const point of path) {
        if (point.open && point.afterDemand < point.reserve) return { donorId: id, at: point.at, available: point.afterDemand, reserve: point.reserve };
      }
    }
    return null;
  };
  const commit = (i, j, count, kind, requested) => {
    const slots = Math.round(count * PARKING_PER_VEHICLE);
    moves.push({ from: state[i].id, to: state[j].id, count, kind, departAt: 0, arriveAt: 1 });
    used[i] = Math.max(0, used[i] - slots);
    used[j] += slots;
    if (count < requested) blocked.push({ from: state[i].id, to: state[j].id, count: requested - count, at: t, reason: `Dự báo chỉ cho phép chuyển ${count} xe; ${requested - count} xe còn lại không đủ điều kiện an toàn.` });
  };
  const attemptMove = (i, j, requested, kind, limit) => {
    const alreadySent = moves.filter((m) => m.from === state[i].id).reduce((sum, m) => sum + m.count, 0);
    const donorCap = Math.max(0, Math.floor(cfg.maxTakePct * state[i].available) - alreadySent);
    const countLimit = Math.min(requested, donorCap, limit);
    let firstViolation = null;
    for (let count = countLimit; count >= cfg.minMove; count--) {
      const candidate = [...moves, { from: state[i].id, to: state[j].id, count, departAt: 0, arriveAt: 1 }];
      const forecast = forecastInventory(state, hubs, roles, cases, t, totalHours, cfg, candidate);
      const violation = donorViolation(candidate, forecast);
      if (!violation) {
        commit(i, j, count, kind, requested);
        return count;
      }
      firstViolation ??= violation;
    }
    if (requested >= cfg.minMove && firstViolation) {
      const hour = `${String(Math.floor(firstViolation.at % 24)).padStart(2, '0')}:00`;
      blocked.push({ from: state[i].id, to: state[j].id, count: requested, at: t, reason: `Không chuyển: dự báo ${firstViolation.available} xe lúc ${hour}, dưới mức dự trữ ${firstViolation.reserve}.` });
    }
    return 0;
  };

  const projectedNeed = (id) => {
    const forecast = forecastInventory(state, hubs, roles, cases, t, totalHours, cfg, moves)[id];
    return (forecast?.path ?? []).reduce((need, point) => point.step > 0 && point.open ? Math.max(need, point.reserve - point.afterDemand) : need, 0);
  };
  const indices = state.map((_, i) => i);

  indices
    .filter((i) => projectedNeed(state[i].id) > 0)
    .sort((a, b) => projectedNeed(state[b].id) - projectedNeed(state[a].id))
    .forEach((r) => {
      indices
        .filter((d) => d !== r && state[d].open)
        .sort((a, b) => byDistance(r)(a, b) || baseline[state[b].id].floor - baseline[state[a].id].floor)
        .forEach((d) => {
          if (baseline[state[d].id].floor <= baseline[state[d].id].reserve) {
            const forecast = baseline[state[d].id];
            blocked.push({ from: state[d].id, to: state[r].id, count: projectedNeed(state[r].id), at: t, reason: `Không có xe dư an toàn: dự báo ${forecast.floor} xe lúc ${String(forecast.at % 24).padStart(2, '0')}:00, mức dự trữ là ${forecast.reserve}.` });
            return;
          }
          const count = Math.min(projectedNeed(state[r].id), slotsToVehicles(freeSlots(r, 1)));
          if (count < cfg.minMove) return;
          attemptMove(d, r, count, 'stock', slotsToVehicles(freeSlots(r, 1)));
        });
    });

  indices
    .filter((i) => state[i].open && state[i].parkingTotal && used[i] / state[i].parkingTotal >= redirectAt[i])
    .sort((a, b) => used[b] / state[b].parkingTotal - used[a] / state[a].parkingTotal)
    .forEach((i) => {
      const over = used[i] - Math.floor((redirectAt[i] - 0.1) * state[i].parkingTotal);
      const alreadySent = moves.filter((m) => m.from === state[i].id).reduce((sum, m) => sum + m.count, 0);
      let remaining = Math.min(Math.ceil(over / PARKING_PER_VEHICLE), Math.max(0, Math.floor(cfg.maxTakePct * state[i].available) - alreadySent));
      indices
        .filter((j) => j !== i && state[j].open)
        .sort(byDistance(i))
        .forEach((j) => {
          const count = Math.min(remaining, slotsToVehicles(freeSlots(j, redirectAt[j] - 0.05)));
          if (count < cfg.minMove) return;
          remaining -= attemptMove(i, j, count, 'parking', count);
        });
    });
  return { moves, blocked, forecast: forecastInventory(state, hubs, roles, cases, t, totalHours, cfg, moves) };
}

const failed = (run) => run.totals.unmet + run.totals.turnedAway;

export function compareDispatch(network, options) {
  const cfg = { ...DISPATCH_DEFAULTS, ...options.dispatch };
  const base = runSimulation(network, { ...options, dispatch: { ...cfg, maxTakePct: 0, redirectWeight: 1 } });
  let best = null;
  let mostBlocked = [];
  let reason = 'No hub had spare vehicles to move.';
  for (const scale of [1, 0.5, 0.25]) {
    const run = runSimulation(network, { ...options, dispatch: { ...cfg, maxTakePct: cfg.maxTakePct * scale } });
    if (!mostBlocked.length && run.dispatch.blocked.length) mostBlocked = run.dispatch.blocked;
    if (!run.dispatch.moves.length) continue;
    const donors = [...new Set(run.dispatch.moves.map((m) => m.from))];
    const harm = Math.max(0, ...donors.map((id) => (run.unmetByHub[id] ?? 0) - (base.unmetByHub[id] ?? 0)));
    const hourlyHarm = Math.max(0, ...donors.flatMap((id) => (run.unmetByHubHour[id] ?? []).map((n, t) => n - (base.unmetByHubHour[id]?.[t] ?? 0))));
    if (failed(run) >= failed(base)) {
      reason = 'Moving vehicles did not reduce unmet rentals or turned-away returns.';
    } else if (harm > cfg.maxDonorHarm || hourlyHarm > cfg.maxDonorHourlyHarm) {
      reason = 'A donor hub would have additional unmet rentals in the comparison run.';
    } else if (!best || failed(run) < failed(best.run)) {
      best = { scale, run, harm, hourlyHarm };
    }
  }
  if (!best) {
    if (mostBlocked.length) reason = 'Candidate moves were blocked to protect donor hubs through the forecast horizon.';
    return { accepted: false, scale: 0, reason, base, run: base, blocked: mostBlocked, donorHarm: 0, donorHourlyHarm: 0, delta: { unmet: 0, turnedAway: 0, shortageHours: 0, trips: 0, moved: 0 } };
  }
  const { run } = best;
  return {
    accepted: true,
    scale: best.scale,
    reason: null,
    base,
    run,
    blocked: run.dispatch.blocked,
    donorHarm: best.harm,
    donorHourlyHarm: best.hourlyHarm,
    delta: {
      unmet: run.totals.unmet - base.totals.unmet,
      turnedAway: run.totals.turnedAway - base.totals.turnedAway,
      shortageHours: run.totals.shortageHours - base.totals.shortageHours,
      trips: run.totals.trips - base.totals.trips,
      moved: run.totals.moved,
    },
  };
}

/**
 * Plays every hour chronologically (main flow 15–21). Each frame holds the hub states at the
 * end of that hour plus the trips that departed during it, so the map can interpolate.
 */
export function runSimulation(network, { masterSeed, days, policy, cases, dispatch = null }) {
  const plan = dispatch ? { ...DISPATCH_DEFAULTS, ...dispatch } : null;
  const hubs = network.hubs;
  const roles = hubs.map(hubRole);
  const seeds = hourlySeeds(masterSeed, days);
  let state = hubs.map((hub) => ({
    id: hub.id,
    available: hub.vehiclesAvailable,
    fleet: Math.max(hub.fleet, hub.vehiclesAvailable, 1),
    parkingUsed: hub.parkingUsed,
    parkingTotal: hub.parkingTotal,
    portsOnline: hub.portsOnline,
    portsTotal: hub.portsTotal,
    chargeQueue: 0,
    incidents: 0,
    turnedAway: 0,
    open: true,
  }));
  const initial = state.map((s) => ({ ...s }));
  let inbound = []; // trips that land at the start of the next hour
  let landing = [];
  const allMoves = [];
  const unmetByHub = {};
  const frames = [];
  const events = [];
  const totals = { trips: 0, unmet: 0, charged: 0, shortageHours: 0, moved: 0, turnedAway: 0 };
  const unmetByHubHour = Object.fromEntries(hubs.map((hub) => [hub.id, Array(days * 24).fill(0)]));
  const blockedMoves = [];

  for (let t = 0; t < days * 24; t++) {
    const day = Math.floor(t / 24);
    const hour = t % 24;
    const active = cases.filter((c) => t >= c.start && t < c.start + c.duration);
    const next = state.map((s) => ({ ...s, turnedAway: 0 }));
    const park = (hub, count) => {
      const slots = Math.round(count * PARKING_PER_VEHICLE);
      const over = Math.max(0, hub.parkingUsed + slots - hub.parkingTotal);
      if (hub.parkingTotal && over) {
        const refused = Math.round(over / PARKING_PER_VEHICLE);
        hub.turnedAway += refused;
        totals.turnedAway += refused;
      }
      hub.parkingUsed = Math.min(hub.parkingTotal, hub.parkingUsed + slots);
    };

    for (const trip of inbound) {
      const hub = next.find((s) => s.id === trip.to);
      hub.available += trip.count;
      park(hub, trip.count);
    }
    for (const move of landing) {
      const hub = next.find((s) => s.id === move.to);
      hub.available += move.count;
      park(hub, move.count);
    }

    next.forEach((s) => {
      s.open = !active.some((c) => c.hubId === s.id && c.type === 'unavailable');
      const damage = active.find((c) => c.hubId === s.id && c.type === 'damagedPorts');
      s.portsOnline = damage ? Math.floor(s.portsTotal * (1 - damage.magnitude)) : s.portsTotal;
    });

    const meanOf = (s) => {
      const spike = active.find((c) => c.hubId === s.id && c.type === 'demandSpike');
      return s.fleet * 0.22 * PROFILE[profileOf(hour)] * (spike ? spike.magnitude : 1);
    };
    const planned = plan
      ? plan.maxTakePct > 0
        ? planMoves(next, hubs, roles, cases, t, days * 24, plan)
        : { moves: [], blocked: [], forecast: forecastInventory(next, hubs, roles, cases, t, days * 24, plan) }
      : { moves: [], blocked: [], forecast: null };
    const moves = planned.moves;
    blockedMoves.push(...planned.blocked);
    moves.forEach((m) => {
      const from = next.find((s) => s.id === m.from);
      from.available -= m.count;
      from.parkingUsed = Math.max(0, from.parkingUsed - Math.round(m.count * PARKING_PER_VEHICLE));
      totals.moved += m.count;
      allMoves.push({ ...m, t });
    });

    const hourSeed = seeds[day][hour];
    const hourlyDemand = next.map((s) => (s.open ? poisson(mulberry32(hashSeed(hourSeed, 'demand', s.id)), meanOf(s)) : 0));

    const departures = [];
    next.forEach((s, i) => {
      if (!s.open) return;
      const wanted = hourlyDemand[i];
      const served = Math.min(wanted, s.available);
      totals.unmet += wanted - served;
      unmetByHub[s.id] = (unmetByHub[s.id] ?? 0) + wanted - served;
      unmetByHubHour[s.id][t] += wanted - served;
      s.available -= served;
      s.parkingUsed = Math.max(0, s.parkingUsed - Math.round(served * 0.3));
      const weights = destinationWeights(hubs, hubs[i], hour, roles).map((w, j) => {
        if (!next[j].open) return 0;
        const full = plan && next[j].parkingTotal && next[j].parkingUsed / next[j].parkingTotal >= (hubs[j].settings?.redirectAt ?? plan.redirectAt * 100) / 100;
        return full ? w * plan.redirectWeight : w;
      });
      const perDest = {};
      const pickRand = mulberry32(hashSeed(hourSeed, 'destination', s.id));
      for (let k = 0; k < served; k++) {
        const dest = weightedPick(pickRand, hubs, weights) ?? hubs[i];
        perDest[dest.id] = (perDest[dest.id] ?? 0) + 1;
      }
      Object.entries(perDest).forEach(([to, count]) => departures.push({ from: s.id, to, count }));
      totals.trips += served;
    });

    // Smart Charging Scheduler (main flow 17): arrivals with low battery queue up, the policy decides throughput.
    next.forEach((s) => {
      const arrivals = inbound.filter((tr) => tr.to === s.id).reduce((a, tr) => a + tr.count, 0);
      s.chargeQueue += Math.round(arrivals * 0.25);
      const bias = profileOf(hour) === 'offPeak' ? 1 + policy.offPeakBias : 1;
      const slots = Math.floor(s.portsOnline * policy.throughput * bias);
      const charged = Math.min(s.chargeQueue, slots);
      s.chargeQueue -= charged;
      totals.charged += charged;
    });

    // Detect abnormal conditions on the resulting state (main flow 18).
    const hourEvents = [];
    next.forEach((s) => {
      const ratio = s.available / s.fleet;
      const parkRatio = s.parkingTotal ? s.parkingUsed / s.parkingTotal : 0;
      const forcedFull = active.some((c) => c.hubId === s.id && c.type === 'fullHub');
      if (forcedFull) s.parkingUsed = s.parkingTotal;
      if (ratio < SHORTAGE_RATIO && s.open) {
        hourEvents.push({ type: 'shortage', hubId: s.id });
        totals.shortageHours += 1;
      }
      if (forcedFull || parkRatio >= FULL_RATIO) hourEvents.push({ type: 'fullHub', hubId: s.id });
    });
    active
      .filter((c) => c.start === t && c.type !== 'fullHub')
      .forEach((c) => hourEvents.push({ type: c.type, hubId: c.hubId, caseId: c.id }));
    next.forEach((s) => {
      s.incidents = hourEvents.filter((e) => e.hubId === s.id && e.type !== 'shortage').length;
    });
    // Shortage repeats every hour it lasts; only its first hour goes in the event log.
    hourEvents
      .filter((e) => e.type !== 'shortage' || !frames.at(-1)?.events.some((p) => p.type === 'shortage' && p.hubId === e.hubId))
      .forEach((e) => events.push({ ...e, t }));

    frames.push({ t, day: day + 1, hour, hubs: next, trips: departures, moves, forecast: planned.forecast, events: hourEvents });
    inbound = departures;
    landing = moves;
    state = next;
  }

  return { initial, frames, events, totals, unmetByHub, unmetByHubHour, dispatch: { moves: allMoves, blocked: blockedMoves }, recommendations: recommend(hubs, frames) };
}

/** Rule-based recommendations from where shortages and full hubs piled up (main flow 22). */
export function recommend(hubs, frames) {
  const byHub = hubs.map((hub) => {
    const shortage = frames.filter((f) => f.events.some((e) => e.type === 'shortage' && e.hubId === hub.id));
    const full = frames.filter((f) => f.events.some((e) => e.type === 'fullHub' && e.hubId === hub.id)).length;
    const hours = shortage.map((f) => f.hour);
    const worstHour = hours.length ? mode(hours) : null;
    return { hub, shortage: shortage.length, full, worstHour };
  });
  const recs = [];
  const short = [...byHub].sort((a, b) => b.shortage - a.shortage).filter((h) => h.shortage > 0);
  const surplus = [...byHub].sort((a, b) => a.shortage - b.shortage || b.hub.fleet - a.hub.fleet);
  short.slice(0, 3).forEach((s) => {
    const donor = surplus.find((d) => d.hub.id !== s.hub.id && d.shortage < s.shortage);
    if (!donor) return;
    const move = Math.max(2, Math.round(s.hub.fleet * 0.2));
    const before = String((s.worstHour + 23) % 24).padStart(2, '0');
    recs.push({
      kind: 'rebalance',
      title: `Move ${move} vehicles ${donor.hub.name} → ${s.hub.name} before ${before}:00`,
      detail: `${s.hub.name} ran short for ${s.shortage} h, most often around ${String(s.worstHour).padStart(2, '0')}:00.`,
    });
  });
  byHub
    .filter((h) => h.full >= 3)
    .slice(0, 2)
    .forEach((h) => recs.push({ kind: 'parking', title: `Add overflow parking at ${h.hub.name}`, detail: `Parking was full for ${h.full} h.` }));
  if (!recs.length) recs.push({ kind: 'ok', title: 'No action needed', detail: 'The network stayed balanced for the whole run.' });
  return recs;
}

function mode(values) {
  const counts = {};
  values.forEach((v) => (counts[v] = (counts[v] ?? 0) + 1));
  return Number(Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]);
}

/**
 * Hub states at a fractional time (e.g. 37.4 = day 2, 13:24). Numbers interpolate between the
 * end of the previous hour and the end of this one, so the map moves smoothly at any speed.
 */
export function stateAt(run, time) {
  const index = Math.min(Math.floor(time), run.frames.length - 1);
  const frac = Math.min(1, time - index);
  const from = index === 0 ? run.initial : run.frames[index - 1].hubs;
  const to = run.frames[index].hubs;
  return to.map((end, i) => {
    const start = from[i];
    const lerp = (key) => Math.round(start[key] + (end[key] - start[key]) * frac);
    return { ...end, available: lerp('available'), parkingUsed: lerp('parkingUsed'), portsOnline: frac < 0.5 ? start.portsOnline : end.portsOnline };
  });
}

export function partialTotals(run, upTo) {
  const frames = run.frames.slice(0, upTo);
  return {
    hours: frames.length,
    shortageHours: frames.reduce((a, f) => a + f.events.filter((e) => e.type === 'shortage').length, 0),
    incidents: run.events.filter((e) => e.t < upTo && e.type !== 'shortage').length,
    trips: frames.reduce((a, f) => a + f.trips.reduce((b, tr) => b + tr.count, 0), 0),
    peakUtil: frames.reduce(
      (peak, f) =>
        f.hubs.reduce((p, s) => {
          const util = s.parkingTotal ? s.parkingUsed / s.parkingTotal : 0;
          return util > p.value ? { value: util, at: f.t } : p;
        }, peak),
      { value: 0, at: 0 },
    ),
  };
}

// ---------------------------------------------------------------------------
// Targeted 3-State What-if Scenarios (UC-14: Metro Surge & Full Parking)
// ---------------------------------------------------------------------------

/** Bounding box covering Khu đô thị ĐHQG-HCM (Làng Đại học) & Thủ Đức metro corridor. */
export const LANG_DAI_HOC_BOUNDS = [
  [10.842, 106.762],
  [10.896, 106.824],
];

export function isInLangDaiHoc(hub) {
  return (
    hub.lat >= LANG_DAI_HOC_BOUNDS[0][0] &&
    hub.lat <= LANG_DAI_HOC_BOUNDS[1][0] &&
    hub.lng >= LANG_DAI_HOC_BOUNDS[0][1] &&
    hub.lng <= LANG_DAI_HOC_BOUNDS[1][1]
  );
}

export const SCENARIO_TYPES = {
  METRO_SURGE: {
    id: 'METRO_SURGE',
    label: 'Metro demand surge',
    shortLabel: 'Metro surge',
    description: 'Peak-hour passenger surge at a transit hub depletes available vehicles and creates unserved demand.',
  },
  HUB_FULL_PARKING: {
    id: 'HUB_FULL_PARKING',
    label: 'Full parking capacity',
    shortLabel: 'Full parking',
    description: 'Target hub reaches 100% parking occupancy while incoming returns and private vehicles continue arriving.',
  },
};

export function distanceKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const formatDist = (km) => (km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)} km`);

function cloneHubs(hubs, scale = 1) {
  const k = Math.max(1, Number(scale) || 1);
  return hubs.map((h) => ({
    ...h,
    fleet: h.fleet * k,
    vehiclesAvailable: h.vehiclesAvailable * k,
    parkingTotal: h.parkingTotal * k,
    parkingUsed: Math.min(h.parkingTotal * k, h.parkingUsed * k),
    simTone: null,
    simLabel: null,
  }));
}

function summarizeState(hubs, extra = {}) {
  const fleet = hubs.reduce((a, h) => a + h.fleet, 0);
  const available = hubs.reduce((a, h) => a + h.vehiclesAvailable, 0);
  const parkingTotal = hubs.reduce((a, h) => a + h.parkingTotal, 0);
  const parkingUsed = hubs.reduce((a, h) => a + h.parkingUsed, 0);
  const stressedCount = hubs.filter(
    (h) =>
      h.simTone === 'stressed' ||
      isShort(h) ||
      (h.parkingTotal > 0 && h.parkingUsed / h.parkingTotal >= 0.95),
  ).length;
  return {
    fleet,
    available,
    parkingTotal,
    parkingUsed,
    parkingPct: parkingTotal ? Math.round((parkingUsed / parkingTotal) * 100) : 0,
    stressedCount,
    unservedStudents: 0,
    blockedArrivals: 0,
    ...extra,
  };
}

/**
 * Runs an isolated 3-state What-if simulation (Baseline -> Stressed -> Coordinated)
 * on a cloned snapshot without mutating live resources.
 */
export function runScenarioSimulation(
  snapshot,
  { scenarioType, targetHubId, intensity, timeWindow = '07:00 – 09:00', campusOnly = true, fleetScale = 1 },
) {
  const sourceHubs = (snapshot.hubs ?? []).filter((h) => h.status !== 'DEACTIVATED');
  const campusHubs = campusOnly ? sourceHubs.filter(isInLangDaiHoc) : sourceHubs;
  const activeHubs = campusHubs.length >= 2 ? campusHubs : sourceHubs;

  const baselineHubs = cloneHubs(activeHubs, fleetScale);
  const targetBase = baselineHubs.find((h) => h.id === targetHubId) ?? baselineHubs[0];
  if (!targetBase) return null;

  const baselineState = {
    hubs: baselineHubs,
    flows: [],
    metrics: summarizeState(baselineHubs),
  };

  const stressedHubs = cloneHubs(baselineHubs);
  const recommendations = [];
  const flows = [];

  if (scenarioType === 'METRO_SURGE') {
    const demand = Math.max(1, Number(intensity) || 20);
    const sTarget = stressedHubs.find((h) => h.id === targetBase.id);
    const served = Math.min(sTarget.vehiclesAvailable, demand);
    const unserved = Math.max(0, demand - served);

    sTarget.vehiclesAvailable -= served;
    sTarget.fleet = Math.max(sTarget.vehiclesAvailable, sTarget.fleet - served);
    sTarget.parkingUsed = Math.max(0, sTarget.parkingUsed - served);
    sTarget.simTone = 'stressed';
    sTarget.simLabel = unserved > 0 ? `Short ${unserved}` : `${sTarget.vehiclesAvailable} left`;

    // Riders leaving target hub ride to nearby campus/study hubs, occupying bays there
    const destinations = stressedHubs
      .filter((h) => h.id !== sTarget.id)
      .sort((a, b) => distanceKm(sTarget, a) - distanceKm(sTarget, b));
    if (destinations.length > 0 && served > 0) {
      let left = served;
      destinations.forEach((d, idx) => {
        if (left <= 0) return;
        const share = idx === destinations.length - 1 ? left : Math.ceil(left / 2);
        const add = Math.min(share, Math.max(0, d.parkingTotal - d.parkingUsed));
        d.parkingUsed += add;
        d.fleet += add;
        d.vehiclesAvailable += add;
        left -= add;
      });
    }

    const stressedState = {
      hubs: stressedHubs,
      flows: [],
      metrics: summarizeState(stressedHubs, { unservedStudents: unserved }),
    };

    // Recommendation Engine: pull surplus vehicles from nearest hubs keeping donors safe
    const coordinatedHubs = cloneHubs(stressedHubs);
    const cTarget = coordinatedHubs.find((h) => h.id === targetBase.id);
    const beforeTargetAvail = cTarget.vehiclesAvailable;

    const donors = coordinatedHubs
      .filter((h) => h.id !== cTarget.id && h.vehiclesAvailable > 1)
      .sort((a, b) => {
        const utilA = a.parkingTotal ? a.parkingUsed / a.parkingTotal : 0;
        const utilB = b.parkingTotal ? b.parkingUsed / b.parkingTotal : 0;
        if (Math.abs(utilB - utilA) > 0.01) return utilB - utilA;
        return distanceKm(cTarget, a) - distanceKm(cTarget, b);
      });

    const excessNeeded = donors.reduce((sum, d) => {
      const shortageRatio = (d.settings?.shortageBelow ?? DEFAULT_SETTINGS.shortageBelow) / 100;
      const keepSafe = Math.max(1, Math.ceil(d.fleet * Math.max(shortageRatio, 0.25)));
      const spare = Math.max(0, d.vehiclesAvailable - keepSafe);
      const excessParking = Math.max(0, d.parkingUsed - Math.floor(d.parkingTotal * 0.93));
      return sum + Math.min(spare, excessParking);
    }, 0);

    const minSafeTarget = Math.max(1, Math.ceil(targetBase.fleet * 0.3));
    let needed =
      unserved > 0
        ? unserved + Math.ceil(targetBase.fleet * 0.2)
        : Math.max(0, minSafeTarget - cTarget.vehiclesAvailable);
    needed = Math.max(needed, excessNeeded, Math.max(0, minSafeTarget - cTarget.vehiclesAvailable));
    const maxReceivableBays = Math.max(0, cTarget.parkingTotal - cTarget.parkingUsed);
    needed = Math.min(needed, maxReceivableBays);

    let totalMoved = 0;
    const movesByDonor = new Map();
    const applyMove = (donor, qty) => {
      if (qty <= 0) return;
      donor.vehiclesAvailable -= qty;
      donor.fleet = Math.max(donor.vehiclesAvailable, donor.fleet - qty);
      donor.parkingUsed = Math.max(0, donor.parkingUsed - qty);

      cTarget.vehiclesAvailable += qty;
      cTarget.fleet += qty;
      cTarget.parkingUsed = Math.min(cTarget.parkingTotal, cTarget.parkingUsed + qty);
      needed -= qty;
      totalMoved += qty;
      movesByDonor.set(donor.id, (movesByDonor.get(donor.id) ?? 0) + qty);
    };

    // Pass 1: pull excess above 92% parking utilization so overloaded neighbors drop out of risk too
    for (const donor of donors) {
      if (needed <= 0) break;
      const shortageRatio = (donor.settings?.shortageBelow ?? DEFAULT_SETTINGS.shortageBelow) / 100;
      const keepSafe = Math.max(1, Math.ceil(donor.fleet * Math.max(shortageRatio, 0.25)));
      const spare = Math.max(0, donor.vehiclesAvailable - keepSafe);
      const excessParking = Math.max(0, donor.parkingUsed - Math.floor(donor.parkingTotal * 0.92));
      const qty = Math.min(spare, excessParking, needed);
      applyMove(donor, qty);
    }

    // Pass 2: if still needed, pull evenly across nearest remaining donors keeping each safe
    for (let i = 0; i < donors.length && needed > 0; i += 1) {
      const donor = donors[i];
      const shortageRatio = (donor.settings?.shortageBelow ?? DEFAULT_SETTINGS.shortageBelow) / 100;
      const keepSafe = Math.max(1, Math.ceil(donor.fleet * Math.max(shortageRatio, 0.25)));
      const spare = Math.max(0, donor.vehiclesAvailable - keepSafe);
      const slice = Math.ceil(needed / (donors.length - i));
      const qty = Math.min(spare, slice, needed);
      applyMove(donor, qty);
    }

    for (const donor of donors) {
      const qty = movesByDonor.get(donor.id) ?? 0;
      if (qty <= 0) continue;
      const beforeDonorAvail = stressedHubs.find((h) => h.id === donor.id)?.vehiclesAvailable ?? (donor.vehiclesAvailable + qty);
      donor.simTone = 'coordinated';
      donor.simLabel = `Sent ${qty} (${beforeDonorAvail} → ${donor.vehiclesAvailable})`;

      const dist = distanceKm(donor, cTarget);
      recommendations.push({
        id: `REC-MOVE-${donor.id}-${cTarget.id}`,
        type: 'REDISTRIBUTE_VEHICLES',
        fromHubId: donor.id,
        fromHubName: donor.name,
        toHubId: cTarget.id,
        toHubName: cTarget.name,
        quantity: qty,
        distanceKm: dist,
        message: `Move ${qty} e-bikes from ${donor.name} (${donor.code}) → ${cTarget.name} (${cTarget.code}) (${formatDist(dist)}) before ${timeWindow.split('–')[0].trim()}.`,
      });
      flows.push({
        from: donor.id,
        to: cTarget.id,
        kind: 'rebalance',
        quantity: qty,
        label: `Move ${qty} e-bikes`,
      });
    }

    const unservedAfter = Math.max(0, unserved - totalMoved);
    cTarget.simTone = unservedAfter > 0 && totalMoved === 0 ? 'stressed' : 'coordinated';
    cTarget.simLabel =
      totalMoved > 0 ? `+${totalMoved} bikes (${beforeTargetAvail} → ${cTarget.vehiclesAvailable})` : 'Balanced';

    const coordinatedState = {
      hubs: coordinatedHubs,
      flows,
      metrics: summarizeState(coordinatedHubs, { unservedStudents: unservedAfter }),
    };

    return {
      scenarioType,
      targetHubId: targetBase.id,
      targetHubName: targetBase.name,
      intensity: demand,
      timeWindow,
      fleetScale,
      baselineState,
      stressedState,
      coordinatedState,
      recommendations,
    };
  }

  // Scenario 2: HUB_FULL_PARKING
  const incoming = Math.max(1, Number(intensity) || 15);
  const sTarget = stressedHubs.find((h) => h.id === targetBase.id);
  sTarget.parkingUsed = sTarget.parkingTotal;
  sTarget.simTone = 'stressed';
  sTarget.simLabel = `${sTarget.parkingTotal}/${sTarget.parkingTotal} · FULL`;

  const stressedState = {
    hubs: stressedHubs,
    flows: [],
    metrics: summarizeState(stressedHubs, { blockedArrivals: incoming }),
  };

  const coordinatedHubs = cloneHubs(stressedHubs);
  const cTarget = coordinatedHubs.find((h) => h.id === targetBase.id);

  // Step 1: Evacuate idle shared vehicles from target hub to nearby hubs with free bays
  const nearbyHubs = coordinatedHubs
    .filter((h) => h.id !== cTarget.id)
    .sort((a, b) => distanceKm(cTarget, a) - distanceKm(cTarget, b));

  const alertRatio = (cTarget.settings?.capacityAlert ?? DEFAULT_SETTINGS.capacityAlert) / 100;
  const targetSafeCap = Math.floor(cTarget.parkingTotal * alertRatio);
  let needToFree = Math.min(cTarget.vehiclesAvailable, Math.max(1, cTarget.parkingUsed - targetSafeCap));
  let evacuated = 0;

  for (const evacDest of nearbyHubs) {
    if (needToFree <= 0) break;
    const safeNeighborCap = Math.max(evacDest.parkingUsed, Math.floor(evacDest.parkingTotal * 0.94));
    const destFree = Math.max(0, safeNeighborCap - evacDest.parkingUsed);
    const evacQty = Math.min(needToFree, destFree);
    if (evacQty <= 0) continue;

    const beforeDestAvail = stressedHubs.find((h) => h.id === evacDest.id)?.vehiclesAvailable ?? evacDest.vehiclesAvailable;
    const beforeDestUsed = stressedHubs.find((h) => h.id === evacDest.id)?.parkingUsed ?? evacDest.parkingUsed;

    cTarget.vehiclesAvailable -= evacQty;
    cTarget.fleet = Math.max(cTarget.vehiclesAvailable, cTarget.fleet - evacQty);
    cTarget.parkingUsed = Math.max(0, cTarget.parkingUsed - evacQty);

    evacDest.vehiclesAvailable += evacQty;
    evacDest.fleet += evacQty;
    evacDest.parkingUsed = Math.min(evacDest.parkingTotal, evacDest.parkingUsed + evacQty);
    evacDest.simTone = 'coordinated';
    evacDest.simLabel = `Vehicles ${beforeDestAvail}→${evacDest.vehiclesAvailable} · Bays ${beforeDestUsed}→${evacDest.parkingUsed}/${evacDest.parkingTotal}`;
    needToFree -= evacQty;
    evacuated += evacQty;

    const dist = distanceKm(cTarget, evacDest);
    recommendations.push({
      id: `REC-EVAC-${cTarget.id}-${evacDest.id}`,
      type: 'REDISTRIBUTE_VEHICLES',
      fromHubId: cTarget.id,
      fromHubName: cTarget.name,
      toHubId: evacDest.id,
      toHubName: evacDest.name,
      quantity: evacQty,
      distanceKm: dist,
      message: `Evacuate ${evacQty} idle shared vehicles from ${cTarget.name} → ${evacDest.name} (${formatDist(dist)}) to free ${evacQty} parking bays.`,
    });
    flows.push({
      from: cTarget.id,
      to: evacDest.id,
      kind: 'rebalance',
      quantity: evacQty,
      label: `Move ${evacQty} e-bikes`,
    });
  }

  // Step 2: Redirect incoming arrivals to nearby hubs with safe free parking capacity
  let remainingIncoming = incoming;
  let redirected = 0;
  for (const neighbor of nearbyHubs) {
    if (remainingIncoming <= 0) break;
    const redirectCapRatio = Math.max(0.94, (neighbor.settings?.redirectAt ?? DEFAULT_SETTINGS.redirectAt) / 100);
    const safeMax = Math.max(neighbor.parkingUsed, Math.floor(neighbor.parkingTotal * redirectCapRatio));
    const freeSlots = Math.max(0, safeMax - neighbor.parkingUsed);
    const qty = Math.min(remainingIncoming, freeSlots);
    if (qty <= 0) continue;

    const baseNeighborUsed = stressedHubs.find((h) => h.id === neighbor.id)?.parkingUsed ?? neighbor.parkingUsed;
    const beforeNeighborAvail = stressedHubs.find((h) => h.id === neighbor.id)?.vehiclesAvailable ?? neighbor.vehiclesAvailable;
    neighbor.parkingUsed += qty;
    neighbor.simTone = 'coordinated';
    const hadEvacBikes = neighbor.vehiclesAvailable !== beforeNeighborAvail;
    neighbor.simLabel = hadEvacBikes
      ? `Vehicles ${beforeNeighborAvail}→${neighbor.vehiclesAvailable} · Bays ${baseNeighborUsed}→${neighbor.parkingUsed}/${neighbor.parkingTotal}`
      : `+${qty} arrivals · Bays ${baseNeighborUsed}→${neighbor.parkingUsed}/${neighbor.parkingTotal}`;
    remainingIncoming -= qty;
    redirected += qty;

    const dist = distanceKm(cTarget, neighbor);
    recommendations.push({
      id: `REC-REDIRECT-${cTarget.id}-${neighbor.id}`,
      type: 'REDIRECT_USERS',
      fromHubId: cTarget.id,
      fromHubName: cTarget.name,
      toHubId: neighbor.id,
      toHubName: neighbor.name,
      quantity: qty,
      distanceKm: dist,
      message: `Redirect ${qty} incoming arrivals from ${cTarget.name} to ${neighbor.name} (${formatDist(dist)} away, ${freeSlots} safe bays free).`,
    });
    flows.push({
      from: cTarget.id,
      to: neighbor.id,
      kind: 'redirect',
      quantity: qty,
      label: `Redirect ${qty} users`,
    });
  }

  // Absorb any leftover arrivals only if target hub actually freed bays below alert threshold
  const targetFreeAfterEvac = Math.max(0, targetSafeCap - cTarget.parkingUsed);
  const absorbed = Math.min(remainingIncoming, targetFreeAfterEvac);
  cTarget.parkingUsed += absorbed;
  remainingIncoming -= absorbed;

  const targetPct = cTarget.parkingTotal ? Math.round((cTarget.parkingUsed / cTarget.parkingTotal) * 100) : 0;
  cTarget.simTone = targetPct >= 95 ? 'stressed' : 'coordinated';
  cTarget.simLabel =
    evacuated > 0
      ? `${cTarget.parkingUsed}/${cTarget.parkingTotal} bays (${evacuated} freed · ${targetPct}%)`
      : `${cTarget.parkingUsed}/${cTarget.parkingTotal} bays (${targetPct}%)`;

  const coordinatedState = {
    hubs: coordinatedHubs,
    flows,
    metrics: summarizeState(coordinatedHubs, { blockedArrivals: remainingIncoming }),
  };

  return {
    scenarioType,
    targetHubId: targetBase.id,
    targetHubName: targetBase.name,
    intensity: incoming,
    timeWindow,
    fleetScale,
    baselineState,
    stressedState,
    coordinatedState,
    recommendations,
    summary: { evacuated, redirected, blockedAfter: remainingIncoming },
  };
}
