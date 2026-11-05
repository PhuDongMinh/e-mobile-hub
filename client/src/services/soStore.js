import { useSyncExternalStore } from 'react';

// Operations state that has no backend endpoint yet (dispatch orders, incident triage, charging
// policies, hub edits, hub-operator stock, maintenance task progress). One store shared by the SO, HO
// and MT workspaces so each side sees the others' actions; kept in localStorage and synced across tabs.
// Every mutation also appends an audit entry, which is what SO-07 Audit log lists.
const KEY = 'emh:so:store:v3';
const ACTOR = 'Trần Quốc Minh';

const today = (hm) => {
  const d = new Date();
  const [h, m] = hm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const SO_NAME = 'Trần Quốc Minh';
const BATTERY = [92, 88, 85, 84, 81, 79, 77, 76, 74, 72, 70, 68, 66, 64, 61, 58, 55, 43, 24, 18];

const SEED = {
  hubEdits: {}, // hubId -> partial hub fields (name, address, status, settings…)
  addedHubs: [],
  addedCharging: [], // charging points created in SO-02C
  chargingEdits: {}, // charging point id -> { status, note }
  // Seeded orders touching HUB-03, whose Hub Operator workspace (HO-02) answers them.
  orders: [
    {
      code: 'RDO-319', fromId: 'HUB-03', toId: 'HUB-02', kind: 'E-bike', qty: 14, moved: 0, status: 'awaiting', operator: 'Lê Văn Tài',
      due: '15:10', note: 'HUB-02 drops below 15% around 15:10. Send e-bikes above 50% battery if you can.',
      createdAt: today('14:34'), updatedAt: today('14:34'),
      history: [{ at: today('14:34'), text: 'Sent to Lê Văn Tài for acceptance', who: `${SO_NAME} · System Operator` }],
    },
    {
      code: 'RDO-318', fromId: 'HUB-03', toId: 'HUB-05', kind: 'E-bike', qty: 12, moved: 0, status: 'transit', operator: 'Lê Văn Tài',
      due: '14:45', eta: '14:40', locked: true, van: 'Van 59-X4 118.02 · Phạm Minh Khoa (HUB-05)', picked: ['V-0321', 'V-0332'],
      acceptedAt: '14:07', dispatchedAt: '14:22', createdAt: today('14:05'), updatedAt: today('14:22'),
      history: [
        { at: today('14:05'), text: 'Sent to Lê Văn Tài for acceptance', who: `${SO_NAME} · System Operator` },
        { at: today('14:07'), text: 'Accepted by Lê Văn Tài', who: 'You' },
        { at: today('14:22'), text: '12 e-bikes dispatched · van 59-X4', who: 'You' },
      ],
    },
    {
      code: 'RDO-311', fromId: 'HUB-01', toId: 'HUB-03', kind: 'E-bike', qty: 6, moved: 6, status: 'completed', operator: 'Phạm Hoàng Nam',
      acceptedAt: '08:43', dispatchedAt: '08:55', deliveredAt: '09:20', createdAt: today('08:40'), updatedAt: today('09:20'),
      history: [
        { at: today('08:40'), text: 'Order created', who: `${SO_NAME} · System Operator` },
        { at: today('08:43'), text: 'Accepted by HUB-01', who: 'Hub Operator · HUB-01' },
        { at: today('08:55'), text: '6 e-bikes dispatched · HUB-01 van', who: 'Hub Operator · HUB-01' },
        { at: today('09:20'), text: 'Arrival checked in · 6 of 6', who: 'You' },
      ],
    },
  ],
  // HUB-03 stock as its Hub Operator sees it (HO-01); dispatching and partial deliveries move it.
  ho: {
    available: 31, reserved: 2, charging: 3, repair: 0, parkingUsed: 30, portsOnline: 10, seen: [],
    vehicles: BATTERY.map((battery, i) => ({ id: `V-03${String(i + 1).padStart(2, '0')}`, battery })),
  },
  // Maintenance progress per incident (MT-02); the incident itself stays in `incidents`.
  tasks: {
    'INC-2039': {
      status: 'in_progress', acceptedAt: '11:40', startedAt: '11:55',
      log: [
        { at: '11:55', title: 'Started work', who: 'You', text: 'Bike moved to the workshop bay.' },
        { at: '11:40', title: 'Accepted', who: 'You', text: 'On my way — about 15 min.' },
      ],
    },
  },
  mtSeen: [],
  // Tasks Team B finished before today (MT-01 Completed tab).
  mtHistory: [
    { id: 'TASK-2037', incident: 'INC-2037', priority: 'high', title: 'Replace charging cable C-01', hub: 'Dĩ An Campus', completedAt: 'Yesterday 17:20', result: 'Cable replaced, charger tested OK.' },
    { id: 'TASK-2031', incident: 'INC-2031', priority: 'medium', title: 'Realign dock lock D-04', hub: 'Library & Learning Centre', completedAt: 'Yesterday 10:15', result: 'Lock realigned.' },
    { id: 'TASK-2029', incident: 'INC-2029', priority: 'low', title: 'Replace light at parking row B', hub: 'Dormitory Zone A', completedAt: '30 Oct 15:30', result: 'Bulb replaced.' },
  ],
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
  seq: { order: 319, audit: 1 },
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

// Another tab (e.g. the HO or MT workspace) changed the store: pick it up here too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    state = load();
    listeners.forEach((fn) => fn());
  });
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const getSoState = () => state;
export const useSoStore = (select = (s) => s) => select(useSyncExternalStore(subscribe, getSoState, getSoState));

/** Applies `change(draft)` and records it in the audit log; HO and MT pass their own actor and role. */
export function act({ action, target, detail, module, actor = ACTOR, role = 'System Operator' }, change) {
  const draft = structuredClone(state);
  change?.(draft);
  draft.audit.unshift({
    id: `AUD-${String(draft.seq.audit).padStart(5, '0')}`,
    at: new Date().toISOString(),
    actor,
    role,
    module,
    action,
    target,
    detail,
  });
  draft.seq.audit += 1;
  commit(draft);
}

/** Applies `change(draft)` without an audit entry — for per-user UI state such as read notifications. */
export function patch(change) {
  const draft = structuredClone(state);
  change(draft);
  commit(draft);
}

export function nextOrderCode() {
  return `RDO-${state.seq.order + 1}`;
}

export function resetSoStore() {
  commit(structuredClone(SEED));
}
