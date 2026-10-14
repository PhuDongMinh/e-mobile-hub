import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  fullWidth?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  isLoading = false,
  fullWidth = true,
  className = '',
  disabled,
  children,
  ...restProps
}: ButtonProps): React.ReactElement {
  // Base classes: Pill rounded 999px per Figma, strict transition 200ms
  const baseClasses =
    'inline-flex items-center justify-center font-medium font-["Inter"] transition-all duration-200 cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-offset-2';

  // Variant styling
  const variantClasses = {
    primary:
      'bg-[var(--color-primary-selected,#00DD00)] text-[var(--color-ink,#000000)] rounded-full hover:brightness-95 focus:ring-emerald-500 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100 shadow-sm',
    outline:
      'bg-transparent text-[var(--color-ink,#000000)] border border-[var(--color-border,#DDE3DA)] rounded-full hover:bg-slate-50 focus:ring-slate-400 disabled:opacity-50 disabled:cursor-not-allowed',
    ghost:
      'bg-transparent text-[var(--color-primary-deep,#057A0E)] hover:underline focus:ring-emerald-500 disabled:opacity-50',
  }[variant];

  // Size styling
  const sizeClasses = {
    sm: 'h-8 px-3 text-xs',
    md: 'h-[44px] px-4 text-[13px]', // 44px height exact Figma match
    lg: 'h-12 px-6 text-sm',
  }[size];

  const widthClass = fullWidth ? 'w-full' : 'w-auto';

  return (
    <button
      disabled={disabled || isLoading}
      className={`${baseClasses} ${variantClasses} ${sizeClasses} ${widthClass} ${className}`.trim()}
      {...restProps}
    >
      {isLoading ? (
        <span className="inline-flex items-center gap-2">
          <svg
            className="animate-spin h-4 w-4 text-black"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v8H4z"
            />
          </svg>
          <span>{children}</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
}

export default Button;
