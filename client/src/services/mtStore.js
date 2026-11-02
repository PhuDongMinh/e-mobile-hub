import { useMemo } from 'react';
import { nowHM } from './localStore.js';
import { useNetwork } from './networkService.js';
import { act, patch, useSoStore } from './soStore.js';

// Maintenance workspace (MT-01, MT-02): Team B's view of the incidents the System Operator dispatched to it
// on SO-03. Task progress is written back next to the incident, so SO-03 sees accept / blocked / fix reported.
export const TEAM = { id: 'Team B', code: 'TEAM B', name: 'Field Maintenance B', hubs: 'Mechanical · vehicles' };
export const ME = 'Phạm Minh Đức';
const SO = 'Trần Quốc Minh · System Operator';

export const PRIORITY = {
  critical: ['Critical', 'text-so-danger', 'bg-so-danger', 0],
  high: ['High', 'text-so-warning', 'bg-so-warning', 1],
  medium: ['Medium', 'text-[#2f5fc4]', 'bg-[#2f5fc4]', 2],
  low: ['Low', 'text-so-text-muted', 'bg-so-text-muted', 3],
};
export const BLOCK_REASONS = ['Missing parts or tools', 'Cannot access the equipment', 'Safety risk — needs another team', 'Other'];

const TARGET = { VEHICLE: 'vehicle', CHARGING_POINT: 'charging point', CONNECTOR: 'charging connector', PARKING_SPACE: 'parking bay' };
const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');
const day = (iso) => (new Date(iso).toDateString() === new Date().toDateString() ? 'Today' : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
export const taskId = (incId) => incId.replace(/^INC-/, 'TASK-');
const incOf = (id) => id.replace(/^TASK-/, 'INC-');

function toTask(inc, progress, hubs) {
  const status = inc.status === 'RESOLVED' ? 'completed' : progress?.status ?? (inc.status === 'IN_PROGRESS' ? 'in_progress' : 'assigned');
  const sev = (inc.severity ?? 'MEDIUM').toLowerCase();
  const assigned = inc.dispatchedAt ?? inc.reportedAt;
  return {
    id: taskId(inc.id),
    incident: inc.id,
    incidentLevel: PRIORITY[sev][0],
    incidentAt: `${inc.reporter} · ${hm(inc.reportedAt)}`,
    priority: sev,
    title: inc.title,
    hub: hubs[inc.hubId]?.name ?? inc.hubId,
    hubCode: `${inc.hubId} · ${inc.targetCode}`,
    assignedAt: `${day(assigned)} ${hm(assigned)}`,
    status,
    problem: inc.description,
    equipment: `${inc.targetCode} · ${TARGET[inc.targetType] ?? 'equipment'}`,
    equipmentNote: status === 'completed' ? 'Unavailable until SO reopens it' : inc.locked ? 'Locked as Unavailable by the System Operator' : 'Still in service',
    photos: [],
    acceptedAt: progress?.acceptedAt,
    startedAt: progress?.startedAt,
    blockedAt: progress?.blockedAt,
    blockReason: progress?.blockReason,
    blockNote: progress?.blockNote,
    completedAt: progress?.completedAt ?? (inc.closedAt && `${day(inc.closedAt)} ${hm(inc.closedAt)}`),
    result: progress?.result ?? 'Closed by the System Operator.',
    log: [...(progress?.log ?? []), { at: hm(assigned), title: 'Assigned to you', who: SO, text: inc.note ?? `From incident ${inc.id} (${PRIORITY[sev][0]}).` }],
  };
}

/** Team B tasks (from dispatched incidents + earlier history) and notifications derived from them. */
export function useMt(select = (s) => s) {
  const store = useSoStore();
  const network = useNetwork();
  const view = useMemo(() => {
    const hubs = Object.fromEntries((network?.hubs ?? []).map((h) => [h.id, h]));
    const live = (network?.incidents ?? []).filter((i) => i.team === TEAM.id && ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED'].includes(i.status)).map((i) => toTask(i, store.tasks[i.id], hubs));
    const history = store.mtHistory.map((t) => ({ ...t, status: 'completed', hubCode: '', log: [], photos: [], incidentLevel: PRIORITY[t.priority][0], assignedAt: t.completedAt, problem: '', equipment: '—' }));
    const tasks = [...live, ...history];
    const notifications = live
      .filter((t) => t.status === 'assigned' || t.status === 'completed')
      .map((t) => {
        const id = `${t.id}:${t.status}`;
        const title = t.status === 'assigned' ? `New task · ${t.incidentLevel}` : `${t.id} closed by the System Operator`;
        return { id, task: t.id, title, body: `${t.id} ${t.title} at ${t.hub}`, at: t.assignedAt.split(' ').pop(), unread: !store.mtSeen.includes(id) };
      });
    return { tasks, notifications };
  }, [store, network]);
  return select(view);
}

function mtAct(id, action, change) {
  const incId = incOf(id);
  act({ module: 'Incidents', action, target: incId, detail: `${TEAM.id} · ${id}`, actor: ME, role: `Maintenance · ${TEAM.id}` }, (s) => {
    const p = (s.tasks[incId] ??= { log: [] });
    change(p, s.incidents[incId] ?? (s.incidents[incId] = {}));
  });
}
const logged = (p, title, text) => p.log.unshift({ at: nowHM(), title, who: 'You', text });

export const acceptTask = (id, note) =>
  mtAct(id, 'Maintenance accepted task', (p, inc) => {
    p.status = 'accepted';
    p.acceptedAt = nowHM();
    inc.status = 'IN_PROGRESS';
    logged(p, 'Accepted', note);
  });

export const startTask = (id, note) =>
  mtAct(id, 'Maintenance started work', (p, inc) => {
    logged(p, p.status === 'blocked' ? 'Resumed work' : 'Started work', note);
    p.status = 'in_progress';
    p.startedAt = nowHM();
    inc.blocked = undefined;
  });

export const blockTask = (id, reason, note) =>
  mtAct(id, 'Maintenance reported blocked', (p, inc) => {
    p.status = 'blocked';
    p.blockedAt = nowHM();
    p.blockReason = reason;
    p.blockNote = note;
    inc.blocked = note || reason;
    logged(p, 'Blocked', note || reason);
  });

export const completeTask = (id, result) =>
  mtAct(id, 'Maintenance reported fix', (p, inc) => {
    p.status = 'completed';
    p.completedAt = `Today ${nowHM()}`;
    p.result = result;
    inc.workDone = result;
    logged(p, 'Completed', result);
  });

export function markAllRead(notifications) {
  patch((s) => {
    s.mtSeen = [...new Set([...s.mtSeen, ...notifications.map((n) => n.id)])];
  });
}
