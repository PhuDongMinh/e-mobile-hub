import { useEffect, useMemo, useState } from 'react';
import apiClient from './apiClient.js';
// ADDED: Import getSession so maintenance technician name is read dynamically from logged-in user
import { getSession } from './authService.js';
import { nowHM } from './localStore.js';
import { refreshNetwork, useNetwork } from './networkService.js';
import { act, patch, useSoStore } from './soStore.js';

// Maintenance workspace (MT-01, MT-02): Team B's view of the incidents the System Operator dispatched to it
// on SO-03. Task progress is written back next to the incident, so SO-03 sees accept / blocked / fix reported.
export const TEAM = { id: 'Team B', code: 'TEAM B', name: 'Field Maintenance', hubs: 'Vehicles & Hub Equipment' };
export const getCurrentTechnicianName = () => getSession()?.user?.fullName || 'Maintenance Technician';
export const ME = 'Maintenance Technician';
const SO = 'System Operator';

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

// ADDED: Live maintenance tasks cache hydrated from GET /api/v1/maintenance/tasks
let cachedApiTasks = null;
const apiTaskListeners = new Set();

function mapApiTaskToUi(t) {
  const sev = String(t.severity || t.priority || 'MEDIUM').toLowerCase();
  const priorityKey = PRIORITY[sev] ? sev : 'medium';
  return {
    id: t.id,
    incident: t.incidentId || t.id,
    incidentLevel: PRIORITY[priorityKey][0],
    incidentAt: t.assignedAt ? `${day(t.assignedAt)} ${hm(t.assignedAt)}` : 'Today',
    priority: priorityKey,
    title: t.title,
    hub: t.hubName || '-',
    hubCode: `${t.hubName || ''} · ${t.equipmentId || ''}`,
    assignedAt: t.assignedAt ? `${day(t.assignedAt)} ${hm(t.assignedAt)}` : 'Today',
    status: t.status || 'assigned',
    problem: t.description || t.title,
    equipment: `${t.equipmentId || '-'} · ${t.equipmentType || 'equipment'}`,
    equipmentNote: t.status === 'completed' ? 'Equipment restored to service' : 'Locked as Maintenance until repair completes',
    photos: t.photos ?? [],
    acceptedAt: t.acceptedAt ? hm(t.acceptedAt) : undefined,
    startedAt: t.startedAt ? hm(t.startedAt) : undefined,
    blockedAt: t.block?.blockedAt ? hm(t.block.blockedAt) : undefined,
    blockReason: t.block?.reason,
    blockNote: t.block?.note,
    completedAt: t.completedAt ? `${day(t.completedAt)} ${hm(t.completedAt)}` : undefined,
    result: t.result?.text ?? null,
    log: (t.activity ?? []).map((a) => ({
      at: hm(a.at),
      title: String(a.status || '').replace(/_/g, ' '),
      who: a.actorName || 'Technician',
      text: a.note || '',
    })),
    fromApi: true,
  };
}

export async function refreshMaintenanceTasks() {
  try {
    const [assigned, inProgress, completed] = await Promise.all([
      apiClient('/api/v1/maintenance/tasks?status=assigned'),
      apiClient('/api/v1/maintenance/tasks?status=in_progress'),
      apiClient('/api/v1/maintenance/tasks?status=completed'),
    ]);
    const list = [
      ...(assigned?.data ?? []),
      ...(inProgress?.data ?? []),
      ...(completed?.data ?? []),
    ].map(mapApiTaskToUi);
    cachedApiTasks = list;
    apiTaskListeners.forEach((fn) => fn(list));
    return list;
  } catch {
    return null;
  }
}

export async function fetchMaintenanceTaskDetail(taskId) {
  try {
    const res = await apiClient(`/api/v1/maintenance/tasks/${encodeURIComponent(taskId)}`);
    if (!res?.data) return null;
    const mapped = mapApiTaskToUi(res.data);
    if (cachedApiTasks) {
      const idx = cachedApiTasks.findIndex((t) => t.id === mapped.id);
      if (idx >= 0) cachedApiTasks[idx] = mapped;
      else cachedApiTasks = [mapped, ...cachedApiTasks];
      apiTaskListeners.forEach((fn) => fn([...cachedApiTasks]));
    }
    return mapped;
  } catch {
    return null;
  }
}

/** Team B tasks (hydrated from PostgreSQL GET /api/v1/maintenance/tasks with fallback to soStore). */
export function useMt(select = (s) => s) {
  const store = useSoStore();
  const network = useNetwork();
  const [apiTasks, setApiTasks] = useState(() => cachedApiTasks);

  useEffect(() => {
    const listener = (next) => setApiTasks(next);
    apiTaskListeners.add(listener);
    if (!cachedApiTasks) {
      refreshMaintenanceTasks();
    }
    return () => {
      apiTaskListeners.delete(listener);
    };
  }, []);

  const view = useMemo(() => {
    let tasks;
    if (Array.isArray(apiTasks) && apiTasks.length > 0) {
      tasks = apiTasks;
    } else {
      const hubs = Object.fromEntries((network?.hubs ?? []).map((h) => [h.id, h]));
      const live = (network?.incidents ?? []).filter((i) => i.team === TEAM.id && ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED'].includes(i.status)).map((i) => toTask(i, store.tasks[i.id], hubs));
      const history = store.mtHistory.map((t) => ({ ...t, status: 'completed', hubCode: '', log: [], photos: [], incidentLevel: PRIORITY[t.priority][0], assignedAt: t.completedAt, problem: '', equipment: '—' }));
      tasks = [...live, ...history];
    }

    const notifications = tasks
      .filter((t) => t.status === 'assigned' || t.status === 'completed')
      .map((t) => {
        const id = `${t.id}:${t.status}`;
        const title = t.status === 'assigned' ? `New task · ${t.incidentLevel}` : `${t.id} completed`;
        return { id, task: t.id, title, body: `${t.id} ${t.title} at ${t.hub}`, at: String(t.assignedAt).split(' ').pop(), unread: !store.mtSeen.includes(id) };
      });
    return { tasks, notifications };
  }, [store, network, apiTasks]);
  return select(view);
}

function mtAct(id, action, change) {
  const incId = incOf(id);
  act({ module: 'Incidents', action, target: incId, detail: `${TEAM.id} · ${id}`, actor: getCurrentTechnicianName(), role: `Maintenance · ${TEAM.id}` }, (s) => {
    const p = (s.tasks[incId] ??= { log: [] });
    change(p, s.incidents[incId] ?? (s.incidents[incId] = {}));
  });
}
const logged = (p, title, text) => p.log.unshift({ at: nowHM(), title, who: 'You', text });

export const acceptTask = (id, note) => {
  mtAct(id, 'Maintenance accepted task', (p, inc) => {
    p.status = 'accepted';
    p.acceptedAt = nowHM();
    inc.status = 'IN_PROGRESS';
    logged(p, 'Accepted', note);
  });
  apiClient(`/api/v1/maintenance/tasks/${encodeURIComponent(id)}/accept`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  })
    .then(() => refreshMaintenanceTasks())
    .catch(() => {});
};

export const startTask = (id, note) => {
  mtAct(id, 'Maintenance started work', (p, inc) => {
    logged(p, p.status === 'blocked' ? 'Resumed work' : 'Started work', note);
    p.status = 'in_progress';
    p.startedAt = nowHM();
    inc.blocked = undefined;
  });
  apiClient(`/api/v1/maintenance/tasks/${encodeURIComponent(id)}/start`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  })
    .then(() => refreshMaintenanceTasks())
    .catch(() => {});
};

export const blockTask = (id, reason, note) => {
  mtAct(id, 'Maintenance reported blocked', (p, inc) => {
    p.status = 'blocked';
    p.blockedAt = nowHM();
    p.blockReason = reason;
    p.blockNote = note;
    inc.blocked = note || reason;
    logged(p, 'Blocked', note || reason);
  });
  apiClient(`/api/v1/maintenance/tasks/${encodeURIComponent(id)}/block`, {
    method: 'POST',
    body: JSON.stringify({ reason, note }),
  })
    .then(() => refreshMaintenanceTasks())
    .catch(() => {});
};

export const completeTask = (id, result) => {
  mtAct(id, 'Maintenance reported fix', (p, inc) => {
    p.status = 'completed';
    p.completedAt = `Today ${nowHM()}`;
    p.result = result;
    inc.workDone = result;
    logged(p, 'Completed', result);
  });
  apiClient(`/api/v1/maintenance/tasks/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    body: JSON.stringify({ result }),
  })
    .then(() => Promise.all([refreshMaintenanceTasks(), refreshNetwork()]))
    .catch(() => {});
};

export function markAllRead(notifications) {
  patch((s) => {
    s.mtSeen = [...new Set([...s.mtSeen, ...notifications.map((n) => n.id)])];
  });
}
