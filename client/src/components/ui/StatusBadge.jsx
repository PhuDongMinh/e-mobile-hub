const TONES = {
  available: { label: 'Available', className: 'bg-hub-available' },
  reserved: { label: 'Reserved', className: 'bg-hub-reserved' },
  charging: { label: 'Charging', className: 'bg-hub-charging' },
  queued: { label: 'Queued', className: 'bg-hub-queued' },
  unavailable: { label: 'Unavailable', className: 'bg-hub-unavailable' },
  neutral: { label: 'Closed', className: 'bg-hub-ink-subtle' },
};

export default function StatusBadge({ tone, children }) {
  const { label, className } = TONES[tone] ?? TONES.unavailable;

  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs leading-[1.3] font-medium whitespace-nowrap text-hub-surface ${className}`}>
      {children ?? label}
    </span>
  );
}
