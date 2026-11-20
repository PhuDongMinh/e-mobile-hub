// Date/time helpers shared by the student screens. All calendar & clock formatting
// resolves deterministically in Asia/Ho_Chi_Minh (+07:00) regardless of browser OS TZ.

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const APP_TIME_ZONE = 'Asia/Ho_Chi_Minh';
export const APP_TZ_OFFSET = '+07:00';

const pad = (n) => String(n).padStart(2, '0');

const VN_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function getVnDateParts(value = Date.now()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new RangeError(`Invalid date/time value: ${String(value)}`);
  }
  const parts = {};
  for (const part of VN_PARTS_FORMATTER.formatToParts(d)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hourNum = Number(parts.hour) % 24;
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: pad(hourNum),
    minute: parts.minute,
    second: parts.second,
  };
}

export function getVnClock(value = Date.now()) {
  const parts = getVnDateParts(value);
  return { hour: Number(parts.hour), minute: Number(parts.minute) };
}

export function setVnClock(baseDate, hour, minute) {
  const parts = getVnDateParts(baseDate);
  return new Date(`${parts.year}-${parts.month}-${parts.day}T${pad(hour)}:${pad(minute)}:00.000${APP_TZ_OFFSET}`);
}

// Explicit ISO-8601 string with +07:00 offset for strict BE parseIsoInstantStrict checks.
export function toIsoOffsetVn(value = Date.now()) {
  const p = getVnDateParts(value);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${APP_TZ_OFFSET}`;
}

export function fmtTime(value) {
  const parts = getVnDateParts(value);
  return `${parts.hour}:${parts.minute}`;
}

export function startOfDay(value = Date.now()) {
  const parts = getVnDateParts(value);
  return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00.000${APP_TZ_OFFSET}`);
}

export function dayOffset(value, now = Date.now()) {
  return Math.round((startOfDay(value).getTime() - startOfDay(now).getTime()) / DAY);
}

export function fmtDayMonth(value) {
  return new Date(value).toLocaleDateString('en-GB', {
    timeZone: APP_TIME_ZONE,
    day: 'numeric',
    month: 'short',
  });
}

export function fmtFullDate(value) {
  return new Date(value).toLocaleDateString('en-GB', {
    timeZone: APP_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

// "Today" / "Tomorrow" / "Yesterday" / "17 Sep"
export function dayName(value, now = Date.now()) {
  const offset = dayOffset(value, now);
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  if (offset === -1) return 'Yesterday';
  return fmtDayMonth(value);
}

// "Today 19 Sep" (or just "17 Sep" for other days)
export function dayLabel(value, now = Date.now()) {
  const name = dayName(value, now);
  return Math.abs(dayOffset(value, now)) <= 1 ? `${name} ${fmtDayMonth(value)}` : name;
}

// "Today 19 Sep · 09:30–11:30"
export function fmtWindow(start, end, now = Date.now()) {
  return `${dayLabel(start, now)} · ${fmtTime(start)}–${fmtTime(end)}`;
}

// "Today 19 Sep · 09:30 → 11:30"
export function fmtWindowArrow(start, end, now = Date.now()) {
  return `${dayLabel(start, now)} · ${fmtTime(start)} → ${fmtTime(end)}`;
}

// Countdown: "17h 20" above an hour, "12:40" (mm:ss) below.
export function fmtCountdown(ms) {
  const safe = Math.max(0, ms);
  if (safe >= HOUR) {
    const totalMinutes = Math.floor(safe / MINUTE);
    return `${Math.floor(totalMinutes / 60)}h ${pad(totalMinutes % 60)}`;
  }
  const totalSeconds = Math.ceil(safe / 1000);
  return `${pad(Math.floor(totalSeconds / 60))}:${pad(totalSeconds % 60)}`;
}

// Durations in minutes: "18 min", "2 h", "2 h 30"
export function fmtDuration(minutes) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)}` : `${m / 60} h`;
}

// Elapsed time for list rows: "Now", "5m", "2h", "1d"
export function fmtAgo(value, now = Date.now()) {
  const minutes = Math.floor((now - new Date(value).getTime()) / MINUTE);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}

// "17:30" → Date today in Asia/Ho_Chi_Minh at that time (null when not HH:MM).
export function timeToday(hhmm, now = Date.now()) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  if (h > 23 || m > 59) return null;
  return setVnClock(now, h, m);
}

// Rounds up to the next step (default 15 min): 09:07 → 09:15.
export function ceilTo(value, stepMinutes = 15) {
  const step = stepMinutes * MINUTE;
  return new Date(Math.ceil(new Date(value).getTime() / step) * step);
}
