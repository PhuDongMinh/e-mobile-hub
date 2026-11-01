// Pieces shared by UI-11 (live network) and UI-16 (simulated network) so both read the same way.

export function Card({ className = '', children }) {
  return <section className={`rounded-2xl border border-hub-border bg-white ${className}`}>{children}</section>;
}

export function KpiStrip({ items }) {
  return (
    <Card className="grid grid-cols-4 divide-x divide-hub-border">
      {items.map((kpi) => (
        <div key={kpi.label} className="flex items-center gap-4 px-5 py-3.5">
          <p className="font-display text-[28px] leading-none font-semibold tabular-nums">
            {kpi.value}
            {kpi.of != null && <span className="ml-1 text-sm font-normal text-hub-ink-muted">{kpi.of}</span>}
          </p>
          <div className="min-w-0 text-[13px] leading-snug">
            <p className="truncate">{kpi.label}</p>
            <p className={`truncate ${kpi.tone === 'alert' ? 'text-hub-unavailable' : kpi.tone === 'warn' ? 'text-hub-reserved' : 'text-hub-ink-muted'}`}>{kpi.hint}</p>
          </div>
        </div>
      ))}
    </Card>
  );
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
        <circle cx="7" cy="7" r="5" fill="none" stroke={kind === 'ring' ? '#13281e' : '#a86100'} strokeWidth="2.5" strokeDasharray={kind === 'ring' ? '22 40' : '6 40'} transform="rotate(-90 7 7)" />
      </svg>
    );
  }
  const color = kind === 'P' ? 'bg-hub-reserved' : 'bg-hub-unavailable';
  return <span className={`grid size-3.5 place-items-center rounded-full text-[8px] font-semibold text-white ${color}`}>{kind}</span>;
}

export function MapLegend({ lines = [], extra = [] }) {
  return (
    <Card className="px-4 py-3.5">
      <p className="mb-2.5 text-[11px] font-semibold tracking-wider text-hub-ink-muted uppercase">How to read the map</p>
      <ul className="space-y-1.5 text-[12.5px] text-hub-ink-muted">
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
              <line x1="0" y1="2" x2="20" y2="2" stroke="#13281e" strokeWidth="2" strokeDasharray={dash} />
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

export function Button({ variant = 'secondary', className = '', ...props }) {
  const styles = {
    primary: 'bg-so-primary text-white hover:bg-so-primary-hover disabled:opacity-50',
    secondary: 'border border-hub-border bg-white hover:bg-so-canvas disabled:opacity-50',
    ghost: 'hover:bg-so-canvas',
    danger: 'text-hub-unavailable hover:bg-hub-unavailable-bg',
  };
  return <button type="button" className={`rounded-lg px-3.5 py-2 text-[13px] font-medium ${styles[variant]} ${className}`} {...props} />;
}
