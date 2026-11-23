import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import { Button, Tag, Toast } from '../../components/operator/NetworkParts.jsx';
import SoIcon from '../../components/operator/SoIcon.jsx';
// CHANGED: Import getCurrentTechnicianName instead of static ME constant
import { acceptTask, BLOCK_REASONS, blockTask, completeTask, fetchMaintenanceTaskDetail, getCurrentTechnicianName, startTask, useMt } from '../../services/mtStore.js';
import { PriorityLabel, STATUS_TAG } from './UI17AssignedTasksPage.jsx';

// MT-02 · Task detail (UI-18): accept (UC-16) → start / report blocked (UC-17) → report result & complete (UC-18).
const PLACEHOLDER = {
  assigned: 'e.g. On my way — about 30 min',
  accepted: 'e.g. Arrived at hub, starting now',
  in_progress: 'e.g. Cable replaced, testing now',
  blocked: 'e.g. Parts arrived, resuming',
};

function Caps({ children, className = 'text-so-text-secondary' }) {
  return <p className={`text-[11px] leading-4 font-semibold tracking-[0.6px] ${className}`}>{children}</p>;
}

function Stepper({ t }) {
  const doneCount = { assigned: 1, accepted: 2, in_progress: 3, blocked: 2, completed: 4 }[t.status];
  const steps = [
    ['Assigned', t.assignedAt.replace(/^\D+/, '')],
    ['Accepted', t.acceptedAt ?? 'Waiting for you'],
    t.status === 'blocked' ? ['Blocked', t.blockedAt] : ['In progress', t.startedAt ?? '—'],
    ['Completed', t.completedAt?.replace(/^\D+/, '') ?? '—'],
  ];
  return (
    <div className="flex">
      {steps.map(([name, time], i) => {
        const blocked = t.status === 'blocked' && i === 2;
        const done = i < doneCount;
        const current = !blocked && t.status !== 'blocked' && i === doneCount;
        return (
          <div key={name} className="flex flex-1 flex-col gap-1">
            <div className="flex items-center">
              {blocked ? (
                <span className="grid size-5 place-items-center rounded-full bg-so-warning text-white">
                  <SoIcon name="triangle-alert" size={12} />
                </span>
              ) : done ? (
                <span className="grid size-5 place-items-center rounded-full bg-so-text text-white">
                  <SoIcon name="check" size={12} />
                </span>
              ) : (
                <span className={`size-5 rounded-full bg-white ${current ? 'border-2 border-so-text' : 'border-[1.5px] border-so-border-strong'}`} />
              )}
              {i < 3 && <span className={`h-0.5 flex-1 ${done ? 'bg-so-text' : 'bg-so-border'}`} />}
            </div>
            <p className={`text-[13px] leading-5 font-medium ${blocked ? 'text-so-warning' : done || current ? '' : 'text-so-text-muted'}`}>{name}</p>
            <p className="text-xs leading-4 text-so-text-muted">{time}</p>
          </div>
        );
      })}
    </div>
  );
}

// CHANGED: Make InfoCard interactive when onClick is provided (e.g. Incident detail preview modal)
function InfoCard({ icon, caps, title, sub, link, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`flex flex-1 items-start gap-2.5 rounded-so-md bg-so-subtle p-3 text-left ${onClick ? 'cursor-pointer transition-colors hover:bg-so-base' : ''}`}
    >
      <span className="text-so-text-secondary">
        <SoIcon name={icon} size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <Caps className="text-so-text-muted">{caps}</Caps>
        <p className="text-[13px] leading-5 font-medium">{title}</p>
        <p className="text-xs leading-4 text-so-text-secondary">{sub}</p>
      </div>
      {link && (
        <span className="text-so-text-muted">
          <SoIcon name="external-link" size={14} />
        </span>
      )}
    </Tag>
  );
}

function Modal({ title, text, width = 'max-w-[480px]', children, actions }) {
  return (
    <div className="fixed inset-0 z-[1100] grid place-items-center bg-so-inverse/40 px-4" role="dialog" aria-modal="true">
      {/* CHANGED: responsive modal max-width */}
      <div className={`flex w-full ${width} flex-col gap-4 rounded-so-lg bg-white p-5 shadow-2xl`}>
        <div>
          <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">{title}</h3>
          <p className="mt-1 text-[13px] leading-5 text-so-text-secondary">{text}</p>
        </div>
        {children}
        <div className="flex justify-end gap-2">{actions}</div>
      </div>
    </div>
  );
}

function BlockModal({ t, onCancel, onConfirm }) {
  const [reason, setReason] = useState(BLOCK_REASONS[0]);
  const [note, setNote] = useState('');
  const isOther = reason === 'Other';
  const trimmedNote = note.trim();
  return (
    // CHANGED: Only show NOTE textarea when "Other" is selected, and require text before marking blocked
    <Modal
      title={`Mark ${t.id} as blocked?`}
      text="Tell the System Operator what is stopping you. The task stays assigned to you."
      actions={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" disabled={isOther && !trimmedNote} onClick={() => onConfirm(reason, isOther ? trimmedNote : reason)}>
            Mark blocked
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Caps>REASON</Caps>
        {BLOCK_REASONS.map((r) => (
          <label key={r} className={`flex cursor-pointer items-center gap-2.5 rounded-so-md border px-3 py-2 text-[13px] ${reason === r ? 'border-so-text bg-so-subtle font-medium' : 'border-so-border'}`}>
            <input type="radio" name="block" checked={reason === r} onChange={() => setReason(r)} className="accent-so-text" />
            {r}
          </label>
        ))}
      </div>
      {isOther && (
        <div className="flex flex-col gap-1.5">
          <Caps>NOTE</Caps>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            autoFocus
            placeholder="Describe what is blocking you…"
            className="rounded-so-md border border-so-border-strong px-3 py-2 text-[13px] outline-none focus:border-so-text"
          />
        </div>
      )}
    </Modal>
  );
}

function ResultModal({ t, onCancel, onConfirm }) {
  const [result, setResult] = useState('');
  return (
    <Modal
      width="max-w-[520px]"
      title={`Complete ${t.id}`}
      text={`Describe what you fixed. It is saved as the maintenance result and sent to the System Operator, who reopens ${t.equipment.split(' ')[0]}.`}
      actions={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!result.trim()} onClick={() => onConfirm(result.trim())}>
            Complete task
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <p className="flex gap-1.5">
          <Caps>RESULT</Caps>
          <span className="text-xs leading-4 text-so-danger">required</span>
        </p>
        <textarea value={result} onChange={(e) => setResult(e.target.value)} rows={4} placeholder="What did you repair or replace? Is the equipment working again?" className="rounded-so-md border border-so-border-strong px-3 py-2 text-[13px] outline-none focus:border-so-text" />
        <p className="flex items-center gap-1.5 text-xs leading-4 text-so-text-muted">
          <SoIcon name="info" size={14} />
          {result.trim() ? 'Your note from the field is kept in the activity log too.' : 'Complete task stays disabled until you write the result.'}
        </p>
      </div>
    </Modal>
  );
}

export default function UI18TaskDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const t = useMt((s) => s.tasks.find((x) => x.id === id));
  const [note, setNote] = useState('');
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);

  // ADDED: Fetch live task detail & activity log from GET /api/v1/maintenance/tasks/:id
  useEffect(() => {
    if (id) fetchMaintenanceTaskDetail(id);
  }, [id]);

  const back = () => navigate(APP_ROUTES.ASSIGNED_TASKS);
  if (!t) {
    return (
      <div className="px-6 py-4 text-[13px] text-so-text-muted">
        Task {id} not found.{' '}
        <button type="button" className="font-medium text-so-primary" onClick={back}>
          Back to assigned tasks
        </button>
      </div>
    );
  }

  const [tone, label, hollow] = STATUS_TAG[t.status];
  const act = (fn, ...args) => {
    fn(t.id, ...args);
    setNote('');
  };
  const bar = {
    assigned: ['The System Operator sees your answer right away', null, ['Accept task', () => act(acceptTask, note)]],
    accepted: ['Starting work moves the task to In progress', ['Report blocked', () => setModal('block')], ['Start work', () => act(startTask, note)]],
    in_progress: ['Completing asks for the result of the repair', ['Report blocked', () => setModal('block')], ['Mark completed', () => setModal('result')]],
    blocked: ['Resuming moves the task back to In progress', null, ['Resume work', () => act(startTask, note)]],
  }[t.status];

  return (
    // CHANGED: remove rigid min-h-[780px] & stack detail + activity aside on medium screens
    <div className="flex h-full min-h-0 flex-col gap-3 px-6 py-4">
      <button type="button" onClick={back} className="flex items-center gap-1 self-start text-[13px] leading-5 font-medium text-so-text-secondary hover:text-so-text">
        <SoIcon name="chevron-left" />
        Assigned tasks
      </button>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-so-lg border border-so-border bg-white lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pt-[18px] pb-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2.5">
                <span className="text-xs text-so-text-muted">{t.id}</span>
                <PriorityLabel priority={t.priority} suffix=" priority" />
                <Tag tone={tone} hollow={hollow}>
                  {label}
                </Tag>
              </div>
              <h2 className="font-display text-2xl leading-8 font-bold tracking-[-0.3px]">{t.title}</h2>
              <p className="text-xs leading-4 text-so-text-secondary">
                {t.hub} · assigned {t.assignedAt.replace(/^\D+/, '')} by System Operator
              </p>
            </div>

            <Stepper t={t} />

            {t.status === 'blocked' && (
              <div className="flex gap-2.5 rounded-so-md border border-so-warning/40 bg-so-warning-bg px-3 py-2.5 text-so-warning">
                <SoIcon name="triangle-alert" />
                <div>
                  <p className="text-[13px] leading-5 font-medium">
                    Blocked since {t.blockedAt} — {t.blockNote || t.blockReason}
                  </p>
                  <p className="text-xs leading-4 text-so-text">The System Operator was notified. The task stays with you; resume when the part arrives.</p>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Caps>PROBLEM REPORTED</Caps>
              <p className="text-[13px] leading-5">{t.problem}</p>
            </div>

            {/* CHANGED: responsive 1-col -> 3-col info cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <InfoCard icon="building-2" caps="HUB" title={t.hub} sub={t.hubCode} />
              <InfoCard icon="plug-zap" caps="EQUIPMENT" title={t.equipment} sub={t.equipmentNote} />
              <InfoCard icon="shield-alert" caps="INCIDENT" title={`${t.incident} · ${t.incidentLevel ?? ''}`} sub={t.incidentAt} link onClick={() => setModal('incident')} />
            </div>

            {t.photos.length > 0 && (
              <div className="flex flex-col gap-2">
                <Caps>PHOTOS FROM THE REPORT · {t.photos.length}</Caps>
                <div className="flex flex-wrap gap-2">
                  {/* CHANGED: Render actual <img> preview when photo is a URL instead of overflowing raw URL text */}
                  {t.photos.map((p, idx) => {
                    const isUrl = /^(https?:\/\/|data:image\/)/i.test(String(p));
                    return isUrl ? (
                      <a
                        key={`${p}-${idx}`}
                        href={p}
                        target="_blank"
                        rel="noreferrer"
                        className="group relative block h-[76px] w-32 overflow-hidden rounded-so-md border border-so-border bg-so-subtle"
                      >
                        <img src={p} alt={`Incident photo ${idx + 1}`} className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                      </a>
                    ) : (
                      <div key={`${p}-${idx}`} className="flex h-[76px] w-32 flex-col items-center justify-center gap-1 overflow-hidden rounded-so-md border border-so-border bg-so-subtle px-2 text-so-text-muted">
                        <SoIcon name="zoom-in" size={18} />
                        <span className="max-w-full truncate text-xs">{p}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {t.status === 'completed' ? (
              <div className="flex flex-col gap-1 rounded-so-md bg-so-available-bg px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-so-available">
                  <SoIcon name="circle-check-big" size={16} />
                  <Caps className="text-so-available">RESULT</Caps>
                </p>
                <p className="text-[13px] leading-5">{t.result}</p>
                <p className="text-xs leading-4 text-so-text-secondary">
                  Reported {t.completedAt.replace(/^\D+/, '')} by {getCurrentTechnicianName()}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className="flex gap-1.5">
                  <Caps>NOTE</Caps>
                  <span className="text-xs leading-4 text-so-text-muted">optional · sent with your next update</span>
                </p>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={PLACEHOLDER[t.status]} className="h-16 resize-none rounded-so-md border border-so-border-strong bg-white px-3 py-2.5 text-[13px] leading-5 outline-none focus:border-so-text" />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-so-border px-6 py-3">
            {bar ? (
              <>
                <p className="flex-1 text-xs leading-4 text-so-text-muted">{bar[0]}</p>
                {bar[1] && <Button onClick={bar[1][1]}>{bar[1][0]}</Button>}
                <Button variant="primary" onClick={bar[2][1]}>
                  {bar[2][0]}
                </Button>
              </>
            ) : (
              <p className="flex-1 text-xs leading-4 text-so-text-muted">Read-only · the System Operator reviews the result and reopens {t.equipment.split(' ')[0]}</p>
            )}
          </div>
        </div>

        {/* CHANGED: responsive activity aside width & border */}
        <aside className="flex w-full shrink-0 flex-col gap-3.5 overflow-auto border-t border-so-border px-5 pt-[18px] pb-4 lg:w-[300px] lg:border-t-0 lg:border-l xl:w-[340px]">
          <div>
            <Caps className="text-so-text">ACTIVITY</Caps>
            <p className="text-xs leading-4 text-so-text-muted">Status changes and notes, newest first</p>
          </div>
          {t.log.map((l, i) => (
            <div key={`${l.at}-${l.title}-${i}`} className="flex gap-2.5">
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${l.title === 'Blocked' ? 'bg-so-warning' : l.title === 'Completed' ? 'bg-so-available' : l.who === 'You' ? 'bg-[#6b4fc4]' : 'bg-so-text-muted'}`} />
              <div className="min-w-0 flex-1">
                <p className="flex gap-2">
                  <span className="flex-1 text-[13px] leading-5 font-medium">{l.title}</span>
                  <span className="text-xs leading-5 text-so-text-muted">{l.at}</span>
                </p>
                <p className="text-xs leading-4 text-so-text-secondary">{l.who}</p>
                {l.text && <p className="text-[13px] leading-5">{l.text}</p>}
              </div>
            </div>
          ))}
        </aside>
      </div>

      {modal === 'incident' && (
        // ADDED: Modal preview of linked incident report when clicking the INCIDENT InfoCard
        <Modal
          title={`${t.incident} · ${t.title}`}
          text={`${t.hub} · ${t.incidentLevel ?? ''} priority · ${t.incidentAt}`}
          actions={<Button onClick={() => setModal(null)}>Close</Button>}
        >
          <div className="overflow-hidden rounded-so-md border border-so-border">
            {[
              ['Incident ID', t.incident],
              ['Hub', t.hub],
              ['Equipment', t.equipment],
              ['Status', label],
              ['Reported problem', t.problem || '—'],
            ].map(([k, v], i) => (
              <div key={k} className={`flex gap-3 px-3 py-2 text-[13px] ${i ? 'border-t border-so-border' : ''}`}>
                <span className="w-32 shrink-0 text-xs text-so-text-secondary">{k}</span>
                <span className="min-w-0 flex-1 font-medium">{v}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {modal === 'block' && (
        <BlockModal
          t={t}
          onCancel={() => setModal(null)}
          onConfirm={(reason, n) => {
            act(blockTask, reason, n || note);
            setModal(null);
          }}
        />
      )}
      {modal === 'result' && (
        <ResultModal
          t={t}
          onCancel={() => setModal(null)}
          onConfirm={(result) => {
            act(completeTask, result);
            setModal(null);
            setToast(`Result reported · ${t.id} completed`);
            setTimeout(() => setToast(null), 3500);
          }}
        />
      )}
      {toast && (
        <Toast>
          <span className="flex items-center gap-2">
            <span className="text-so-accent">
              <SoIcon name="circle-check-big" size={18} />
            </span>
            {toast}
          </span>
        </Toast>
      )}
    </div>
  );
}
