import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Button, FormInput } from '../../components/common/index.js';
import { AuthLayout, AuthNetworkAlert } from '../../components/auth/index.js';
import { useAuth, authValidation } from '../../features/auth/index.js';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { ApiError } from '../../services/apiClient.js';


type LoginFormErrors = {
  email?: string | undefined;
  password?: string | undefined;
};

export default function LoginPage(): React.ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, loginAsDemo } = useAuth();

  // Retrieve any state passed from Registration redirect (e.g. registered email or success toast)
  const registrationSuccessMessage = (location.state as any)?.message || null;
  const prefilledEmail = (location.state as any)?.registeredEmail || 'student@hcmut.edu.vn';

  // Form states
  const [email, setEmail] = useState<string>(prefilledEmail);
  const [password, setPassword] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<LoginFormErrors>({});
  const [hasAuthError, setHasAuthError] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [showDemoDrawer, setShowDemoDrawer] = useState<boolean>(false);

  // Monitor network connectivity in real time
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Determine dynamic subtitle based on current state (Figma UX spec)
  const getSubtitle = () => {
    if (hasAuthError) {
      return 'Check your university email and password, then try again.';
    }
    return 'Sign in with your university account to ride and reserve';
  };

  // Dynamic role-based redirection after successful authentication
  const redirectByRole = (userRole: Role | string) => {
    const normalizedRole = userRole?.toString().toUpperCase();
    switch (normalizedRole) {
      case Role.STUDENT:
      case 'STUDENT':
        navigate('/student/search');
        break;
      case Role.SYSTEM_OPERATOR:
      case 'SYSTEM_OPERATOR':
        navigate('/system/network');
        break;
      case Role.HUB_OPERATOR:
      case 'HUB_OPERATOR':
        navigate('/hub/hub/hub-1');
        break;
      case Role.MAINTENANCE_STAFF:
      case 'MAINTENANCE_STAFF':
      case 'MAINTENANCE':
        navigate('/maintenance/tasks');
        break;
      default:
        navigate('/student/search');
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setHasAuthError(false);
    setFieldErrors({});

    // Client-side quick validation
    const emailErr = authValidation.validateEmail(email);
    if (emailErr) {
      setFieldErrors((prev) => ({ ...prev, email: emailErr }));
      return;
    }

    if (!password) {
      setFieldErrors((prev) => ({ ...prev, password: 'Password is required' }));
      return;
    }

    try {
      setIsLoading(true);
      const res = await login({ email: email.trim(), password });
      redirectByRole(res.user.role);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'NETWORK_ERROR') {
          setIsOffline(true);
        } else if (err.code === 'INVALID_CREDENTIALS') {
          setHasAuthError(true);
          setFieldErrors({ password: 'Email or password is incorrect.' });
        } else if (err.code === 'ACCOUNT_UNAVAILABLE') {
          setHasAuthError(true);
          setFieldErrors({ email: err.message });
        } else {
          setHasAuthError(true);
          setFieldErrors({ email: err.message });
        }
      } else {
        setHasAuthError(true);
        setFieldErrors({ password: 'An unexpected error occurred. Please try again.' });
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Quick Demo Login helper for testing and grading
  const handleQuickDemo = async (role: Role) => {
    try {
      setIsLoading(true);
      const res = await loginAsDemo(role);
      redirectByRole(res.user.role);
    } catch (err) {
      console.error('Demo login failed:', err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle={getSubtitle()}
      badgeTag="SIGN IN"
    >
      {/* Registration success feedback notice if just registered */}
      {registrationSuccessMessage && (
        <div className="w-full p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-medium flex items-center gap-2">
          <svg className="w-4 h-4 text-emerald-600 shrink-0" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
              clipRule="evenodd"
            />
          </svg>
          <span>{registrationSuccessMessage}</span>
        </div>
      )}

      {/* Network offline alert when connection is lost */}
      {isOffline && (
        <AuthNetworkAlert message="No connection. Check your network and try again." />
      )}

      {/* Main Login Form */}
      <form onSubmit={handleLoginSubmit} className="flex flex-col gap-3 w-full" noValidate>
        <FormInput
          label="UNIVERSITY EMAIL"
          type="email"
          autoComplete="email"
          placeholder="student@hcmut.edu.vn"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }}
          error={fieldErrors.email}
          disabled={isLoading}
        />

        <FormInput
          label="PASSWORD"
          type="password"
          isPassword
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={fieldErrors.password}
          disabled={isLoading}
        />

        {/* Forgot password link */}
        <div className="w-full text-right -mt-1">
          <span
            onClick={() => alert('Tính năng Forgot Password sẽ được cập nhật sau.')}
            className="text-[13px] font-medium text-(--color-primary-deep,#057A0E) hover:underline font-['Inter'] cursor-pointer"
          >
            Forgot password?
          </span>
        </div>

        {/* Submit button */}
        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isLoading}
          className="mt-1"
        >
          {isOffline ? 'Try again' : 'Sign in'}
        </Button>
      </form>

      {/* Navigation link to register */}
      <div className="w-full text-center mt-1">
        <Link
          to="/register"
          className="text-[13px] font-medium text-(--color-primary-deep,#057A0E) hover:underline font-['Inter']"
        >
          New to Hub Explorer? Create account
        </Link>
      </div>

      {/* Quick Demo Login Bar for convenience */}
      <div className="w-full pt-3 mt-2 border-t border-slate-100 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setShowDemoDrawer((prev) => !prev)}
          className="text-[11px] text-slate-400 hover:text-slate-600 font-medium cursor-pointer"
        >
          {showDemoDrawer ? 'Ẩn phím tắt Demo' : '⚡ Bật phím tắt đăng nhập nhanh (Quick Demo)'}
        </button>

        {showDemoDrawer && (
          <div className="w-full grid grid-cols-2 gap-1.5 mt-2.5">
            <button
              type="button"
              onClick={() => handleQuickDemo(Role.STUDENT)}
              disabled={isLoading}
              className="py-1 px-2 text-[11px] font-medium rounded-lg bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition-colors border border-emerald-200 cursor-pointer"
            >
              🎓 Demo Sinh Viên
            </button>
            <button
              type="button"
              onClick={() => handleQuickDemo(Role.SYSTEM_OPERATOR)}
              disabled={isLoading}
              className="py-1 px-2 text-[11px] font-medium rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 transition-colors border border-blue-200 cursor-pointer"
            >
              💻 Demo SysOp
            </button>
            <button
              type="button"
              onClick={() => handleQuickDemo(Role.HUB_OPERATOR)}
              disabled={isLoading}
              className="py-1 px-2 text-[11px] font-medium rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 transition-colors border border-amber-200 cursor-pointer"
            >
              🏢 Demo Trạm HubOp
            </button>
            <button
              type="button"
              onClick={() => handleQuickDemo(Role.MAINTENANCE_STAFF)}
              disabled={isLoading}
              className="py-1 px-2 text-[11px] font-medium rounded-lg bg-purple-50 text-purple-800 hover:bg-purple-100 transition-colors border border-purple-200 cursor-pointer"
            >
              🔧 Demo Bảo Trì
            </button>
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
