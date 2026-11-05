// UC-14 What-if engine. Runs entirely on a copy of the network snapshot (NFR-05: live data is never touched).
// All n × 24 hourly seeds and test cases are derived up front and locked before playback (main flow 7–12),
// so replaying a session, a day or an hour with the same master seed gives the same frames (A5 / A6).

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

/**
 * Plays every hour chronologically (main flow 15–21). Each frame holds the hub states at the
 * end of that hour plus the trips that departed during it, so the map can interpolate.
 */
export function runSimulation(network, { masterSeed, days, policy, cases }) {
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
    open: true,
  }));
  const initial = state.map((s) => ({ ...s }));
  let inbound = []; // trips that land at the start of the next hour
  const frames = [];
  const events = [];
  const totals = { trips: 0, unmet: 0, charged: 0, shortageHours: 0 };

  for (let t = 0; t < days * 24; t++) {
    const day = Math.floor(t / 24);
    const hour = t % 24;
    const rand = mulberry32(seeds[day][hour]);
    const active = cases.filter((c) => t >= c.start && t < c.start + c.duration);
    const next = state.map((s) => ({ ...s }));

    for (const trip of inbound) {
      const hub = next.find((s) => s.id === trip.to);
      hub.available += trip.count;
      hub.parkingUsed = Math.min(hub.parkingTotal, hub.parkingUsed + Math.round(trip.count * 0.3));
    }

    next.forEach((s) => {
      s.open = !active.some((c) => c.hubId === s.id && c.type === 'unavailable');
      const damage = active.find((c) => c.hubId === s.id && c.type === 'damagedPorts');
      s.portsOnline = damage ? Math.floor(s.portsTotal * (1 - damage.magnitude)) : s.portsTotal;
    });

    const departures = [];
    next.forEach((s, i) => {
      if (!s.open) return;
      const spike = active.find((c) => c.hubId === s.id && c.type === 'demandSpike');
      const mean = s.fleet * 0.22 * PROFILE[profileOf(hour)] * (spike ? spike.magnitude : 1);
      const wanted = poisson(rand, mean);
      const served = Math.min(wanted, s.available);
      totals.unmet += wanted - served;
      s.available -= served;
      s.parkingUsed = Math.max(0, s.parkingUsed - Math.round(served * 0.3));
      const weights = destinationWeights(hubs, hubs[i], hour, roles).map((w, j) => (next[j].open ? w : 0));
      const perDest = {};
      for (let k = 0; k < served; k++) {
        const dest = weightedPick(rand, hubs, weights) ?? hubs[i];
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

    frames.push({ t, day: day + 1, hour, hubs: next, trips: departures, events: hourEvents });
    inbound = departures;
    state = next;
  }

  return { initial, frames, events, totals, recommendations: recommend(hubs, frames) };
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
