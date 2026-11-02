import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Card, CardTitle, InfoRow, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { getTrip } from '../../services/tripService.js';
import { fmtDuration, fmtFullDate, fmtTime } from '../../utils/time.js';

// 22 — Trip Summary (right after the return, `summary`) and 30 — Trip Detail / Completed (from history).
export default function UI07TripSummaryPage({ summary = false }) {
  const navigate = useNavigate();
  const { id } = useParams();
  const trip = getTrip(id);
  if (!trip) return <Navigate to="/student/trip" replace />;

  const reportIssue = () =>
    navigate(`/student/incidents?type=VEHICLE&equipment=${encodeURIComponent(trip.vehicle.id)}&hub=${encodeURIComponent(trip.returnHub.id)}`);

  return (
    <>
      <StudentTopBar title={summary ? 'Trip summary' : 'Trip details'} onBack={summary ? undefined : () => navigate(-1)} />
      <PageBody>
        <section className="flex flex-col gap-2.5 rounded-[20px] border border-hub-primary-deep bg-[#eefbec] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">{summary ? 'Trip completed' : 'Completed trip'}</h2>
            <StatusBadge tone="available">Completed</StatusBadge>
          </div>
          <p className="text-[15px] font-medium text-hub-ink">
            {trip.pickupHub.name} → {trip.returnHub.name}
          </p>
          <p className="text-[13px] text-hub-ink-muted">
            {fmtFullDate(trip.startedAt)} · {fmtTime(trip.startedAt)}–{fmtTime(trip.endedAt)}
          </p>
        </section>

        <Card className="!gap-2.5">
          <CardTitle>Trip summary</CardTitle>
          <InfoRow label="Duration">{fmtDuration(trip.durationMinutes)}</InfoRow>
          <InfoRow label="Distance">{trip.distanceKm.toFixed(1)} km</InfoRow>
          <InfoRow label="Battery used">{trip.batteryUsed}%</InfoRow>
          <InfoRow label="Vehicle">{trip.vehicle.label}</InfoRow>
        </Card>

        <Card className="!gap-2.5">
          <CardTitle>Route</CardTitle>
          <InfoRow label="Picked up">
            {trip.pickupHub.name} · {fmtTime(trip.startedAt)}
          </InfoRow>
          <InfoRow label="Returned">
            {trip.returnHub.name}
            {trip.slot ? ` (${trip.slot})` : ''} · {fmtTime(trip.endedAt)}
          </InfoRow>
        </Card>

        <div>
          <Button size="sm" variant="secondary" onClick={reportIssue}>
            Report an issue
          </Button>
        </div>
        {summary && (
          <Button className="!h-10" onClick={() => navigate('/student/trip', { replace: true })}>
            Done
          </Button>
        )}
      </PageBody>
    </>
  );
}
