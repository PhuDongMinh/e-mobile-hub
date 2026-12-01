import { DEFAULT_POLICY_ID } from '@e-mobile-hub/shared/charging/policy';
import { Card } from '../NetworkParts.jsx';
import { pad } from './chargingPolicyUtils.js';

export default function PolicyTimelineCard({ vnNow, hour, selectedHub, timelineRows }) {
  const pct = (h) => `${(h / 24) * 100}%`;
  const pctMin = (m) => `${(m / 1440) * 100}%`;

  return (
    <Card className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-2.5">
        <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">
          Which policy runs when
        </h3>
        <span className="text-xs text-so-text-muted">
          today, {vnNow.day} · {pad(Math.floor(hour))}:{pad(vnNow.minutesOfDay % 60)} (+07:00)
          {selectedHub ? ` · ${selectedHub.name}` : ''}
        </span>
      </div>
      <div className="mb-2.5 flex flex-wrap items-center gap-4 text-[11px] text-so-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px] bg-so-primary" />
          In effect
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px] border border-dashed border-amber-700/70 bg-amber-500/25" />
          Overridden by higher rank
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[2px] bg-so-border-strong opacity-45" />
          Off today
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-3">
          <span className="w-[150px] shrink-0 sm:w-[190px]" />
          <div className="relative h-4 min-w-0 flex-1">
            {[0, 4, 8, 12, 16, 20, 24].map((h) => (
              <span
                key={h}
                className={`absolute top-0 text-xs text-so-text-muted ${
                  h === 24 ? '-translate-x-full' : h === 0 ? '' : '-translate-x-1/2'
                }`}
                style={{ left: pct(h) }}
              >
                {pad(h)}
              </span>
            ))}
          </div>
        </div>
        <div className="relative flex flex-col gap-2">
          {timelineRows.map(({ policy: p, dimmed, dimReason, segments }) => {
            const isDefault = p.isDefault || p.id === DEFAULT_POLICY_ID;
            return (
              <div
                key={p.id}
                className={`flex items-center gap-3 ${dimmed ? 'opacity-45' : ''}`}
                title={dimmed ? dimReason : `${p.name} · #${p.priorityRank ?? '—'}`}
              >
                <span className="w-[150px] shrink-0 truncate text-xs text-so-text-secondary sm:w-[190px]">
                  {isDefault ? p.name : `#${p.priorityRank ?? '—'} ${p.name}`}
                </span>
                <div className="relative h-[18px] min-w-0 flex-1 overflow-hidden rounded-[4px] bg-so-subtle">
                  {segments.map((seg, idx) => {
                    const cls =
                      seg.kind === 'effective'
                        ? isDefault
                          ? 'bg-[#4d7c5d]'
                          : 'bg-so-primary'
                        : seg.kind === 'overridden'
                          ? 'bg-amber-500/25 border border-dashed border-amber-700/70'
                          : 'bg-so-border-strong';
                    return (
                      <span
                        key={`${seg.startMin}-${idx}`}
                        title={dimmed ? `${p.name} (${dimReason})` : `${p.name} (${seg.kind})`}
                        className={`absolute inset-y-0 rounded-[3px] ${cls}`}
                        style={{
                          left: pctMin(seg.startMin),
                          width: `${Math.max(1.2, ((seg.endMin - seg.startMin) / 1440) * 100)}%`,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="pointer-events-none absolute inset-y-0 right-0 left-[162px] sm:left-[202px]">
            <span
              className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded bg-so-danger"
              style={{ left: pct(hour) }}
            />
          </div>
        </div>
      </div>
    </Card>
  );
}
