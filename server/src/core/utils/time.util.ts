const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

/**
 * Cộng thêm số phút vào một mốc thời gian
 */
export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MS_PER_MINUTE);
}

/**
 * Trừ đi số phút từ một mốc thời gian
 */
export function subMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() - minutes * MS_PER_MINUTE);
}

/**
 * Tính chênh lệch theo phút giữa 2 mốc thời gian (target - base)
 * Kết quả dương nếu target ở tương lai so với base
 */
export function diffInMinutes(target: Date, base: Date): number {
  return (target.getTime() - base.getTime()) / MS_PER_MINUTE;
}

/**
 * Cộng thêm số giờ vào một mốc thời gian
 */
export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * MS_PER_HOUR);
}

/**
 * Trừ đi số giờ từ một mốc thời gian
 */
export function subHours(date: Date, hours: number): Date {
  return new Date(date.getTime() - hours * MS_PER_HOUR);
}

/**
 * Kiểm tra xem dateA có xảy ra trước dateB hay không
 */
export function isBefore(dateA: Date, dateB: Date): boolean {
  return dateA.getTime() < dateB.getTime();
}

/**
 * Kiểm tra xem dateA có xảy ra sau dateB hay không
 */
export function isAfter(dateA: Date, dateB: Date): boolean {
  return dateA.getTime() > dateB.getTime();
}

/**
 * Trích xuất timezone offset từ chuỗi ISO 8601 (ví dụ: '+07:00', '-05:00', 'Z').
 * Mặc định trả về fallbackOffset ('+07:00' cho Vietnam) nếu chuỗi không chứa offset rõ ràng.
 */
export function extractTimezoneOffset(isoString?: string | null, fallbackOffset: string = '+07:00'): string {
  if (!isoString || typeof isoString !== 'string') {
    return fallbackOffset;
  }
  const trimmed = isoString.trim();
  if (trimmed.endsWith('Z') || trimmed.endsWith('z')) {
    return 'Z';
  }
  const match = trimmed.match(/([+-])(\d{2}):?(\d{2})?$/);
  if (match) {
    const sign = match[1];
    const hours = match[2];
    const minutes = match[3] ?? '00';
    return `${sign}${hours}:${minutes}`;
  }
  return fallbackOffset;
}

/**
 * Format Date object thành chuỗi ISO 8601 kèm timezone offset chỉ định (ví dụ: '+07:00', 'Z').
 * Nếu offset là 'Z', trả về date.toISOString().
 * Nếu offset dạng +HH:MM hoặc -HH:MM, dịch chuyển epoch sang local time và ghép offset.
 */
export function formatIsoWithOffset(date?: Date | null, offsetStr: string = '+07:00'): string {
  if (!date || !(date instanceof Date) || isNaN(date.getTime())) {
    return '';
  }
  if (offsetStr === 'Z' || offsetStr === 'z') {
    return date.toISOString();
  }
  const match = offsetStr.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (!match) {
    return date.toISOString();
  }
  const sign = match[1] === '+' ? 1 : -1;
  const hours = parseInt(match[2] ?? '0', 10);
  const minutes = parseInt(match[3] ?? '0', 10);
  const totalOffsetMinutes = sign * (hours * 60 + minutes);

  const shiftedDate = new Date(date.getTime() + totalOffsetMinutes * MS_PER_MINUTE);
  const YYYY = shiftedDate.getUTCFullYear();
  const MM = String(shiftedDate.getUTCMonth() + 1).padStart(2, '0');
  const DD = String(shiftedDate.getUTCDate()).padStart(2, '0');
  const HH = String(shiftedDate.getUTCHours()).padStart(2, '0');
  const mm = String(shiftedDate.getUTCMinutes()).padStart(2, '0');
  const ss = String(shiftedDate.getUTCSeconds()).padStart(2, '0');
  const SSS = String(shiftedDate.getUTCMilliseconds()).padStart(3, '0');

  const normalizedOffset = `${match[1]}${match[2]}:${match[3]}`;
  return `${YYYY}-${MM}-${DD}T${HH}:${mm}:${ss}.${SSS}${normalizedOffset}`;
}

const STRICT_ISO_WITH_OFFSET_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,9})?)?(Z|z|([+-])([01]\d|2[0-3]):?([0-5]\d))$/;

/**
 * Parses an ISO-8601 datetime string strictly requiring an explicit timezone offset (`Z` or `±HH:MM`).
 * Rejects naive local timestamps (e.g. `2026-11-18T09:00:00`) and invalid calendar dates (e.g. Feb 30).
 */
export function parseIsoInstantStrict(
  value: unknown,
  fieldName: string = 'timestamp'
): Date {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${fieldName} is required and must be an ISO 8601 datetime string with timezone offset.`);
  }

  const trimmed = value.trim();
  const match = STRICT_ISO_WITH_OFFSET_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(
      `${fieldName} must be a valid ISO 8601 datetime string with explicit timezone offset (e.g. 'Z' or '+07:00').`
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const offsetToken = match[7]!;
  let totalOffsetMinutes = 0;
  let normalized = trimmed;

  if (offsetToken !== 'Z' && offsetToken !== 'z') {
    const sign = match[8] === '+' ? 1 : -1;
    const offsetHours = Number(match[9]);
    const offsetMins = Number(match[10]);
    totalOffsetMinutes = sign * (offsetHours * 60 + offsetMins);
    if (!offsetToken.includes(':')) {
      normalized = `${trimmed.slice(0, trimmed.length - offsetToken.length)}${match[8]}${match[9]}:${match[10]}`;
    }
  }

  const parsed = new Date(normalized);
  if (isNaN(parsed.getTime())) {
    throw new Error(`${fieldName} is not a valid datetime instant.`);
  }

  // Guard against silent JS Date rollover (e.g. 2026-02-30 -> 2026-03-02)
  const shifted = new Date(parsed.getTime() + totalOffsetMinutes * MS_PER_MINUTE);
  if (
    shifted.getUTCFullYear() !== year ||
    shifted.getUTCMonth() + 1 !== month ||
    shifted.getUTCDate() !== day
  ) {
    throw new Error(`${fieldName} contains an invalid calendar date.`);
  }

  return parsed;
}

const VN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Extracts weekday ('Mon'..'Sun') and clock minutes in Asia/Ho_Chi_Minh (+07:00),
 * independent of the host OS timezone.
 */
export function getVietnamTimeParts(date: Date = new Date()): {
  day: string;
  hours: number;
  minutes: number;
  minutesOfDay: number;
  hhmm: string;
} {
  const vnShifted = new Date(date.getTime() + 7 * MS_PER_HOUR);
  const day = VN_DAYS[vnShifted.getUTCDay()] ?? 'Mon';
  const hours = vnShifted.getUTCHours();
  const minutes = vnShifted.getUTCMinutes();
  return {
    day,
    hours,
    minutes,
    minutesOfDay: hours * 60 + minutes,
    hhmm: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
  };
}
