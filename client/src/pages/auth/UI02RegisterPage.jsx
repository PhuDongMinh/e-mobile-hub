import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout, { CardEyebrow } from '../../components/auth/AuthLayout.jsx';
import Button from '../../components/ui/Button.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { register } from '../../services/authService.js';

const UNIVERSITY_EMAIL = /^[a-zA-Z0-9._%+-]+@(hcmut\.edu\.vn|hcmussh\.edu\.vn)$/;
const STUDENT_ID = /^\d{7}$/;

const SUBTITLES = {
  idle: 'Register with your university identity to access the mobility network.',
  emailTaken: 'That email is already linked to a Hub Explorer account.',
  emailDomain: 'Register with the university email linked to your student ID.',
  studentId: 'Verify the student ID issued by your university.',
  password: 'Choose a stronger password to protect your account.',
  offline: 'Your details are safe. Reconnect to continue.',
};

function validate({ email, studentId, password, confirmPassword }) {
  if (!UNIVERSITY_EMAIL.test(email)) {
    return { field: 'email', subtitle: 'emailDomain', message: 'Use your @hcmut.edu.vn or @hcmussh.edu.vn email.' };
  }
  if (!STUDENT_ID.test(studentId)) return { field: 'studentId', message: 'Enter a valid 7-digit student ID.' };
  if (password.length < 8 || !/\d/.test(password)) {
    return { field: 'password', message: 'Use 8+ characters with at least one number.' };
  }
  if (password !== confirmPassword) return { field: 'confirmPassword', message: 'Passwords do not match.' };
  return null;
}

export default function UI02RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', studentId: '', password: '', confirmPassword: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    if (error?.field === field || error?.field === 'offline') setError(null);
  };

  const fieldError = (field) => (error?.field === field ? error.message : undefined);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const values = { ...form, email: form.email.trim(), studentId: form.studentId.trim() };
    const invalid = validate(values);
    if (invalid) {
      setError(invalid);
      return;
    }

    setSubmitting(true);
    try {
      await register({
        email: values.email,
        studentId: values.studentId,
        password: values.password,
        fullName: values.email.split('@')[0],
      });
      navigate('/login', { replace: true, state: { email: values.email } });
    } catch (err) {
      if (!err.status) setError({ field: 'offline' });
      else if (err.code === 'EMAIL_ALREADY_EXISTS') {
        setError({ field: 'email', subtitle: 'emailTaken', message: 'An account already uses this email.' });
      } else {
        setError({ field: 'email', subtitle: 'emailDomain', message: 'Use your @hcmut.edu.vn or @hcmussh.edu.vn email.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle={SUBTITLES[error?.subtitle ?? error?.field] ?? SUBTITLES.idle}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
        <CardEyebrow>REGISTER</CardEyebrow>
        {error?.field === 'offline' && <Toast>No connection. Check your network and try again.</Toast>}
        <TextField
          label="UNIVERSITY EMAIL"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="name@hcmut.edu.vn"
          value={form.email}
          error={fieldError('email')}
          onChange={update('email')}
        />
        <TextField
          label="STUDENT ID"
          name="studentId"
          inputMode="numeric"
          placeholder="Enter your student ID"
          value={form.studentId}
          error={fieldError('studentId')}
          onChange={update('studentId')}
        />
        <TextField
          label="PASSWORD"
          type="password"
          name="password"
          autoComplete="new-password"
          placeholder="Create a password"
          value={form.password}
          error={fieldError('password')}
          onChange={update('password')}
        />
        <TextField
          label="CONFIRM PASSWORD"
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={form.confirmPassword}
          error={fieldError('confirmPassword')}
          onChange={update('confirmPassword')}
        />
        <Button type="submit" loading={submitting}>
          Create account
        </Button>
        <Link to="/login" className="text-center text-[13px] font-medium whitespace-pre-wrap text-hub-primary-deep">
          {'Already have an account?  Sign in'}
        </Link>
        <p className="text-center text-xs text-hub-ink-muted">
          {error?.field === 'password' ? 'Add uppercase, lowercase and a number.' : 'Use at least 8 characters, including a number.'}
        </p>
      </form>
    </AuthLayout>
  );
}
