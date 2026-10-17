import { useNavigate } from 'react-router-dom';
import VehicleSummary from '../../../components/student/VehicleSummary.jsx';
import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import { vehicleType } from '../../../services/hubService.js';
import { MIN_BATTERY } from './verifyCode.js';

export default function PickupSuccess({ kind, vehicle, pickupHub }) {
  const navigate = useNavigate();
  const label = `${vehicleType(vehicle).label} ${vehicle.code}`;

  return (
    <>
      <div className="flex size-20 items-center justify-center rounded-full bg-hub-map font-display text-4xl font-semibold text-hub-available">
        ✓
      </div>
      <h2 className="font-display text-[22px] font-semibold text-hub-ink">
        {kind === 'reservedPickup' ? 'Vehicle unlocked' : 'Pickup successful'}
      </h2>
      <p className="px-3.5 text-sm text-hub-ink-muted">
        {kind === 'reservedPickup'
          ? `Your reservation was verified. ${label} is ready to ride.`
          : 'The vehicle was available and your trip has started.'}
      </p>
      <VehicleSummary vehicle={vehicle} tone="available" badge="Available" />
      <div className="flex w-full flex-col gap-2.5 rounded-[18px] border border-hub-border p-3.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-hub-ink-muted">Pickup hub</span>
          <span className="leading-[1.3] font-medium text-hub-ink">{pickupHub.name}</span>
        </div>
      </div>
      <div className="flex w-full items-center gap-3 rounded-[20px] border border-hub-reserved p-4 text-left">
        <Icon name="charger" size={24} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Charge if needed</p>
          <p className="text-xs text-hub-ink-muted">
            {vehicle.currentBatterySoc}% battery. For a longer trip, request charging at a hub before the battery runs low.
          </p>
        </div>
      </div>
      {kind === 'directPickup' && (
        <div className="flex w-full items-center gap-3 rounded-[20px] border border-hub-primary-deep p-4 text-left">
          <Icon name="activity" size={24} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Notifications on</p>
            <p className="text-xs text-hub-ink-muted">We’ll notify you if battery drops below {MIN_BATTERY}%.</p>
          </div>
        </div>
      )}
      <div className="flex w-[300px] max-w-full flex-col gap-3">
        <Button onClick={() => navigate('/student/trip')}>View active trip</Button>
        <Button variant="secondary" className="!h-11" onClick={() => navigate('/student/search')}>
          Done
        </Button>
      </div>
    </>
  );
}
