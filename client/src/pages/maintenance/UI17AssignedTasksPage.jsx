import { useNavigate, useSearchParams } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import { Tag } from '../../components/operator/NetworkParts.jsx';
import SoIcon from '../../components/operator/SoIcon.jsx';
import { PRIORITY, TEAM, useMt } from '../../services/mtStore.js';

// MT-01 · Assigned tasks (UI-17). Tabs map to GET /api/maintenance/tasks?status=assigned | in_progress | completed.
export const STATUS_TAG = {
  assigned: ['neutral', 'Assigned', true],
  accepted: ['info', 'Accepted'],
  in_progress: ['progress', 'In progress'],
  blocked: ['warning', 'Blocked'],
  completed: ['available', 'Completed'],
};

const TABS = [
  ['assigned', 'Assigned', ['assigned'], 'Sorted by priority, then oldest first · list updates live'],
  ['in_progress', 'In progress', ['accepted', 'in_progress', 'blocked'], 'Accepted, in-progress and blocked tasks · sorted by priority'],
  ['completed', 'Completed', ['completed'], 'Last 7 days · newest first'],
];

export function PriorityLabel({ priority, suffix = '' }) {
  const [label, text, dot] = PRIORITY[priority];
  return (
    <span className={`flex items-center gap-1.5 text-[13px] leading-5 font-medium ${text}`}>
      <span className={`size-2 rounded-full ${dot}`} />
      {label}
      {suffix}
    </span>
  );
}

export default function UI17AssignedTasksPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tasks = useMt((s) => s.tasks);
  const tab = TABS.find(([id]) => id === params.get('tab')) ?? TABS[0];
  const done = tab[0] === 'completed';
  const rows = tasks
    .filter((t) => tab[2].includes(t.status))
    .sort((a, b) => (done ? 0 : PRIORITY[a.priority][3] - PRIORITY[b.priority][3]));

  return (
    // CHANGED: remove rigid min-h-[780px] so page fits cleanly inside viewport
    <div className="flex h-full min-h-0 flex-col gap-3 px-6 py-4">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <h2 className="font-display text-2xl leading-8 font-bold tracking-[-0.3px]">Assigned tasks</h2>
        <p className="text-xs leading-4 text-so-text-secondary">Tasks the System Operator assigned to you · Team {TEAM.code.split(' ')[1]}</p>
      </div>

      <div className="flex gap-1 border-b border-so-border">
        {TABS.map(([id, label, statuses]) => {
          const active = id === tab[0];
          const count = tasks.filter((t) => statuses.includes(t.status)).length;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setParams({ tab: id })}
              className={`-mb-px flex items-center gap-1.5 px-3 py-2.5 text-[13px] leading-5 ${active ? 'border-b-2 border-so-primary font-medium text-so-text' : 'text-so-text-secondary'}`}
            >
              {label}
              <span className={`rounded-full px-[7px] py-px text-xs leading-4 ${active ? 'bg-so-available-bg text-so-primary' : 'bg-so-subtle text-so-text-secondary'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-so-lg border border-so-border bg-white">
        {rows.length === 0 ? (
          <div className="m-auto flex max-w-[360px] flex-col items-center gap-2 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-so-available-bg text-so-available">
              <SoIcon name="circle-check-big" size={22} />
            </span>
            <p className="font-display text-base leading-6 font-bold tracking-[-0.1px]">No new tasks</p>
            <p className="text-[13px] leading-5 text-so-text-secondary">New assignments from the System Operator show up here, and you get a notification.</p>
            <p className="text-xs text-so-text-muted">Last checked {new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · live</p>
          </div>
        ) : (
          // CHANGED: wrap table in overflow-x-auto + min-w-[740px] and shrink-0 columns to prevent horizontal clipping
          <div className="flex min-h-0 flex-1 flex-col overflow-auto">
            <div className="flex min-w-[740px] flex-1 flex-col">
              <div className="flex items-center gap-4 border-b border-so-border bg-so-subtle px-4 py-2.5 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary">
                <span className="w-[100px] shrink-0">PRIORITY</span>
                <span className="min-w-[200px] flex-1">TASK</span>
                <span className="w-[170px] shrink-0">HUB</span>
                <span className="w-[130px] shrink-0">{done ? 'COMPLETED' : 'ASSIGNED'}</span>
                <span className="w-[120px] shrink-0">STATUS</span>
                <span className="w-4 shrink-0" />
              </div>
              {rows.map((t) => {
                const [tone, label, hollow] = STATUS_TAG[t.status];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => navigate(APP_ROUTES.TASK_DETAIL.replace(':id', t.id))}
                    className="group flex items-center gap-4 border-b border-so-border px-4 py-3 text-left hover:bg-so-base"
                  >
                    <span className="w-[100px] shrink-0">
                      <PriorityLabel priority={t.priority} />
                    </span>
                    <span className="min-w-[200px] flex-1">
                      <span className="block truncate text-[13px] leading-5 font-medium">{t.title}</span>
                      <span className="block truncate text-xs leading-4 text-so-text-muted">
                        {t.id} · from {t.incident}
                      </span>
                    </span>
                    <span className="w-[170px] shrink-0 truncate text-[13px] leading-5 text-so-text-secondary">{t.hub}</span>
                    <span className="w-[130px] shrink-0 truncate text-[13px] leading-5 text-so-text-secondary">{done ? t.completedAt : t.assignedAt}</span>
                    <span className="w-[120px] shrink-0">
                      <Tag tone={tone} hollow={hollow}>
                        {label}
                      </Tag>
                    </span>
                    <span className="w-4 shrink-0 text-so-text-secondary opacity-0 group-hover:opacity-100">
                      <SoIcon name="chevron-right" />
                    </span>
                  </button>
                );
              })}
              <p className="px-4 py-3 text-xs leading-4 text-so-text-muted">{tab[3]}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
