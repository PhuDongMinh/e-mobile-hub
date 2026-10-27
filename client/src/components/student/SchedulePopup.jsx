import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '../ui/Button.jsx';
import Icon from '../ui/Icon.jsx';
import { HOUR, MINUTE, dayLabel, dayOffset, fmtDuration, fmtTime, startOfDay } from '../../utils/time.js';

const pad = (n) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function Wheel({ label, values, value, onChange }) {
  const ref = useRef(null);
  // Keep the selected value in the middle of the wheel.
  useEffect(() => {
    const box = ref.current;
    const el = box?.querySelector('[aria-selected="true"]');
    if (box && el) box.scrollTop = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
  }, [value]);
  return (
    <div ref={ref} role="listbox" aria-label={label} className="hub-scroll relative h-40 w-11 snap-y overflow-y-auto">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="option"
          aria-selected={v === value}
          onClick={() => onChange(v)}
          className={`flex h-8 w-full cursor-pointer snap-center items-center justify-center rounded-lg font-display tabular-nums ${
            v === value ? 'bg-[#d9f7d6] text-lg font-semibold text-hub-primary-deep' : 'text-base text-hub-ink-muted'
          }`}
        >
          {pad(v)}
        </button>
      ))}
    </div>
  );
}

function Calendar({ month, selected, isEnabled, onSelect, onMonth, now }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7; // Monday-first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  return (
    <div className="flex w-[189px] flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous month" className="cursor-pointer px-1 text-base text-hub-ink-muted" onClick={() => onMonth(-1)}>
          ‹
        </button>
        <span className="text-[13px] font-medium text-hub-ink">{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
        <button type="button" aria-label="Next month" className="cursor-pointer px-1 text-base text-hub-ink-muted" onClick={() => onMonth(1)}>
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs text-hub-ink-muted">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const enabled = isEnabled(d);
          const isSelected = dayOffset(d, selected) === 0;
          const isToday = dayOffset(d, now) === 0;
          return (
            <button
              key={d.getDate()}
              type="button"
              disabled={!enabled}
              aria-pressed={isSelected}
              aria-label={d.toDateString()}
              onClick={() => onSelect(d)}
              className={`mx-auto flex size-[27px] items-center justify-center rounded-lg ${
                isSelected
                  ? 'bg-hub-primary-deep font-semibold text-hub-surface'
                  : enabled
                    ? `cursor-pointer text-hub-ink ${isToday ? 'font-semibold' : 'font-medium'} hover:bg-hub-map`
                    : 'text-hub-ink-subtle/70'
              }`}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Popup — Schedule parking (Start · End · Slot Full · Tomorrow · Tomorrow End).
// `check(start, end)` returns { ok, message } (parkingService.checkWindow) and drives the availability line.
export default function SchedulePopup({ open, hubName, initial, maxWindow = 4 * HOUR, check, onCancel, onConfirm }) {
  const now = useMemo(() => Date.now(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState('start');
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [month, setMonth] = useState(() => startOfDay(initial.start));

  useEffect(() => {
    if (!open) return;
    setStart(initial.start);
    setEnd(initial.end);
    setMode('start');
    setMonth(startOfDay(initial.start));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const s = new Date(start);
  const e = new Date(end);
  const duration = end - start;
  const result = check(start, end);

  // Moving the start keeps the length of the window.
  const moveStart = (next) => {
    const length = Math.max(30 * MINUTE, duration);
    setStart(next.getTime());
    setEnd(next.getTime() + length);
  };
  const setDay = (d) => {
    const next = new Date(d);
    next.setHours(s.getHours(), s.getMinutes(), 0, 0);
    moveStart(next);
  };
  const setTime = (h, m) => {
    if (mode === 'start') {
      const next = new Date(start);
      next.setHours(h, m, 0, 0);
      moveStart(next);
    } else {
      const next = new Date(start);
      next.setHours(h, m, 0, 0);
      if (next <= s) next.setDate(next.getDate() + 1); // an end before the start means the next day
      setEnd(next.getTime());
    }
  };

  const active = mode === 'start' ? s : e;
  const hint = mode === 'start' ? '24-hour clock' : `Max ${fmtTime(start + maxWindow)} (${maxWindow / HOUR} h)`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" role="dialog" aria-modal="true" aria-labelledby="schedule-title">
      <button type="button" aria-label="Close" onClick={onCancel} className="absolute inset-0 cursor-default bg-hub-ink/40" />
      <div className="relative flex w-full max-w-[343px] flex-col gap-3 rounded-3xl bg-hub-surface p-4">
        <div className="flex flex-col gap-0.5">
          <h2 id="schedule-title" className="font-display text-base font-semibold text-hub-ink">
            Schedule parking
          </h2>
          <p className="text-xs text-hub-ink-muted">{hubName} · book up to 1 day ahead</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {[
            ['start', 'START', `${dayLabel(start, now).split(' ')[0]} · ${fmtTime(start)}`],
            ['end', 'END', fmtTime(end)],
          ].map(([key, label, value]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
              className={`flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left ${
                mode === key ? 'border-2 border-hub-primary-deep bg-[#d9f7d6]' : 'border-hub-border'
              }`}
            >
              <span className={`text-xs font-medium ${mode === key ? 'text-hub-primary-deep' : 'text-hub-ink-muted'}`}>{label}</span>
              <span className="text-[15px] font-medium text-hub-ink">{value}</span>
            </button>
          ))}
        </div>

        <div className="flex justify-between gap-2">
          <Calendar
            month={month}
            selected={s}
            now={now}
            isEnabled={(d) => mode === 'start' && dayOffset(d, now) >= 0 && dayOffset(d, now) <= 1}
            onSelect={setDay}
            onMonth={(delta) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1))}
          />
          <div className="flex flex-col items-center gap-1">
            <div className="flex gap-1 text-xs text-hub-ink-muted">
              <span className="w-11 text-center">Hour</span>
              <span className="w-2" />
              <span className="w-11 text-center">Min</span>
            </div>
            <div className="flex items-center gap-1">
              <Wheel label="Hour" values={HOURS} value={active.getHours()} onChange={(h) => setTime(h, active.getMinutes())} />
              <span className="w-2 text-center font-display text-lg text-hub-ink">:</span>
              <Wheel label="Minute" values={MINUTES} value={active.getMinutes()} onChange={(m) => setTime(active.getHours(), m)} />
            </div>
            <span className="text-xs text-hub-ink-muted">{hint}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-hub-border px-3 py-2.5 text-[13px] text-hub-ink">
          <Icon name="reservations" size={16} className="shrink-0" />
          <span className="truncate">
            {dayLabel(start, now)} · {fmtTime(start)} → {fmtTime(end)} · {fmtDuration(duration / MINUTE)}
          </span>
        </div>
        <p className={`flex items-start gap-1.5 text-xs ${result.ok ? 'text-hub-ink-muted' : 'text-hub-unavailable'}`} role="status">
          <span className={`mt-1 size-1.5 shrink-0 rounded-full ${result.ok ? 'bg-hub-available' : 'bg-hub-unavailable'}`} />
          {result.message}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="!h-9" onClick={onCancel}>
            Cancel
          </Button>
          <Button className="!h-9" disabled={!result.ok} onClick={() => onConfirm(start, end)}>
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}
