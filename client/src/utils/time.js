// Date/time helpers shared by the student screens. Labels follow the Figma copy:
// "Today 19 Sep · 09:30–11:30", "17h 20", "12:40", "2 h 30", "5m".

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const pad = (n) => String(n).padStart(2, '0');

export function fmtTime(value) {
  const d = new Date(value);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function startOfDay(value = Date.now()) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function dayOffset(value, now = Date.now()) {
  return Math.round((startOfDay(value) - startOfDay(now)) / DAY);
}

export function fmtDayMonth(value) {
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function fmtFullDate(value) {
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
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

// "17:30" → Date today at that time (null when the text is not HH:MM).
export function timeToday(hhmm, now = Date.now()) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  if (h > 23 || m > 59) return null;
  const d = startOfDay(now);
  d.setHours(h, m, 0, 0);
  return d;
}

// Rounds up to the next step (default 15 min): 09:07 → 09:15.
export function ceilTo(value, stepMinutes = 15) {
  const step = stepMinutes * MINUTE;
  return new Date(Math.ceil(new Date(value).getTime() / step) * step);
}
