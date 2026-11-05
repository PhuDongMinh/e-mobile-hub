import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SYSTEM_ERROR_EVENT } from '../../services/apiClient.js';
import { logout } from '../../services/authService.js';
import { Modal } from '../ui/BottomSheet.jsx';
import Button from '../ui/Button.jsx';

// 34 — System Dialog: Connection Lost · Server Error · Session Expired.
const DIALOGS = {
  connection: {
    title: 'Connection lost',
    body: 'Check Wi-Fi or mobile data, then try again.',
    cancel: 'Cancel',
    confirm: 'Try again',
  },
  server: {
    title: 'Server unavailable',
    body: 'Something went wrong on our side. Please try again later.',
    cancel: 'Close',
    confirm: 'Try again',
  },
  session: {
    title: 'Session expired',
    body: 'Sign in again to continue using the student portal.',
    confirm: 'Sign in',
  },
};

// After a dialog is dismissed, the same kind stays quiet for a while so one outage doesn't re-open it on every request.
const QUIET_MS = 15 * 1000;

export default function SystemDialog() {
  const navigate = useNavigate();
  const [kind, setKind] = useState(null);
  const dismissedAt = useRef({});

  useEffect(() => {
    const show = (next) => {
      if (Date.now() - (dismissedAt.current[next] ?? 0) < QUIET_MS) return;
      setKind((current) => (current === 'session' ? current : next));
    };
    const onError = (e) => show(e.detail?.kind);
    const onOffline = () => show('connection');
    window.addEventListener(SYSTEM_ERROR_EVENT, onError);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener(SYSTEM_ERROR_EVENT, onError);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (!kind) return null;
  const dialog = DIALOGS[kind];

  const close = () => {
    dismissedAt.current[kind] = Date.now();
    setKind(null);
  };

  const confirm = () => {
    if (kind === 'session') {
      logout();
      setKind(null);
      navigate('/login', { replace: true });
      return;
    }
    // Reload the current screen so it fetches again.
    window.location.reload();
  };

  return (
    <Modal open onClose={kind === 'session' ? undefined : close} labelledBy="system-dialog-title">
      <h2 id="system-dialog-title" className="font-display text-lg leading-[1.3] font-semibold text-hub-ink">
        {dialog.title}
      </h2>
      <p className="text-base leading-[1.45] text-hub-ink-muted">{dialog.body}</p>
      <div className="flex gap-3">
        {dialog.cancel && (
          <Button variant="secondary" className="!h-10 flex-1" onClick={close}>
            {dialog.cancel}
          </Button>
        )}
        <Button className="!h-10 flex-1" onClick={confirm}>
          {dialog.confirm}
        </Button>
      </div>
    </Modal>
  );
}
