import { Link, useNavigate } from 'react-router-dom';
import { EmptyState, InfoRow, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { getActiveTrip } from '../../services/reservationService.js';
import { useNow, useStoreVersion } from '../../services/studentStore.js';
import { elapsedMinutes, listTrips, tripBattery, vehicleLabel } from '../../services/tripService.js';
import { dayName, fmtDuration, fmtTime } from '../../utils/time.js';

const short = (name) => name.replace(/ Hub$/, '');

function TripRow({ trip, now }) {
  const sameDay = dayName(trip.startedAt, now);
  return (
    <li>
      <Link
        to={`/student/trip/${trip.id}`}
        className="flex w-full items-center gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4 active:bg-hub-divider"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="truncate text-sm leading-[1.4] font-medium text-hub-ink">
            {short(trip.pickupHub.name)} → {trip.returnHub.name}
          </span>
          <span className="text-xs text-hub-ink-muted">
            {sameDay} · {fmtTime(trip.startedAt)}–{fmtTime(trip.endedAt)} · {fmtDuration(trip.durationMinutes)}
          </span>
        </span>
        <span className="shrink-0 text-[13px] font-medium text-hub-ink">{trip.distanceKm.toFixed(1)} km</span>
      </Link>
    </li>
  );
}

// 29 — Trip (Active + History / History Only).
export default function UI07ActiveTripReturnPage() {
  const navigate = useNavigate();
  const now = useNow(15 * 1000);
  useStoreVersion();
  const trip = getActiveTrip();
  const history = listTrips();

  return (
    <>
      <StudentTopBar title="Trip" />
      <PageBody>
        {trip && (
          <section className="flex flex-col gap-3 rounded-[20px] border border-hub-primary-deep bg-[#eefbec] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base leading-[1.3] font-medium text-hub-primary-deep">Trip in progress</h2>
              <StatusBadge tone="available">In progress</StatusBadge>
            </div>
            <div className="flex items-center gap-3">
              <Icon name="bike" size={24} />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="truncate text-[15px] font-medium text-hub-ink">{vehicleLabel(trip.vehicle)}</p>
                <p className="truncate text-xs text-hub-ink-muted">
                  Started at {trip.pickupHub.name} · {fmtTime(trip.startedAt)}
                </p>
              </div>
            </div>
            <InfoRow label="Elapsed time">{fmtDuration(elapsedMinutes(trip, now))}</InfoRow>
            <InfoRow label="Current battery">{tripBattery(trip, now)}%</InfoRow>
            {trip.destinationHub && <InfoRow label="Return to">{trip.destinationHub.name}</InfoRow>}
            <Button className="!h-10" onClick={() => navigate('/student/trip/return')}>
              Return vehicle
            </Button>
          </section>
        )}

        {history.length > 0 ? (
          <>
            {trip ? (
              <h2 className="pt-2 font-display text-base leading-[1.3] font-medium text-hub-ink">Recent trips</h2>
            ) : (
              <div className="flex flex-col gap-1">
                <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Recent trips</h2>
                <p className="text-[13px] text-hub-ink-muted">Your completed journeys appear here.</p>
              </div>
            )}
            <ul className="flex flex-col gap-3">
              {history.map((t) => (
                <TripRow key={t.id} trip={t} now={now} />
              ))}
            </ul>
          </>
        ) : (
          !trip && (
            <EmptyState icon="trip" title="No trips yet" hint="Pick up a shared vehicle to start a trip. Completed journeys appear here.">
              <Link
                to="/student/search"
                className="rounded-full bg-hub-divider px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-neutral-pressed"
              >
                Find a vehicle
              </Link>
            </EmptyState>
          )
        )}
      </PageBody>
    </>
  );
}
