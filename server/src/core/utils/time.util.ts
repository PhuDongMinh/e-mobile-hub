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
