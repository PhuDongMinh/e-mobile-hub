import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '../ui/Button.jsx';
import Icon from '../ui/Icon.jsx';
import { validateParkingWindowClient } from '../../services/parkingService.js';
// ADDED: Use server-synced simulation clock for schedule validation
import { simNowMs } from '../../services/clockService.js';
import {
  APP_TIME_ZONE,
  APP_TZ_OFFSET,
  DAY,
  HOUR,
  MINUTE,
  dayLabel,
  dayOffset,
  fmtDuration,
  fmtTime,
  getVnClock,
  getVnDateParts,
  setVnClock,
  startOfDay,
} from '../../utils/time.js';

const pad = (n) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function vnMonthStart(value) {
  const parts = getVnDateParts(value);
  return new Date(`${parts.year}-${parts.month}-01T00:00:00.000${APP_TZ_OFFSET}`);
}

function addVnMonths(monthStart, delta) {
  const parts = getVnDateParts(monthStart);
  const utc = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1 + delta, 1));
  return new Date(`${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-01T00:00:00.000${APP_TZ_OFFSET}`);
}

function Wheel({ label, values, value, onChange }) {
  const ref = useRef(null);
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
  const parts = getVnDateParts(month);
  const year = Number(parts.year);
  const monthIdx = Number(parts.month) - 1;
  const lead = (new Date(Date.UTC(year, monthIdx, 1)).getUTCDay() + 6) % 7; // Monday-first
  const days = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();

  const cells = [
    ...Array(lead).fill(null),
    ...Array.from(
      { length: days },
      (_, i) => new Date(`${parts.year}-${parts.month}-${pad(i + 1)}T00:00:00.000${APP_TZ_OFFSET}`)
    ),
  ];

  const monthHeading = month.toLocaleDateString('en-GB', {
    timeZone: APP_TIME_ZONE,
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex w-[189px] flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          className="cursor-pointer px-1 text-base text-hub-ink-muted"
          onClick={() => onMonth(-1)}
        >
          ‹
        </button>
        <span className="text-[13px] font-medium text-hub-ink">{monthHeading}</span>
        <button
          type="button"
          aria-label="Next month"
          className="cursor-pointer px-1 text-base text-hub-ink-muted"
          onClick={() => onMonth(1)}
        >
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
          const dayNum = Number(getVnDateParts(d).day);
          const ariaLabel = d.toLocaleDateString('en-GB', {
            timeZone: APP_TIME_ZONE,
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          });
          return (
            <button
              key={dayNum}
              type="button"
              disabled={!enabled}
              aria-pressed={isSelected}
              aria-label={ariaLabel}
              onClick={() => onSelect(d)}
              className={`mx-auto flex size-[27px] items-center justify-center rounded-lg ${
                isSelected
                  ? 'bg-hub-primary-deep font-semibold text-hub-surface'
                  : enabled
                    ? `cursor-pointer text-hub-ink ${isToday ? 'font-semibold' : 'font-medium'} hover:bg-hub-map`
                    : 'text-hub-ink-subtle/70'
              }`}
            >
              {dayNum}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Popup — Schedule (Asia/Ho_Chi_Minh calendar/clock + immediate client validation + debounced 300ms async BE availability).
// Either `checkAsync(start, end, { signal })` -> Promise<{ ok, message }> or sync `check(start, end)` may be passed.
export default function SchedulePopup({
  open,
  title = 'Schedule parking',
  hubName,
  initial,
  maxWindow = 4 * HOUR,
  check,
  checkAsync,
  onCancel,
  onConfirm,
}) {
  const now = useMemo(() => simNowMs(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState('start');
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [month, setMonth] = useState(() => vnMonthStart(initial.start));
  const [asyncState, setAsyncState] = useState({ status: 'idle', ok: true, message: '' });

  useEffect(() => {
    if (!open) return;
    setStart(initial.start);
    setEnd(initial.end);
    setMode('start');
    setMonth(vnMonthStart(initial.start));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const clientValidation = useMemo(
    () => validateParkingWindowClient(start, end, { maxWindow, now: simNowMs() }),
    [start, end, maxWindow]
  );

  useEffect(() => {
    if (!open) return undefined;
    if (!clientValidation.ok) {
      setAsyncState({ status: 'done', ok: false, message: clientValidation.message });
      return undefined;
    }

    if (!checkAsync) {
      const syncResult = check ? check(start, end) : { ok: true, message: 'Window is valid.' };
      setAsyncState({ status: 'done', ok: Boolean(syncResult.ok), message: syncResult.message });
      return undefined;
    }

    const controller = new AbortController();
    setAsyncState({ status: 'checking', ok: false, message: 'Checking availability…' });

    const timer = setTimeout(async () => {
      try {
        const res = await checkAsync(start, end, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setAsyncState({
            status: 'done',
            ok: Boolean(res?.ok),
            message: res?.message || (res?.ok ? 'Available for this window.' : 'Unavailable for this window.'),
          });
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setAsyncState({
          status: 'error',
          ok: false,
          message: err?.message || 'Could not verify availability. Check your connection.',
        });
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, start, end, clientValidation, checkAsync, check]);

  if (!open) return null;

  const duration = end - start;
  const startClock = getVnClock(start);
  const endClock = getVnClock(end);
  const activeClock = mode === 'start' ? startClock : endClock;

  const moveStart = (nextStartDate) => {
    const length = Math.max(30 * MINUTE, duration);
    const nextMs = nextStartDate.getTime();
    setStart(nextMs);
    setEnd(nextMs + length);
  };

  const setDay = (vnDayDate) => {
    const next = setVnClock(vnDayDate, startClock.hour, startClock.minute);
    moveStart(next);
  };

  const setTime = (h, m) => {
    if (mode === 'start') {
      moveStart(setVnClock(start, h, m));
      return;
    }
    let next = setVnClock(start, h, m);
    if (next.getTime() <= start) {
      next = new Date(next.getTime() + DAY);
    }
    setEnd(next.getTime());
  };

  const hint = mode === 'start' ? '24-hour clock (UTC+7)' : `Max ${fmtTime(start + maxWindow)} (${maxWindow / HOUR} h)`;
  const isChecking = asyncState.status === 'checking';
  const canConfirm = clientValidation.ok && !isChecking && asyncState.ok;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" role="dialog" aria-modal="true" aria-labelledby="schedule-title">
      <button type="button" aria-label="Close" onClick={onCancel} className="absolute inset-0 cursor-default bg-hub-ink/40" />
      <div className="relative flex w-full max-w-[343px] flex-col gap-3 rounded-3xl bg-hub-surface p-4">
        <div className="flex flex-col gap-0.5">
          <h2 id="schedule-title" className="font-display text-base font-semibold text-hub-ink">
            {title}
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
            selected={startOfDay(start)}
            now={now}
            isEnabled={(d) => mode === 'start' && dayOffset(d, now) >= 0 && dayOffset(d, now) <= 1}
            onSelect={setDay}
            onMonth={(delta) => setMonth(addVnMonths(month, delta))}
          />
          <div className="flex flex-col items-center gap-1">
            <div className="flex gap-1 text-xs text-hub-ink-muted">
              <span className="w-11 text-center">Hour</span>
              <span className="w-2" />
              <span className="w-11 text-center">Min</span>
            </div>
            <div className="flex items-center gap-1">
              <Wheel label="Hour" values={HOURS} value={activeClock.hour} onChange={(h) => setTime(h, activeClock.minute)} />
              <span className="w-2 text-center font-display text-lg text-hub-ink">:</span>
              <Wheel label="Minute" values={MINUTES} value={activeClock.minute} onChange={(m) => setTime(activeClock.hour, m)} />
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

        <p
          className={`flex items-start gap-1.5 text-xs ${
            isChecking ? 'text-hub-ink-muted' : asyncState.ok ? 'text-hub-ink-muted' : 'text-hub-unavailable'
          }`}
          role="status"
        >
          <span
            className={`mt-1 size-1.5 shrink-0 rounded-full ${
              isChecking ? 'bg-hub-reserved' : asyncState.ok ? 'bg-hub-available' : 'bg-hub-unavailable'
            }`}
          />
          {asyncState.message}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="!h-9" onClick={onCancel}>
            Cancel
          </Button>
          <Button className="!h-9" disabled={!canConfirm} onClick={() => onConfirm(start, end)}>
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}
