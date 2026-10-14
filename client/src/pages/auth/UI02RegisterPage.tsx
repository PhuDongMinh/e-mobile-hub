import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Button, FormInput } from '../../components/common/index.js';
import { AuthLayout, AuthNetworkAlert } from '../../components/auth/index.js';
import { useAuth, authValidation } from '../../features/auth/index.js';
import { ApiError } from '../../services/apiClient.js';

export default function RegisterPage(): React.ReactElement {
  const navigate = useNavigate();
  const { register } = useAuth();

  // Form states
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [studentId, setStudentId] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [phoneNumber] = useState<string>('');

  // Error & status states
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [errorContext, setErrorContext] = useState<'email' | 'studentId' | 'password' | 'network' | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Dynamic subtitle matching Figma UX states
  const getSubtitle = () => {
    switch (errorContext) {
      case 'email':
        return 'That email is already linked to a Hub Explorer account.';
      case 'studentId':
        return 'Verify the student ID issued by your university.';
      case 'password':
        return 'Choose a stronger password to protect your account.';
      default:
        return 'Register with your university identity to access the mobility network.';
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFieldErrors({});
    setErrorContext(null);

    // Client-side validations
    const errors: Record<string, string> = {};

    const nameErr = authValidation.validateFullName(fullName);
    if (nameErr) errors.fullName = nameErr;

    const emailErr = authValidation.validateEmail(email);
    if (emailErr) {
      errors.email = emailErr;
      setErrorContext('email');
    }

    const idErr = authValidation.validateStudentId(studentId);
    if (idErr) {
      errors.studentId = idErr;
      if (!errors.email) setErrorContext('studentId');
    }

    const pwdErr = authValidation.validatePassword(password);
    if (pwdErr) {
      errors.password = pwdErr;
      if (!errors.email && !errors.studentId) setErrorContext('password');
    }

    const confirmErr = authValidation.validateConfirmPassword(password, confirmPassword);
    if (confirmErr) {
      errors.confirmPassword = confirmErr;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    try {
      setIsLoading(true);
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        studentId: studentId.trim(),
        password,
        phoneNumber: phoneNumber.trim(),
      });

      // On successful registration, redirect to login with prefilled email & confirmation
      navigate('/login', {
        state: {
          registeredEmail: email.trim()
        },
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'NETWORK_ERROR') {
          setErrorContext('network');
        } else if (err.code === 'EMAIL_ALREADY_EXISTS') {
          setErrorContext('email');
          setFieldErrors({ email: 'An account already uses this email.' });
        } else if (err.code === 'INVALID_EMAIL_DOMAIN') {
          setErrorContext('email');
          setFieldErrors({ email: err.message });
        } else {
          setFieldErrors({ email: err.message });
        }
      } else {
        setFieldErrors({ email: 'Registration failed. Please check your information and try again.' });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle={getSubtitle()}
      badgeTag="REGISTER"
    >
      {/* Network offline alert when connection fails */}
      {errorContext === 'network' && (
        <AuthNetworkAlert message="No connection. Check your network and try again." />
      )}

      {/* Main Registration Form */}
      <form onSubmit={handleRegisterSubmit} className="flex flex-col gap-3 w-full" noValidate>
        {/* Full Name field (Backend required) */}
        <FormInput
          label="FULL NAME"
          type="text"
          autoComplete="name"
          placeholder="Nguyen Van A"
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            if (fieldErrors.fullName) setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
          }}
          error={fieldErrors.fullName}
          disabled={isLoading}
        />

        {/* University Email */}
        <FormInput
          label="UNIVERSITY EMAIL"
          type="email"
          autoComplete="email"
          placeholder="name@hcmut.edu.vn"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }}
          error={fieldErrors.email}
          disabled={isLoading}
        />

        {/* Student ID */}
        <FormInput
          label="STUDENT ID"
          type="text"
          placeholder="Enter your student ID (7 digits)"
          value={studentId}
          onChange={(e) => {
            setStudentId(e.target.value);
            if (fieldErrors.studentId) setFieldErrors((prev) => ({ ...prev, studentId: undefined }));
          }}
          error={fieldErrors.studentId}
          disabled={isLoading}
        />

        {/* Password */}
        <FormInput
          label="PASSWORD"
          type="password"
          isPassword
          autoComplete="new-password"
          placeholder="Create a password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={fieldErrors.password}
          disabled={isLoading}
        />

        {/* Confirm Password */}
        <FormInput
          label="CONFIRM PASSWORD"
          type="password"
          isPassword
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            if (fieldErrors.confirmPassword) setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
          }}
          error={fieldErrors.confirmPassword}
          disabled={isLoading}
        />

        {/* Submit button */}
        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isLoading}
          className="mt-2"
        >
          Create account
        </Button>
      </form>

      {/* Navigation link to Login */}
      <div className="w-full text-center mt-1">
        <Link
          to="/login"
          className="text-[13px] font-medium text-(--color-primary-deep,#057A0E) hover:underline font-['Inter']"
        >
          Already have an account? Sign in
        </Link>
      </div>

    </AuthLayout>
  );
}
