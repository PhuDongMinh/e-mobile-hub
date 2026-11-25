import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';

// 33 — Result (Success / Failure × Vehicle / Parking / Charging / Incident).
// Screens navigate here with router state: { kind, outcome, heading, body, note, primary: { label, to } }.
const KINDS = {
  vehicle: { title: 'Vehicle result', icon: 'bike' },
  parking: { title: 'Parking result', icon: 'parking' },
  charging: { title: 'Charging result', icon: 'charger' },
  incident: { title: 'Incident result', icon: 'help' },
};

export default function StudentResultPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  if (!state?.kind || !KINDS[state.kind]) return <Navigate to="/student/search" replace />;

  const kind = KINDS[state.kind];
  const success = state.outcome === 'success';

  return (
    <>
      {/* CHANGED: add onBack button and hub-scroll thin scrollbar */}
      <StudentTopBar title={kind.title} onBack={() => navigate(-1)} />
      <div className="hub-scroll flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-4 pt-[88px] pb-6 text-center">
        <div
          className={`flex size-[88px] items-center justify-center rounded-full font-display text-4xl font-semibold ${
            success ? 'bg-hub-map text-hub-available' : 'bg-hub-unavailable-bg text-hub-unavailable'
          }`}
          aria-hidden="true"
        >
          {success ? '✓' : '!'}
        </div>
        <span className="flex size-7 items-center justify-center rounded-md border-2 border-hub-ink text-hub-ink" aria-hidden="true">
          <Icon name={kind.icon} size={16} />
        </span>
        <StatusBadge tone={success ? 'available' : 'unavailable'}>{success ? 'Success' : 'Failure'}</StatusBadge>
        <h2 className="font-display text-[22px] leading-[1.25] font-semibold text-hub-ink">{state.heading}</h2>
        {state.body && <p className="px-3.5 text-sm leading-[1.45] text-hub-ink-muted">{state.body}</p>}
        {state.note && <p className="px-3.5 text-xs leading-[1.5] text-hub-ink-muted">{state.note}</p>}
        <div className="mt-2 flex w-[300px] max-w-full flex-col items-center gap-3">
          {state.primary && (
            <Button className="!h-11" onClick={() => navigate(state.primary.to, { replace: true, state: state.primary.state })}>
              {state.primary.label}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => navigate('/student/search', { replace: true })}>
            Back to Explore
          </Button>
        </div>
      </div>
    </>
  );
}
