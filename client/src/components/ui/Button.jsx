const VARIANTS = {
  primary: 'bg-hub-primary text-hub-ink active:bg-hub-primary-active',
  secondary: 'bg-hub-divider text-hub-ink active:bg-hub-neutral-pressed',
  destructive: 'bg-hub-unavailable text-hub-surface active:bg-hub-unavailable-pressed',
};

const SIZES = {
  md: { primary: 'h-11 w-full', secondary: 'h-10 w-full', destructive: 'h-11 w-full' },
  sm: { primary: 'shrink-0', secondary: 'shrink-0', destructive: 'shrink-0' },
};

export default function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...props
}) {
  const look = disabled && !loading ? 'bg-hub-border text-hub-ink-muted' : VARIANTS[variant];

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`flex cursor-pointer items-center justify-center rounded-full px-4 py-2 text-[13px] font-medium whitespace-nowrap disabled:cursor-not-allowed ${SIZES[size][variant]} ${look} ${className}`}
      {...props}
    >
      {loading ? 'Đang xử lý…' : children}
    </button>
  );
}
