const VN_MOBILE_RE = /^\+84[35789]\d{8}$/;
const GENERAL_E164_RE = /^\+[1-9]\d{7,14}$/;

export const COUNTRY_CODES = [
  { code: '+84', label: 'Việt Nam (+84)' },
  { code: '+1', label: 'Mỹ / Canada (+1)' },
  { code: '+44', label: 'Anh (+44)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+81', label: 'Nhật Bản (+81)' },
  { code: '+82', label: 'Hàn Quốc (+82)' }
];

/**
 * Normalizes a phone number into strict E.164 format (default Vietnam +84).
 * Accepts: "0901234567", "901234567", "+84901234567", "84901234567", "0084901234567", with spaces/dashes/dots.
 */
export function normalizePhoneToE164(rawPhone, countryCode = '+84') {
  if (typeof rawPhone !== 'string') {
    return { ok: false, error: 'Vui lòng nhập số điện thoại.' };
  }

  const cleaned = rawPhone.replace(/[\s().-]/g, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Vui lòng nhập số điện thoại.' };
  }

  const cc = String(countryCode || '+84').trim().startsWith('+')
    ? String(countryCode || '+84').trim()
    : `+${String(countryCode || '84').trim()}`;

  let candidate;
  if (cleaned.startsWith('+')) {
    candidate = cleaned;
  } else if (cleaned.startsWith('00')) {
    candidate = `+${cleaned.slice(2)}`;
  } else if (cc === '+84' && /^84\d{9}$/.test(cleaned)) {
    candidate = `+${cleaned}`;
  } else if (cleaned.startsWith('0')) {
    candidate = `${cc}${cleaned.slice(1)}`;
  } else {
    candidate = `${cc}${cleaned}`;
  }

  if (!GENERAL_E164_RE.test(candidate)) {
    return { ok: false, error: 'Định dạng số điện thoại không hợp lệ.' };
  }

  if (candidate.startsWith('+84') && !VN_MOBILE_RE.test(candidate)) {
    return {
      ok: false,
      error: 'Số điện thoại Việt Nam phải là số di động hợp lệ gồm 10 chữ số (đầu 03, 05, 07, 08, 09).'
    };
  }

  return { ok: true, phone: candidate };
}

/**
 * Masks sensitive middle digits for safe display in UI and logs.
 * Example: "+84901234567" -> "+84 ••• ••4 567"
 */
export function maskPhoneNumber(e164) {
  if (!e164 || typeof e164 !== 'string') return '';
  const digits = e164.replace(/[^\d+]/g, '');
  if (digits.length < 7) return '••••';
  if (digits.startsWith('+84') && digits.length === 12) {
    return `+84 ••• ••${digits.slice(-4, -3)} ${digits.slice(-3)}`;
  }
  const head = digits.slice(0, 3);
  const tail = digits.slice(-3);
  return `${head} ••• ${tail}`;
}
