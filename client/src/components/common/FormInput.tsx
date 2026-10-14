import React, { useState } from 'react';

export interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  isPassword?: boolean;
  helperText?: string | undefined;
}

export function FormInput({
  label,
  error,
  isPassword = false,
  helperText,
  className = '',
  id,
  type = 'text',
  ...restProps
}: FormInputProps): React.ReactElement {
  const [showPassword, setShowPassword] = useState(false);
  const inputId = id || `input-${label.toLowerCase().replace(/\s+/g, '-')}`;

  const resolvedType = isPassword ? (showPassword ? 'text' : 'password') : type;

  const hasError = Boolean(error);

  return (
    <div className={`w-full flex flex-col gap-1.5 ${className}`.trim()}>
      {/* Label uppercase 12px #5B635C */}
      <label
        htmlFor={inputId}
        className="text-[12px] font-medium tracking-wide uppercase text-(--color-ink-muted,#5B635C) font-['Inter']"
      >
        {label}
      </label>

      {/* Input Box with Figma borders */}
      <div
        className={`relative flex items-center bg-(--color-surface,#ffffff) rounded-xl overflow-hidden transition-all duration-200 ${
          hasError
            ? 'ring-2 ring-(--color-status-unavailable,#C42B2B)'
            : 'ring-1 ring-(--color-border,#DDE3DA) focus-within:ring-2 focus-within:ring-(--color-primary-deep,#057A0E)'
        }`}
      >
        <input
          id={inputId}
          type={resolvedType}
          className="w-full h-11.5 px-3.5 bg-transparent rounded-xl text-[16px] text-(--color-ink,#000000) placeholder:text-(--color-ink-muted,#5B635C) font-['Inter'] font-normal outline-none"
          {...restProps}
        />

        {/* Eye icon toggle for password */}
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute right-3 p-1 text-(--color-ink-muted,#5B635C) hover:text-black cursor-pointer focus:outline-none"
            tabIndex={-1}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              // EyeOff icon
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                <line x1="2" x2="22" y1="2" y2="22" />
              </svg>
            ) : (
              // Eye icon
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        )}
      </div>

      {/* Error message text */}
      {hasError && (
        <p className="text-[12px] font-medium text-(--color-status-unavailable,#C42B2B) font-['Inter'] leading-tight">
          {error}
        </p>
      )}

      {/* Helper text when no error */}
      {!hasError && helperText && (
        <p className="text-[12px] text-(--color-ink-muted,#5B635C) font-['Inter'] leading-tight">
          {helperText}
        </p>
      )}
    </div>
  );
}

export default FormInput;
