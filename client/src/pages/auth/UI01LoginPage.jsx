import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthLayout, { CardEyebrow } from '../../components/auth/AuthLayout.jsx';
import Button from '../../components/ui/Button.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { HOME_BY_ROLE, login } from '../../services/authService.js';

const SUBTITLES = {
  idle: 'Sign in with your university account to reserve, ride and charge.',
  invalid: 'Check your university email and password, then try again.',
  // ADDED: Dedicated message for 5xx backend/database errors
  server: 'The server is temporarily unavailable. Please try again in a moment.',
  offline: 'Your account is safe. Reconnect to continue.',
};

export default function UI01LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email ?? '');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('idle');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { user } = await login(email.trim(), password);
      navigate(HOME_BY_ROLE[user.role] ?? '/student/search', { replace: true });
    } catch (error) {
      // CHANGED: Distinguish 5xx server/DB errors from 401 invalid credentials
      if (!error?.status) setStatus('offline');
      else if (error.status >= 500) setStatus('server');
      else setStatus('invalid');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle={SUBTITLES[status]}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <CardEyebrow>SIGN IN</CardEyebrow>
        {status === 'offline' && <Toast>No connection. Check your network and try again.</Toast>}
        {status === 'server' && <Toast>Server error (500). Please check the database/backend and try again.</Toast>}
        <TextField
          label="UNIVERSITY EMAIL"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="student@hcmut.edu.vn"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="PASSWORD"
          type="password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          required
          value={password}
          error={status === 'invalid' ? 'Email or password is incorrect.' : undefined}
          onChange={(e) => {
            setPassword(e.target.value);
            if (status === 'invalid') setStatus('idle');
          }}
        />
        <Link to="/forgot-password" className="text-right text-[13px] font-medium text-hub-primary-deep">
          Forgot password?
        </Link>
        <Button type="submit" loading={submitting}>
          {status === 'offline' ? 'Try again' : 'Sign in'}
        </Button>
        <Link to="/register" className="text-center text-[13px] font-medium whitespace-pre-wrap text-hub-primary-deep">
          {'New to Hub Explorer?  Create account'}
        </Link>
        <p className="text-center text-xs text-hub-ink-muted">Use the same university email linked to your student ID.</p>
      </form>
    </AuthLayout>
  );
}
