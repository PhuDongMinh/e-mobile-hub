import { useState } from 'react';
import StudentTopBar from '../../../components/student/StudentTopBar.jsx';
import { getActiveHold, getActiveTrip } from '../../../services/reservationService.js';
import TripStatusBar from './components/TripStatusBar.jsx';
import { FAILURES } from './failures.js';
import PickupError from './PickupError.jsx';
import PickupFailure from './PickupFailure.jsx';
import PickupForm from './PickupForm.jsx';
import PickupSuccess from './PickupSuccess.jsx';
import { isSuccessKind, verifyCode } from './verifyCode.js';

export default function UI06PickupPage() {
  const [entryCode, setEntryCode] = useState(() => getActiveHold()?.vehicle.code ?? '');
  const [result, setResult] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const verify = async (code) => {
    setVerifying(true);
    try {
      setResult({ code, ...(await verifyCode(code)) });
    } catch {
      setResult({ code, kind: 'error' });
    } finally {
      setVerifying(false);
    }
  };

  const backToEntry = () => {
    setEntryCode(result.code);
    setResult(null);
  };

  if (!result) {
    return <PickupForm initialCode={entryCode} verifying={verifying} onVerify={verify} />;
  }

  const { kind, code, vehicle, pickupHub } = result;
  const isSuccess = isSuccessKind(kind);
  const trip = isSuccess ? getActiveTrip() : null;

  let body;
  if (isSuccess) {
    body = <PickupSuccess kind={kind} vehicle={vehicle} pickupHub={pickupHub} />;
  } else if (FAILURES[kind]) {
    body = <PickupFailure failure={FAILURES[kind]} vehicle={vehicle} pickupHub={pickupHub} onBack={backToEntry} />;
  } else {
    body = <PickupError kind={kind} code={code} verifying={verifying} onRetry={() => verify(code)} onBack={backToEntry} />;
  }

  return (
    <>
      <StudentTopBar title="Pickup result" onBack={backToEntry} />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-4 pt-5 pb-4 text-center">{body}</div>
      {trip && <TripStatusBar trip={trip} />}
    </>
  );
}
