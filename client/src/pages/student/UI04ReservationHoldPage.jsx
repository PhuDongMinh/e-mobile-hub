import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import VehicleSummary from '../../components/student/VehicleSummary.jsx';
import { Modal } from '../../components/ui/BottomSheet.jsx';
import Button from '../../components/ui/Button.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { vehicleType } from '../../services/hubService.js';
import {
  cancelReservation,
  clearActiveHoldCache,
  fetchActiveHold,
  fetchReservationDetail,
  getActiveHold,
} from '../../services/reservationService.js';
// ADDED: Use accelerated simulation clock hook so TIME LEFT matches GlobalStatusBar & server clock
import { useNow } from '../../services/studentStore.js';

function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function DetailRow({ label, children }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-hub-ink-muted">{label}</span>
      <span className="leading-[1.3] font-medium text-hub-ink">{children}</span>
    </div>
  );
}

export default function UI04ReservationHoldPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params] = useSearchParams();
  const requestedId = params.get('id');

  const [hold, setHold] = useState(() => state?.hold ?? getActiveHold());
  const [loading, setLoading] = useState(() => !(state?.hold ?? getActiveHold()));
  // CHANGED: Use shared accelerated simulation clock instead of local Date.now()
  const now = useNow(1000);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelFailed, setCancelFailed] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const hydrate = useCallback(async () => {
    setLoading(true);
    try {
      const fresh = requestedId ? await fetchReservationDetail(requestedId) : await fetchActiveHold();
      setHold(fresh && fresh.status === 'CONFIRMED' ? fresh : null);
    } catch {
      setHold((current) => current ?? null);
    } finally {
      setLoading(false);
    }
  }, [requestedId]);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const remaining = hold ? hold.expiresAt - now : 0;
  const expired = Boolean(hold && remaining <= 0);

  if (loading && !hold) {
    return (
      <>
        {/* CHANGED: add onBack button to Reservation hold screens */}
        <StudentTopBar title="Reservation" onBack={() => navigate('/student/reservations')} />
        <div className="flex flex-1 flex-col gap-3 p-4">
          <p className="text-sm text-hub-ink-muted">Loading active reservation…</p>
        </div>
      </>
    );
  }

  if (!hold) {
    return (
      <>
        <StudentTopBar title="Reservation" onBack={() => navigate('/student/reservations')} />
        <div className="flex flex-1 flex-col items-center gap-3 px-6 pt-10 text-center">
          <p className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">No active reservation</p>
          <p className="text-sm text-hub-ink-muted">Find an available vehicle to start a reservation.</p>
          <Button size="sm" onClick={() => navigate('/student/search')}>
            Find a vehicle
          </Button>
        </div>
      </>
    );
  }

  const { vehicle, pickupHub } = hold;
  const reservationId = hold.reservationId ?? hold.id;
  const label = `${vehicleType(vehicle).label} ${vehicle.code}`;
  const clock = formatClock(remaining);

  const cancel = async () => {
    setCancelling(true);
    try {
      await cancelReservation(reservationId);
      navigate('/student/search', { replace: true });
    } catch {
      setConfirmCancel(false);
      setCancelFailed(true);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      {/* CHANGED: add onBack button and hub-scroll thin scrollbar */}
      <StudentTopBar title="Reservation" onBack={() => navigate('/student/reservations')} />
      <div className="hub-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-4">
        {cancelFailed && <Toast>Couldn’t cancel reservation — try again</Toast>}

        <section
          className={`flex items-center justify-between gap-3 rounded-[20px] border p-4 ${
            expired ? 'border-hub-unavailable' : 'border-hub-reserved'
          }`}
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2
              className={`font-display text-lg leading-[1.25] font-semibold ${expired ? 'text-hub-unavailable' : 'text-hub-ink'}`}
            >
              {expired ? 'Reservation expired' : 'Vehicle held for you'}
            </h2>
            <p className="text-xs text-hub-ink-muted">
              {expired ? 'The vehicle was released.' : 'Pick it up before time runs out.'}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-0.5" role="timer" aria-live="off">
            <span className="text-xs leading-[1.3] font-medium text-hub-ink-muted">{expired ? 'EXPIRED' : 'TIME LEFT'}</span>
            <span
              className={`font-display text-2xl leading-[1.2] font-semibold tabular-nums ${
                expired ? 'text-hub-unavailable' : 'text-hub-primary-deep'
              }`}
            >
              {clock}
            </span>
          </div>
        </section>

        <VehicleSummary vehicle={vehicle} tone={expired ? 'unavailable' : 'reserved'} badge={expired ? 'Unavailable' : 'Reserved'} />

        <section className="flex flex-col gap-2.5 rounded-[18px] border border-hub-border p-3.5">
          <DetailRow label="Pickup hub">{pickupHub.name}</DetailRow>
          <DetailRow label="Vehicle code">{vehicle.code}</DetailRow>
          <DetailRow label="Reservation">{String(reservationId).slice(0, 8)}</DetailRow>
        </section>

        {expired ? (
          <>
            <p className="text-[13px] text-hub-ink-muted">
              This reservation is no longer valid. Choose another available vehicle to continue.
            </p>
            <Button
              onClick={() => {
                clearActiveHoldCache();
                navigate('/student/search');
              }}
            >
              Find another vehicle
            </Button>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <h3 className="text-[15px] font-medium text-hub-ink">How to pick up</h3>
              {[
                `Go to ${pickupHub.name}.`,
                `Enter the vehicle code on ${label}.`,
                'Unlock the vehicle before the timer ends.',
              ].map((step, i) => (
                <div key={step} className="flex items-center gap-2.5">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-hub-map text-xs leading-[1.3] font-medium text-hub-available">
                    {i + 1}
                  </span>
                  <span className="text-xs text-hub-ink">{step}</span>
                </div>
              ))}
            </div>
            <Link
              to="/student/pickup"
              className="flex h-[42px] w-full items-center justify-center rounded-full bg-hub-primary px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-primary-active"
            >
              Enter vehicle code
            </Link>
            <Button variant="destructive" className="!h-[42px]" onClick={() => setConfirmCancel(true)}>
              Cancel reservation
            </Button>
          </>
        )}
      </div>

      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)} labelledBy="cancel-title">
        <h2 id="cancel-title" className="font-display text-xl font-semibold text-hub-ink">
          Cancel reservation?
        </h2>
        <p className="text-base text-hub-ink-muted">{label} will be released for another student.</p>
        <div className="flex gap-3">
          <Button variant="secondary" className="!h-10 flex-1" onClick={() => setConfirmCancel(false)}>
            Keep it
          </Button>
          <Button variant="destructive" className="!h-10 flex-1" loading={cancelling} onClick={cancel}>
            Cancel reservation
          </Button>
        </div>
      </Modal>
    </>
  );
}
