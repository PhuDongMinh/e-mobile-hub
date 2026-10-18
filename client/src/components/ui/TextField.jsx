import { useId } from 'react';

export default function TextField({ label, error, className = '', ...inputProps }) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className={`flex w-full flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-xs leading-[1.3] font-medium text-hub-ink-muted">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`w-full rounded-xl bg-hub-surface px-3.5 py-3 text-base leading-[1.4] text-hub-ink outline-none placeholder:text-hub-ink-muted focus:border-hub-primary-deep ${
          error ? 'border-2 border-hub-unavailable' : 'border border-hub-border'
        }`}
        {...inputProps}
      />
      {error && (
        <p id={errorId} className="text-xs leading-[1.3] font-medium text-hub-unavailable">
          {error}
        </p>
      )}
    </div>
  );
}
