import React from 'react';

export const COUNTRY_CODE_OPTIONS = [
  { code: '+84', label: 'VN (+84)' },
  { code: '+1', label: 'US (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+65', label: 'SG (+65)' },
  { code: '+81', label: 'JP (+81)' },
  { code: '+82', label: 'KR (+82)' }
];

export function validateClientPhone(rawPhone, countryCode = '+84') {
  const cleaned = String(rawPhone || '').replace(/[\s().-]/g, '').trim();
  if (!cleaned) return 'Vui lòng nhập số điện thoại.';
  if (countryCode === '+84' && !cleaned.startsWith('+')) {
    const national = cleaned.startsWith('84') && cleaned.length === 11
      ? `0${cleaned.slice(2)}`
      : cleaned.startsWith('0')
        ? cleaned
        : `0${cleaned}`;
    if (!/^0[35789]\d{8}$/.test(national)) {
      return 'Số điện thoại Việt Nam cần gồm 10 chữ số hợp lệ (đầu 03, 05, 07, 08, 09).';
    }
    return '';
  }
  if (!/^\+?\d{8,15}$/.test(cleaned)) {
    return 'Định dạng số điện thoại không hợp lệ.';
  }
  return '';
}

export default function PhoneInput({
  countryCode = '+84',
  onCountryCodeChange,
  value = '',
  onChange,
  disabled = false,
  error = '',
  placeholder = '0901 234 567'
}) {
  return (
    <div>
      <div className="flex gap-2">
        <select
          aria-label="Mã quốc gia"
          value={countryCode}
          disabled={disabled}
          onChange={e => onCountryCodeChange?.(e.target.value)}
          className="input w-[112px] shrink-0 px-2.5 font-semibold"
        >
          {COUNTRY_CODE_OPTIONS.map(opt => (
            <option key={opt.code} value={opt.code}>
              {opt.label}
            </option>
          ))}
        </select>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={value}
          disabled={disabled}
          onChange={e => onChange?.(e.target.value)}
          placeholder={placeholder}
          className={`input flex-1 ${error ? 'border-rose-400 focus:border-rose-500' : ''}`}
        />
      </div>
      {error && <p className="mt-1 text-xs font-semibold text-rose-600">{error}</p>}
    </div>
  );
}
