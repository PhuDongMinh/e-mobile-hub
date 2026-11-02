import { useSyncExternalStore } from 'react';

// System Operator state that has no backend endpoint yet (dispatch orders, incident triage,
// charging policies, hub edits). Kept in localStorage so the SO flows work end to end;
// every mutation also appends an audit entry, which is what SO-07 Audit log lists.
const KEY = 'emh:so:store:v2';
const ACTOR = 'Trần Quốc Minh';

const SEED = {
  hubEdits: {}, // hubId -> partial hub fields (name, address, status, settings…)
  addedHubs: [],
  addedCharging: [], // charging points created in SO-02C
  chargingEdits: {}, // charging point id -> { status, note }
  orders: [],
  // incident id -> { severity, type, status, team, locked, note }; the demo network starts with three already with maintenance.
  incidents: {
    'INC-2039': { severity: 'CRITICAL', type: 'Vehicle fault', status: 'IN_PROGRESS', team: 'Team B', locked: true },
    'INC-2038': { severity: 'CRITICAL', type: 'Charging fault', status: 'IN_PROGRESS', team: 'Team A', locked: true },
    'INC-2036': { severity: 'HIGH', type: 'Parking sensor', status: 'ASSIGNED', team: 'Team B', locked: true },
  },
  // Smart-charging policies (SO-05). `hubs: []` = all hubs; the default policy fills every hour no scoped policy covers.
  policies: [
    { id: 'balanced', name: 'Balanced', version: 2, status: 'active', isDefault: true, hubs: [], start: 0, end: 24, days: 'Every day', rules: [{ key: 'battery', value: 20 }, { key: 'reservation' }, { key: 'fifo' }], editedAt: '2026-09-02T10:00:00', editedBy: 'Trần Quốc Minh' },
    { id: 'evening-peak', name: 'Evening peak priority', version: 3, status: 'active', hubs: ['HUB-02', 'HUB-05'], start: 16, end: 20, days: 'Mon–Fri', rules: [{ key: 'reservation', value: 60 }, { key: 'battery', value: 15 }, { key: 'private' }], editedAt: '2026-09-12T09:30:00', editedBy: 'Trần Quốc Minh' },
    { id: 'night-fill', name: 'Night fill', version: 1, status: 'draft', hubs: [], start: 22, end: 6, days: 'Every day', rules: [{ key: 'fleet', value: 90 }, { key: 'defer', value: 5 }], editedAt: '2026-09-18T21:05:00', editedBy: 'Trần Quốc Minh' },
  ],
  audit: [],
  seq: { order: 320, audit: 1 },
};

let state = load();
const listeners = new Set();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved ? { ...SEED, ...saved, seq: { ...SEED.seq, ...saved.seq } } : structuredClone(SEED);
  } catch {
    return structuredClone(SEED);
  }
}

function commit(next) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the change still applies for this session.
  }
  listeners.forEach((fn) => fn());
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const getSoState = () => state;
export const useSoStore = (select = (s) => s) => select(useSyncExternalStore(subscribe, getSoState, getSoState));

/** Applies `change(draft)` and records it in the audit log. */
export function act({ action, target, detail, module }, change) {
  const draft = structuredClone(state);
  change?.(draft);
  draft.audit.unshift({
    id: `AUD-${String(draft.seq.audit).padStart(5, '0')}`,
    at: new Date().toISOString(),
    actor: ACTOR,
    role: 'System Operator',
    module,
    action,
    target,
    detail,
  });
  draft.seq.audit += 1;
  commit(draft);
}

export function nextOrderCode() {
  return `RDO-${state.seq.order + 1}`;
}

export function resetSoStore() {
  commit(structuredClone(SEED));
}
