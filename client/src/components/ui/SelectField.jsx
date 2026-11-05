import { useId } from 'react';

// Native <select> styled like TextField (Figma form inputs: HUB, PARKING SPACE, EQUIPMENT…).
// options: [{ value, label, disabled? }] or groups [{ group, options: [...] }].
export default function SelectField({ label, error, placeholder, options, className = '', value, ...selectProps }) {
  const id = useId();
  const errorId = `${id}-error`;
  const renderOption = (o) => (
    <option key={o.value} value={o.value} disabled={o.disabled}>
      {o.label}
    </option>
  );

  return (
    <div className={`flex w-full flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-xs leading-[1.3] font-medium text-hub-ink-muted">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value ?? ''}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`w-full cursor-pointer appearance-none rounded-xl bg-hub-surface py-3 pr-9 pl-3.5 text-base leading-[1.4] outline-none focus:border-hub-primary-deep disabled:cursor-default disabled:bg-hub-map ${
            value ? 'text-hub-ink' : 'text-hub-ink-muted'
          } ${error ? 'border-2 border-hub-unavailable' : 'border border-hub-border'}`}
          {...selectProps}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) =>
            o.group ? (
              <optgroup key={o.group} label={o.group}>
                {o.options.map(renderOption)}
              </optgroup>
            ) : (
              renderOption(o)
            ),
          )}
        </select>
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-lg text-hub-ink-muted">
          ›
        </span>
      </div>
      {error && (
        <p id={errorId} className="text-xs leading-[1.3] font-medium text-hub-unavailable">
          {error}
        </p>
      )}
    </div>
  );
}
