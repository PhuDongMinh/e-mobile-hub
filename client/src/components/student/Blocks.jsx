// Small building blocks repeated across the student screens (Figma cards, info rows, step lists).
import { Modal } from '../ui/BottomSheet.jsx';
import Button from '../ui/Button.jsx';
import Icon from '../ui/Icon.jsx';

const BORDERS = {
  default: 'border-hub-border',
  success: 'border-hub-primary-deep',
  warning: 'border-hub-reserved',
  danger: 'border-hub-unavailable',
};

const FILLS = {
  none: 'bg-hub-surface',
  map: 'bg-hub-map',
  success: 'bg-[#d9f7d6]',
};

export function Card({ tone = 'default', fill = 'none', className = '', children, ...props }) {
  return (
    <section className={`flex flex-col gap-3 rounded-[20px] border p-4 ${BORDERS[tone]} ${FILLS[fill]} ${className}`} {...props}>
      {children}
    </section>
  );
}

export function CardTitle({ children, className = '' }) {
  return <h3 className={`font-display text-base leading-[1.3] font-medium text-hub-ink ${className}`}>{children}</h3>;
}

// Label left, value right ("Elapsed time  18 min").
export function InfoRow({ label, children, valueClassName = 'text-hub-ink' }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[13px] leading-[1.4]">
      <span className="shrink-0 text-hub-ink-muted">{label}</span>
      <span className={`min-w-0 text-right font-medium ${valueClassName}`}>{children}</span>
    </div>
  );
}

// Coloured note card used for "Ready to return", "Plug in within 10 min", reservation summaries…
const NOTE_TONES = {
  neutral: { box: 'border-hub-border bg-hub-map', title: 'text-hub-ink' },
  info: { box: 'border-hub-charging bg-hub-surface', title: 'text-hub-charging' },
  success: { box: 'border-hub-primary-deep bg-[#eefbec]', title: 'text-hub-primary-deep' },
  warning: { box: 'border-hub-reserved bg-hub-surface', title: 'text-hub-reserved' },
  danger: { box: 'border-hub-unavailable bg-hub-surface', title: 'text-hub-unavailable' },
};

export function NoteCard({ tone = 'neutral', title, children }) {
  const t = NOTE_TONES[tone] ?? NOTE_TONES.neutral;
  return (
    <div className={`flex flex-col gap-2 rounded-[20px] border p-4 ${t.box}`} role={tone === 'danger' ? 'alert' : undefined}>
      <p className={`text-sm leading-[1.4] font-medium ${t.title}`}>{title}</p>
      {children && <div className="text-xs leading-[1.5] whitespace-pre-line text-hub-ink-muted">{children}</div>}
    </div>
  );
}

export function StepList({ title, steps }) {
  return (
    <div className="flex flex-col gap-2">
      {title && <h3 className="text-[15px] font-medium text-hub-ink">{title}</h3>}
      {steps.map((step, i) => (
        <div key={step} className="flex items-center gap-2.5">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-hub-map text-xs leading-[1.3] font-medium text-hub-available">
            {i + 1}
          </span>
          <span className="text-xs text-hub-ink">{step}</span>
        </div>
      ))}
    </div>
  );
}

export function PageBody({ children, className = '' }) {
  return <div className={`hub-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 pb-16 ${className}`}>{children}</div>;
}

export function PageHeading({ title, subtitle, subtitleTone = 'muted' }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="font-display text-xl leading-[1.25] font-semibold text-hub-ink">{title}</h2>
      {subtitle && (
        <p className={`text-[13px] leading-[1.4] ${subtitleTone === 'danger' ? 'text-hub-unavailable' : 'text-hub-ink-muted'}`}>{subtitle}</p>
      )}
    </div>
  );
}

// Big countdown block at the top of 17 / 35 ("TIME LEFT 12:40").
export function CountdownCard({ tone = 'warning', title, subtitle, label, value, valueTone }) {
  const titleColor = tone === 'danger' ? 'text-hub-unavailable' : 'text-hub-ink';
  const valueColor =
    valueTone ?? (tone === 'danger' ? 'text-hub-unavailable' : tone === 'success' ? 'text-hub-primary-deep' : 'text-hub-reserved');
  return (
    <section className={`flex items-center justify-between gap-3 rounded-[20px] border p-4 ${BORDERS[tone]}`}>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className={`font-display text-lg leading-[1.25] font-semibold ${titleColor}`}>{title}</h2>
        {subtitle && <p className="text-xs text-hub-ink-muted">{subtitle}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5" role="timer" aria-live="off">
        <span className="text-xs leading-[1.3] font-medium text-hub-ink-muted">{label}</span>
        <span className={`font-display text-2xl leading-[1.2] font-semibold tabular-nums ${valueColor}`}>{value}</span>
      </div>
    </section>
  );
}

// Grey "Space P-01 · Standard" style row with an icon and a badge.
export function ResourceSummary({ icon, title, subtitle, badge }) {
  return (
    <div className="flex w-full items-center gap-3 rounded-[18px] bg-hub-map p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border-2 border-hub-ink text-hub-ink">
        <Icon name={icon} size={20} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-[15px] font-medium text-hub-ink">{title}</p>
        {subtitle && <p className="truncate text-xs text-hub-ink-muted">{subtitle}</p>}
      </div>
      {badge}
    </div>
  );
}

export function ConfirmDialog({ open, title, body, cancelLabel, confirmLabel, onCancel, onConfirm, loading, destructive = true }) {
  return (
    <Modal open={open} onClose={onCancel} labelledBy="confirm-title">
      <h2 id="confirm-title" className="font-display text-lg leading-[1.3] font-semibold text-hub-ink">
        {title}
      </h2>
      <p className="text-base leading-[1.45] text-hub-ink-muted">{body}</p>
      <div className="flex gap-3">
        <Button variant="secondary" className="!h-10 flex-1 !px-2" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant={destructive ? 'destructive' : 'primary'} className="!h-10 flex-1 !px-2" loading={loading} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

// Centered icon + title + hint used by empty and error states.
export function EmptyState({ icon, mark, title, hint, children }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 pt-8 pb-5 text-center">
      {mark ?? (
        <div className="flex size-16 items-center justify-center rounded-full bg-hub-map text-hub-ink">
          <Icon name={icon} size={30} />
        </div>
      )}
      <p className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">{title}</p>
      {hint && <p className="text-sm text-hub-ink-muted">{hint}</p>}
      {children}
    </div>
  );
}

export function ErrorMark() {
  return (
    <div className="flex size-14 items-center justify-center rounded-full bg-hub-unavailable-bg font-display text-2xl font-semibold text-hub-unavailable">
      !
    </div>
  );
}
