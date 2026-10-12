import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthLayout, { CardEyebrow } from '../../components/auth/AuthLayout.jsx';
import Button from '../../components/ui/Button.jsx';
import TextField from '../../components/ui/TextField.jsx';
import { requestPasswordReset } from '../../services/authService.js';

const SUBTITLES = {
  idle: "Enter your university email and we'll send a secure recovery link.",
  sent: 'Your recovery request was accepted.',
  notFound: "We couldn't find an account for that university email.",
};

export default function UI01ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('idle');
  const [submitting, setSubmitting] = useState(false);

  const sendLink = async () => {
    setSubmitting(true);
    try {
      await requestPasswordReset(email.trim());
      setStatus('sent');
    } catch {
      setStatus('notFound');
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'sent') {
    return (
      <AuthLayout title="Reset your password" subtitle={SUBTITLES.sent}>
        <div className="flex flex-col items-center gap-3.5 text-center">
          <div className="flex size-[72px] items-center justify-center rounded-full bg-hub-map font-display text-4xl font-semibold text-hub-available">
            ✓
          </div>
          <h2 className="font-display text-[22px] font-semibold text-hub-ink">Check your email</h2>
          <p className="text-sm text-hub-ink-muted">We sent a recovery link to {email.trim()}.</p>
          <p className="text-xs text-hub-ink-muted">The link expires in 15 minutes.</p>
          <Link
            to="/login"
            className="flex h-11 w-full items-center justify-center rounded-full bg-hub-primary px-4 py-2 text-[13px] font-medium text-hub-ink"
          >
            Back to sign in
          </Link>
          <Button variant="secondary" loading={submitting} onClick={sendLink}>
            Resend link
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password" subtitle={SUBTITLES[status]} cardOffset={30}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          sendLink();
        }}
      >
        <CardEyebrow>RECOVERY EMAIL</CardEyebrow>
        <TextField
          label="UNIVERSITY EMAIL"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="student@hcmut.edu.vn"
          required
          value={email}
          error={status === 'notFound' ? 'No account exists for this email.' : undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            if (status === 'notFound') setStatus('idle');
          }}
        />
        <Button type="submit" loading={submitting}>
          Send recovery link
        </Button>
        <Link to="/login" className="text-center text-[13px] font-medium text-hub-primary-deep">
          Back to sign in
        </Link>
      </form>
    </AuthLayout>
  );
}
