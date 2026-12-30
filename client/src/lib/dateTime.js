export const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function formatVNDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: VN_TIMEZONE,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(new Date(iso));
  } catch {
    return '—';
  }
}

export function formatVNShort(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: VN_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit'
    }).format(new Date(iso));
  } catch {
    return '—';
  }
}

/**
 * Returns YYYY-MM-DD and HH:mm strings in Asia/Ho_Chi_Minh timezone.
 */
export function getVNDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${map.hour === '24' ? '00' : map.hour}:${map.minute}`
  };
}

export function getTomorrowVNDate() {
  return getVNDateParts(new Date(Date.now() + 24 * 60 * 60 * 1000)).dateStr;
}

/**
 * Converts a local date ("YYYY-MM-DD") and time ("HH:mm") interpreted in Asia/Ho_Chi_Minh (+07:00)
 * into a standard ISO UTC string.
 */
export function vnDateTimeToIso(dateStr, timeStr) {
  if (!dateStr || !timeStr) return '';
  const d = new Date(`${dateStr}T${timeStr}:00+07:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}
