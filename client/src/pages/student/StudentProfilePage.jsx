import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardTitle, ConfirmDialog, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import BottomSheet from '../../components/ui/BottomSheet.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import { getSession, logout } from '../../services/authService.js';
import { clearFlowState } from '../../services/reservationService.js';

const INFO = {
  help: {
    title: 'Help and support',
    body: [
      'Vehicle won’t unlock or a charger isn’t working? Report it from Report incident so the operations team can fix it.',
      'For account or booking questions, ask the hub operator at any hub.',
    ],
  },
  privacy: {
    title: 'Privacy and terms',
    body: [
      'We use your account, bookings and trip records to run the hub network and to keep vehicles and spaces fair for everyone.',
      'Location is only used while you search for hubs and is not stored with your trips.',
    ],
  },
};

function ProfileRow({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-hub-ink-muted">{label}</span>
      <span className="truncate text-sm font-medium text-hub-ink">{value}</span>
    </div>
  );
}

function ActionRow({ label, onClick }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full cursor-pointer items-center justify-between py-3 text-left active:opacity-70">
      <span className="text-sm text-hub-ink">{label}</span>
      <span className="text-xl leading-none text-hub-ink-muted" aria-hidden="true">
        ›
      </span>
    </button>
  );
}

// 32 — Profile (Account / Logout Confirmation).
export default function StudentProfilePage() {
  const navigate = useNavigate();
  const user = getSession()?.user ?? {};
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [info, setInfo] = useState(null);

  const name = user.fullName || user.email?.split('@')[0] || 'Student';
  const signOut = () => {
    logout();
    clearFlowState();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <StudentTopBar title="Profile" />
      <PageBody>
        <Card className="!flex-row items-center">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-hub-map text-hub-ink">
            <Icon name="profile" size={26} />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="truncate font-display text-lg leading-[1.25] font-semibold text-hub-ink">{name}</p>
            <p className="text-[13px] text-hub-ink-muted">{user.studentId ? `Student ID · ${user.studentId}` : 'Student account'}</p>
          </div>
        </Card>

        <Card>
          <CardTitle>Account information</CardTitle>
          <ProfileRow label="Email" value={user.email ?? '—'} />
          {user.studentId && <ProfileRow label="Student ID" value={user.studentId} />}
          {user.faculty && <ProfileRow label="Faculty" value={user.faculty} />}
          {user.campus && <ProfileRow label="Campus" value={user.campus} />}
        </Card>

        <Card className="!gap-0 !py-1">
          <ActionRow label="My incident reports" onClick={() => navigate('/student/incidents/reports')} />
          <ActionRow label="Notification preferences" onClick={() => navigate('/student/notifications')} />
          <ActionRow label="Help and support" onClick={() => setInfo('help')} />
          <ActionRow label="Privacy and terms" onClick={() => setInfo('privacy')} />
        </Card>

        <Button variant="destructive" onClick={() => setConfirmLogout(true)}>
          Log out
        </Button>
      </PageBody>

      <ConfirmDialog
        open={confirmLogout}
        title="Log out?"
        body="You will need to sign in again to use the student portal."
        cancelLabel="Cancel"
        confirmLabel="Log out"
        onCancel={() => setConfirmLogout(false)}
        onConfirm={signOut}
      />

      <BottomSheet open={Boolean(info)} onClose={() => setInfo(null)} labelledBy="info-title">
        {info && (
          <>
            <h2 id="info-title" className="font-display text-lg font-semibold text-hub-ink">
              {INFO[info].title}
            </h2>
            {INFO[info].body.map((p) => (
              <p key={p} className="text-sm leading-[1.5] text-hub-ink-muted">
                {p}
              </p>
            ))}
            <Button variant="secondary" onClick={() => setInfo(null)}>
              Close
            </Button>
          </>
        )}
      </BottomSheet>
    </>
  );
}
