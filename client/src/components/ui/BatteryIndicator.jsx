function fillColor(level) {
  if (level >= 60) return 'bg-hub-available';
  if (level >= 30) return 'bg-hub-reserved';
  return 'bg-hub-unavailable';
}

export default function BatteryIndicator({ level }) {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));

  return (
    <div className="flex items-center gap-1.5" aria-label={`Battery ${clamped}%`}>
      <div className="relative h-3.5 w-[34px] overflow-hidden rounded bg-hub-border">
        <div className={`absolute inset-y-0 left-0 ${fillColor(clamped)}`} style={{ width: `${clamped}%` }} />
      </div>
      <span className="text-sm leading-[1.4] font-medium text-hub-ink">{clamped}%</span>
    </div>
  );
}
