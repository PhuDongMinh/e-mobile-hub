// SO building blocks, sized from the Figma "v2" components (system-operator-2).
import { createPortal } from 'react-dom';
import SoIcon from './SoIcon.jsx';

export function Card({ className = '', children, ...props }) {
  return (
    <section className={`rounded-so-lg border border-so-border bg-white ${className}`} {...props}>
      {children}
    </section>
  );
}

// Button · Style × State: height 32, padding 12, radius md.
export function Button({ variant = 'secondary', className = '', ...props }) {
  const styles = {
    primary: 'bg-so-primary text-white hover:bg-so-primary-hover',
    secondary: 'border border-so-border-strong bg-white text-so-text hover:bg-so-base',
    ghost: 'text-so-text hover:bg-so-base',
    danger: 'bg-so-danger text-white hover:brightness-90',
  };
  return (
    <button
      type="button"
      className={`flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-so-md px-3 text-[13px] leading-5 font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-so-primary/40 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 ${styles[variant]} ${className}`}
      {...props}
    />
  );
}

const TAG_TONES = {
  available: 'bg-so-available-bg text-so-available',
  warning: 'bg-so-warning-bg text-so-warning',
  danger: 'bg-so-danger-bg text-so-danger',
  info: 'bg-[#e8eefb] text-[#2f5fc4]',
  progress: 'bg-[#efeafb] text-[#6b4fc4]',
  neutral: 'bg-[#eef1ef] text-[#66706a]',
};

export function Tag({ tone = 'neutral', hollow = false, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap ${TAG_TONES[tone]}`}>
      <span className={`size-1.5 rounded-full ${hollow ? 'border border-current' : 'bg-current'}`} />
      {children}
    </span>
  );
}

export function PageHeader({ title, meta, back, actions, children }) {
  return (
    <div className="flex flex-col gap-3">
      {back}
      {/* CHANGED: allow wrap so header actions never overflow on medium viewports */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="font-display text-2xl leading-8 font-bold tracking-[-0.3px] whitespace-nowrap">{title}</h2>
          {children}
          {meta && <p className="truncate text-xs text-so-text-secondary">{meta}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function BackLink({ onClick, children }) {
  return (
    <button type="button" onClick={onClick} className="flex w-fit items-center gap-1 text-xs text-so-text-secondary hover:text-so-text">
      <SoIcon name="chevron-left" size={14} />
      {children}
    </button>
  );
}

/** Summary strip of SO-02A: Numeric L values with a caption above and a hint below. */
export function SummaryStrip({ items }) {
  return (
    // CHANGED: responsive 2-col -> 4-col grid to prevent horizontal frame overflow
    <Card className="grid grid-cols-2 divide-x divide-y divide-so-border overflow-hidden lg:grid-cols-4 lg:divide-y-0">
      {items.map((it) => (
        <div key={it.label} className="flex min-w-0 flex-col gap-0.5 px-[18px] py-2.5">
          <p className="truncate text-xs text-so-text-secondary">{it.label}</p>
          <p className="font-display text-[28px] leading-8 font-bold tracking-[-0.4px] tabular-nums">{it.value}</p>
          <p className={`truncate text-xs ${toneText(it.tone)}`}>{it.hint}</p>
        </div>
      ))}
    </Card>
  );
}

export const toneText = (tone) => ({ warn: 'text-so-warning', alert: 'text-so-danger', ok: 'text-so-available' })[tone] ?? 'text-so-text-muted';

/** Horizontal KPI cells used on the network screens (value beside its label). */
export function KpiStrip({ items }) {
  return (
    // CHANGED: responsive 2-col -> 4-col grid to prevent horizontal frame overflow
    <Card className="grid grid-cols-2 divide-x divide-y divide-so-border overflow-hidden lg:grid-cols-4 lg:divide-y-0">
      {items.map((kpi) => {
        // CHANGED: Support interactive KPI tiles (e.g. "Open incidents · see Incidents")
        const Cell = kpi.onClick ? 'button' : 'div';
        return (
          <Cell
            key={kpi.label}
            type={kpi.onClick ? 'button' : undefined}
            onClick={kpi.onClick}
            className={`flex min-w-0 items-center gap-3 px-4 py-2.5 text-left xl:gap-4 xl:px-[18px] ${
              kpi.onClick ? 'cursor-pointer transition-colors hover:bg-so-base' : ''
            }`}
          >
            <p className="shrink-0 font-display text-[26px] leading-8 font-bold tracking-[-0.4px] tabular-nums xl:text-[28px]">
              {kpi.value}
              {kpi.of != null && <span className="ml-1 font-body text-xs font-normal tracking-normal text-so-text-secondary">{kpi.of}</span>}
            </p>
            <div className="min-w-0 text-[13px] leading-5">
              <p className="truncate">{kpi.label}</p>
              <p className={`truncate text-xs ${toneText(kpi.tone)} ${kpi.onClick ? 'underline-offset-2 hover:underline' : ''}`}>{kpi.hint}</p>
            </div>
          </Cell>
        );
      })}
    </Card>
  );
}

export function Tabs({ tabs, value, onChange, children }) {
  return (
    // CHANGED: Use flex-wrap shrink-0 instead of overflow-x-auto so `-mb-px` never spawns a phantom vertical scrollbar on Windows
    <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b border-so-border pr-3 pl-4">
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={`-mb-px flex shrink-0 items-start gap-1.5 pt-3 pb-2.5 whitespace-nowrap ${active ? 'border-b-2 border-so-text' : ''}`}
          >
            <span className={`text-[13px] leading-5 ${active ? 'font-medium text-so-text' : 'text-so-text-secondary'}`}>{t.label}</span>
            {t.count != null && <span className={`text-xs ${t.alert ? 'text-so-danger' : 'text-so-text-muted'}`}>{t.count}</span>}
          </button>
        );
      })}
      <span className="flex-1" />
      {children}
    </div>
  );
}

/** Table with the SO header row (subtle fill, label caps) and 34–48 px rows. */
export function Table({ columns, rows, rowKey, onRowClick, selectedKey, rowHeight = 'h-[34px]', empty = 'Nothing here.' }) {
  return (
    // CHANGED: horizontal scroll container so wide tables stay inside card frame
    <div className="w-full overflow-x-auto">
      <div className="flex min-w-[640px] flex-col">
        <div className="flex bg-so-subtle pr-2 pl-4">
          {columns.map((c) => (
            <div key={c.key} className={`flex h-7 shrink-0 items-center px-1.5 ${c.width ?? 'min-w-[120px] flex-1'} ${c.align === 'right' ? 'justify-end' : ''}`}>
              <span className="text-[11px] leading-4 font-semibold tracking-[0.6px] whitespace-nowrap text-so-text-secondary uppercase">{c.label}</span>
            </div>
          ))}
          {onRowClick && <div className="w-7 shrink-0" />}
        </div>
        {rows.length === 0 && <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">{empty}</p>}
        {rows.map((row) => {
          const key = rowKey(row);
          return (
            <div
              key={key}
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row) : undefined}
              className={`flex items-center border-t border-so-border pr-2 pl-4 ${rowHeight} ${onRowClick ? 'cursor-pointer hover:bg-so-base' : ''} ${selectedKey === key ? 'bg-so-subtle' : ''}`}
            >
              {columns.map((c) => (
                <div key={c.key} className={`flex h-full shrink-0 items-center overflow-hidden px-1.5 text-[13px] leading-5 whitespace-nowrap ${c.width ?? 'min-w-[120px] flex-1'} ${c.align === 'right' ? 'justify-end' : ''}`}>
                  {c.render(row)}
                </div>
              ))}
              {onRowClick && (
                <div className="flex w-7 shrink-0 justify-center px-1.5 text-so-text-secondary">
                  <SoIcon name="chevron-right" size={14} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 480 px right-hand drawer used by every SO create/edit/detail flow; rendered via portal so parent overflow-hidden never clips it. */
export function Drawer({ title, subtitle, onClose, footer, children }) {
  const node = (
    <div className="fixed inset-0 z-[9990] flex justify-end bg-black/35" onClick={onClose}>
      {/* CHANGED: responsive max-width & portal rendering so drawer never clips or turns black */}
      <aside className="flex h-full w-full max-w-[480px] flex-col bg-white text-so-text shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-start gap-3 border-b border-so-border px-6 py-[18px]">
          <div className="min-w-0 flex-1">
            <h3 className="text-base leading-6 font-semibold">{title}</h3>
            {subtitle && <p className="text-xs text-so-text-secondary">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-[30px] place-items-center rounded-so-md text-lg leading-none text-so-text-secondary hover:bg-so-base">
            ×
          </button>
        </div>
        <div className="hub-scroll flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-so-border px-6 py-3.5">{footer}</div>}
      </aside>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

export function Field({ label, hint, error, children }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] leading-5 font-medium">{label}</span>
      {children}
      {(error || hint) && <span className={`text-xs ${error ? 'text-so-danger' : 'text-so-text-secondary'}`}>{error ?? hint}</span>}
    </label>
  );
}

export const inputClass = (error) =>
  `h-10 w-full rounded-so-md border bg-white px-3 text-[13px] outline-none focus:ring-2 focus:ring-so-primary/30 ${error ? 'border-so-danger bg-so-danger-bg' : 'border-so-border-strong'}`;

/** Segmented control (vehicle type, priority, severity). */
export function Segmented({ options, value, onChange }) {
  return (
    <div className="flex w-fit gap-0.5 rounded-so-md bg-so-subtle p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`rounded-[7px] px-3.5 py-1.5 text-[13px] leading-5 ${o.id === value ? 'bg-white font-medium text-so-text shadow-sm' : 'text-so-text-secondary'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** M-0x confirmation modal. */
export function Confirm({ title, children, confirmLabel, danger, onConfirm, onCancel }) {
  const node = (
    <div className="fixed inset-0 z-[9995] grid place-items-center bg-black/40 px-4" role="dialog" aria-modal="true">
      {/* CHANGED: responsive max-width & portal rendering */}
      <Card className="w-full max-w-[420px] p-5 text-so-text shadow-2xl">
        <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">{title}</h3>
        <div className="mt-2 text-[13px] leading-5 text-so-text-secondary">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

export function Toast({ children }) {
  return <div className="fixed bottom-6 left-1/2 z-[1200] -translate-x-1/2 rounded-so-md bg-so-inverse px-4 py-2.5 text-[13px] text-white shadow-lg">{children}</div>;
}

const LEGEND = [
  ['ring', 'Ring = share of shared vehicles available'],
  ['amber', 'Amber ring = below 15% (shortage)'],
  ['P', 'Parking at 85% or more'],
  ['⚡', 'Charging offline (amber: under half online)'],
  ['3', 'Open incidents'],
];

function LegendMark({ kind }) {
  if (kind === 'ring' || kind === 'amber') {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <circle cx="7" cy="7" r="5" fill="none" stroke="#e2e6df" strokeWidth="2.5" />
        <circle cx="7" cy="7" r="5" fill="none" stroke={kind === 'ring' ? '#10241a' : '#a35a0b'} strokeWidth="2.5" strokeDasharray={kind === 'ring' ? '22 40' : '6 40'} transform="rotate(-90 7 7)" />
      </svg>
    );
  }
  const color = kind === 'P' ? 'bg-so-warning' : 'bg-so-danger';
  return <span className={`grid size-3.5 place-items-center rounded-full text-[8px] font-semibold text-white ${color}`}>{kind}</span>;
}

export function MapLegend({ lines = [], extra = [] }) {
  return (
    <Card className="px-4 py-3.5">
      <p className="mb-2.5 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">How to read the map</p>
      <ul className="space-y-1.5 text-xs text-so-text-secondary">
        {LEGEND.map(([kind, text]) => (
          <li key={text} className="flex items-center gap-3">
            <span className="grid w-5 place-items-center">
              <LegendMark kind={kind} />
            </span>
            {text}
          </li>
        ))}
        {lines.map(([dash, text]) => (
          <li key={text} className="flex items-center gap-3">
            <svg width="20" height="4" aria-hidden>
              <line x1="0" y1="2" x2="20" y2="2" stroke="#10241a" strokeWidth="2" strokeDasharray={dash} />
            </svg>
            {text}
          </li>
        ))}
        {extra.map(([node, text]) => (
          <li key={text} className="flex items-center gap-3">
            <span className="grid w-5 place-items-center">{node}</span>
            {text}
          </li>
        ))}
      </ul>
    </Card>
  );
}
