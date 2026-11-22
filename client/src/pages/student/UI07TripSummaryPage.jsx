import { useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Card, CardTitle, InfoRow, NoteCard, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { fetchTripDetail, vehicleLabel } from '../../services/tripService.js';
import { fmtDuration, fmtFullDate, fmtTime } from '../../utils/time.js';

export default function UI07TripSummaryPage({ summary = false }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { id } = useParams();

  const [trip, setTrip] = useState(() => state?.trip ?? null);
  const [status, setStatus] = useState(() => (state?.trip ? 'ready' : 'loading'));

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const data = await fetchTripDetail(id);
      setTrip(data);
      setStatus(data ? 'ready' : 'missing');
    } catch {
      setStatus('error');
    }
  }, [id]);

  useEffect(() => {
    if (!state?.trip) load();
  }, [load, state?.trip]);

  if (status === 'loading') {
    return (
      <>
        <StudentTopBar title={summary ? 'Trip summary' : 'Trip details'} onBack={summary ? undefined : () => navigate(-1)} />
        <PageBody>
          <p className="text-sm text-hub-ink-muted">Loading trip summary…</p>
        </PageBody>
      </>
    );
  }

  if (status === 'error') {
    return (
      <>
        <StudentTopBar title={summary ? 'Trip summary' : 'Trip details'} onBack={summary ? undefined : () => navigate(-1)} />
        <PageBody>
          <Toast>Couldn’t load trip details</Toast>
          <Button size="sm" onClick={load}>
            Try again
          </Button>
        </PageBody>
      </>
    );
  }

  if (!trip || status === 'missing') return <Navigate to="/student/trip" replace />;

  const returnHubName = trip.returnHub?.name ?? 'Hub';
  const pickupHubName = trip.pickupHub?.name ?? 'Hub';

  const reportIssue = () =>
    navigate(
      `/student/incidents?type=VEHICLE&equipment=${encodeURIComponent(trip.vehicle?.id ?? '')}&hub=${encodeURIComponent(trip.returnHub?.id ?? '')}`
    );

  return (
    <>
      <StudentTopBar title={summary ? 'Trip summary' : 'Trip details'} onBack={summary ? undefined : () => navigate(-1)} />
      <PageBody>
        <section className="flex flex-col gap-2.5 rounded-[20px] border border-hub-primary-deep bg-[#eefbec] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">
              {summary ? 'Trip completed' : 'Completed trip'}
            </h2>
            <StatusBadge tone="available">Completed</StatusBadge>
          </div>
          <p className="text-[15px] font-medium text-hub-ink">
            {pickupHubName} → {returnHubName}
          </p>
          <p className="text-[13px] text-hub-ink-muted">
            {fmtFullDate(trip.startedAt)} · {fmtTime(trip.startedAt)}
            {trip.endedAt ? `–${fmtTime(trip.endedAt)}` : ''}
          </p>
        </section>

        <Card className="!gap-2.5">
          <CardTitle>Trip summary</CardTitle>
          <InfoRow label="Duration">{fmtDuration(trip.durationMinutes ?? 0)}</InfoRow>
          <InfoRow label="Distance">{Number(trip.distanceKm ?? 0).toFixed(1)} km</InfoRow>
          <InfoRow label="Battery used">{trip.batteryUsed ?? 0}%</InfoRow>
          <InfoRow label="Vehicle">{vehicleLabel(trip.vehicle)}</InfoRow>
        </Card>

        <Card className="!gap-2.5">
          <CardTitle>Route</CardTitle>
          <InfoRow label="Picked up">
            {pickupHubName} · {fmtTime(trip.startedAt)}
          </InfoRow>
          <InfoRow label="Returned">
            {returnHubName}
            {trip.slot ? ` (${trip.slot})` : ''} {trip.endedAt ? `· ${fmtTime(trip.endedAt)}` : ''}
          </InfoRow>
        </Card>

        {trip.autoCharging?.triggered && (
          <NoteCard tone="info" title={`Auto-charging requested (${trip.autoCharging.sessionId ?? 'FLT'})`}>
            Vehicle battery returned at {trip.autoCharging.endBatterySoc}% (below {trip.autoCharging.thresholdPercent}%{' '}
            {trip.autoCharging.appliedPolicyName ? `under ${trip.autoCharging.appliedPolicyName}` : 'hub policy'}). Hub
            operations queued it at {trip.autoCharging.slotNumber ?? 'assigned bay'}
            {trip.autoCharging.chargerCode ? ` · ${trip.autoCharging.chargerCode}` : ''}
            {trip.autoCharging.scheduledStartTime
              ? ` starting ${fmtTime(Date.parse(trip.autoCharging.scheduledStartTime))}`
              : ''}
            . No personal reservation was added to your account.
          </NoteCard>
        )}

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
