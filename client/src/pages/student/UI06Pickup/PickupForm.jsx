import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StudentTopBar from '../../../components/student/StudentTopBar.jsx';
import Button from '../../../components/ui/Button.jsx';
import TextField from '../../../components/ui/TextField.jsx';
import { CODE_FORMAT } from './verifyCode.js';

export default function PickupForm({ initialCode, verifying, onVerify }) {
  const navigate = useNavigate();
  const [code, setCode] = useState(initialCode);
  const [formatError, setFormatError] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    const normalized = code.trim().toUpperCase();
    if (!CODE_FORMAT.test(normalized)) {
      setFormatError(true);
      return;
    }
    onVerify(normalized);
  };

  return (
    <>
      <StudentTopBar title="Enter vehicle code" onBack={() => navigate(-1)} />
      <form className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-6 pb-4" onSubmit={handleSubmit} noValidate>
        <h2 className="font-display text-xl font-semibold text-hub-ink">Enter the code printed on the vehicle</h2>
        <p className="text-[13px] text-hub-ink-muted">
          {formatError ? 'Check the code and try again.' : 'The code is printed on the label on the vehicle, for example EB-2041.'}
        </p>
        <TextField
          label="VEHICLE CODE"
          name="vehicleCode"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="Enter code, e.g. EB-2041"
          value={code}
          error={formatError ? 'Use the complete code, for example EB-2041' : undefined}
          onChange={(e) => {
            setCode(e.target.value);
            setFormatError(false);
          }}
        />
        <Button type="submit" loading={verifying}>
          Verify vehicle
        </Button>
      </form>
    </>
  );
}
