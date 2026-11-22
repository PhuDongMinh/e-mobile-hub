import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { REPORT_STATUS, listReports } from '../../services/incidentService.js';
import { dayName } from '../../utils/time.js';

// 27 — My Incident Reports.
export default function UI10MyReportsPage() {
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [status, setStatus] = useState('loading');

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const items = await listReports();
      setReports(items);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <StudentTopBar title="My reports" onBack={() => navigate(-1)} />
      <PageBody>
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Incident reports</h2>
          <p className="text-[13px] text-hub-ink-muted">Track updates from the operations team.</p>
        </div>
        {status === 'error' ? (
          <>
            <Toast>Couldn’t load incident reports</Toast>
            <Button size="sm" onClick={load}>
              Try again
            </Button>
          </>
        ) : status === 'loading' ? (
          <p className="text-sm text-hub-ink-muted">Loading reports…</p>
        ) : reports.length === 0 ? (
          <EmptyState icon="help" title="No reports yet" hint="Report a broken vehicle, charger or parking bay and follow its progress here." />
        ) : (
          <ul className="flex flex-col gap-3">
            {reports.map((r) => {
              const s = REPORT_STATUS[r.status] ?? REPORT_STATUS.REPORTED;
              return (
                <li key={r.recordId ?? r.id} className="flex items-center gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4">
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <p className="truncate text-sm leading-[1.4] font-medium text-hub-ink">
                      {r.id} · {r.equipmentName}
                    </p>
                    <p className="truncate text-xs text-hub-ink-muted">
                      {dayName(r.createdAt)} · {r.hubName} · {r.issueType}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[13px] font-medium ${s.className}`}>{s.label}</span>
                </li>
              );
            })}
          </ul>
        )}
        <Button variant={reports.length ? 'secondary' : 'primary'} className="!h-10" onClick={() => navigate('/student/incidents')}>
          Report an incident
        </Button>
      </PageBody>
    </>
  );
}
