import { useNavigate } from 'react-router-dom';
import VehicleSummary from '../../../components/student/VehicleSummary.jsx';
import Button from '../../../components/ui/Button.jsx';
import ErrorMark from './components/ErrorMark.jsx';

export default function PickupFailure({ failure, vehicle, pickupHub, onBack }) {
  const navigate = useNavigate();

  return (
    <>
      <ErrorMark />
      <h2 className="font-display text-[22px] font-semibold text-hub-unavailable">{failure.title}</h2>
      <p className="px-3.5 text-sm text-hub-ink-muted">{failure.body(vehicle)}</p>
      <VehicleSummary
        vehicle={vehicle}
        tone={failure.tone ?? 'unavailable'}
        badge={failure.badge ?? 'Unavailable'}
        detail={failure.detail(vehicle)}
      />
      {failure.alert && (
        <div className="flex w-full flex-col gap-1 rounded-[18px] bg-hub-unavailable-bg p-3.5 text-left">
          <p className="text-[13px] font-medium text-hub-unavailable">{failure.alert}</p>
          <p className="text-xs text-hub-ink-muted">Choose a different vehicle or enter another code.</p>
        </div>
      )}
      <div className="flex w-[300px] max-w-full flex-col gap-3">
        <Button onClick={() => (failure.toHub ? navigate(`/student/hub/${pickupHub.id}`) : onBack())}>{failure.primary}</Button>
        <Button variant="secondary" className="!h-11" onClick={() => navigate('/student/search')}>
          Back to Explore
        </Button>
      </div>
    </>
  );
}
