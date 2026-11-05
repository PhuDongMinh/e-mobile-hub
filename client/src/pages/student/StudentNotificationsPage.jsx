import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import { listNotifications, markNotificationsRead, useNow, useStoreVersion } from '../../services/studentStore.js';
import { fmtAgo } from '../../utils/time.js';

// 31 — Notifications (List / Empty). Opening the screen marks everything read; the green dot
// stays on the items that were new when the screen opened.
export default function StudentNotificationsPage() {
  const navigate = useNavigate();
  useStoreVersion();
  const now = useNow(30 * 1000);
  const [freshIds] = useState(() => new Set(listNotifications().filter((n) => !n.read).map((n) => n.id)));

  useEffect(() => {
    markNotificationsRead();
  }, []);

  const items = listNotifications();

  return (
    <>
      <StudentTopBar title="Notifications" />
      <PageBody>
        {items.length === 0 ? (
          <EmptyState icon="activity" title="No notifications yet" hint="Updates about reservations, trips and charging will appear here." />
        ) : (
          <>
            <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Latest updates</h2>
            <ul className="flex flex-col gap-3">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    disabled={!n.to}
                    onClick={() => navigate(n.to)}
                    className="flex w-full items-start gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4 text-left enabled:cursor-pointer enabled:active:bg-hub-divider"
                  >
                    <span
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${freshIds.has(n.id) ? 'bg-hub-available' : 'bg-hub-border'}`}
                      aria-label={freshIds.has(n.id) ? 'New' : undefined}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-sm leading-[1.4] font-medium text-hub-ink">{n.title}</span>
                      <span className="text-xs leading-[1.45] text-hub-ink-muted">{n.body}</span>
                    </span>
                    <span className="shrink-0 text-xs text-hub-ink-subtle">{fmtAgo(n.createdAt, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </PageBody>
    </>
  );
}
