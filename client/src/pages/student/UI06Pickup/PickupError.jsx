import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Toast from '../../../components/ui/Toast.jsx';
import ErrorMark from './components/ErrorMark.jsx';

export default function PickupError({ kind, code, verifying, onRetry, onBack }) {
  const notFound = kind === 'notFound';

  return (
    <>
      {kind === 'error' && <Toast>Connection or server error</Toast>}
      <ErrorMark />
      <h2 className="font-display text-[22px] font-semibold text-hub-unavailable">
        {notFound ? 'Vehicle code not found' : 'Couldn’t verify vehicle'}
      </h2>
      <p className="px-3.5 text-sm text-hub-ink-muted">
        {notFound
          ? 'Check the code on the vehicle label and enter it again.'
          : 'The server could not validate this code. Your reservation is unchanged.'}
      </p>
      <div className="flex w-full items-start gap-3 rounded-[18px] bg-hub-map p-3.5 text-left">
        <Icon name="help" size={24} />
        <p className="text-[13px] text-hub-ink-muted">{notFound ? 'No vehicle matches this code.' : `Code ${code} could not be validated.`}</p>
      </div>
      <div className="flex w-[300px] max-w-full flex-col gap-3">
        {notFound ? (
          <Button onClick={onBack}>Enter code again</Button>
        ) : (
          <>
            <Button loading={verifying} onClick={onRetry}>
              Try again
            </Button>
            <Button variant="secondary" className="!h-11" onClick={onBack}>
              Enter code manually
            </Button>
          </>
        )}
      </div>
    </>
  );
}
