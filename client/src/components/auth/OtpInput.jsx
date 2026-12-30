import React, { useRef } from 'react';

/**
 * 6-digit OTP input with auto-focus advance, Backspace retreat, and full paste support.
 */
export default function OtpInput({ value = '', onChange, disabled = false, length = 6 }) {
  const inputsRef = useRef([]);
  const digits = Array.from({ length }, (_, idx) => value[idx] || '');

  function focusIndex(idx) {
    const clamped = Math.max(0, Math.min(length - 1, idx));
    inputsRef.current[clamped]?.focus();
  }

  function handleChange(idx, raw) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[idx] = '';
      onChange?.(next.join(''));
      return;
    }

    // Handle typing or mobile autofill of multiple digits
    const next = [...digits];
    for (let i = 0; i < cleaned.length && idx + i < length; i += 1) {
      next[idx + i] = cleaned[i];
    }
    onChange?.(next.join(''));
    focusIndex(idx + cleaned.length);
  }

  function handleKeyDown(idx, e) {
    if (e.key === 'Backspace') {
      if (!digits[idx] && idx > 0) {
        e.preventDefault();
        const next = [...digits];
        next[idx - 1] = '';
        onChange?.(next.join(''));
        focusIndex(idx - 1);
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      focusIndex(idx - 1);
    } else if (e.key === 'ArrowRight' && idx < length - 1) {
      e.preventDefault();
      focusIndex(idx + 1);
    }
  }

  function handlePaste(e) {
    e.preventDefault();
    const pasted = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, length);
    if (!pasted) return;
    onChange?.(pasted);
    focusIndex(pasted.length - 1);
  }

  return (
    <div className="flex items-center justify-between gap-2 sm:gap-2.5" onPaste={handlePaste}>
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={el => {
            inputsRef.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={length}
          value={digit}
          disabled={disabled}
          aria-label={`Chữ số OTP thứ ${idx + 1}`}
          onChange={e => handleChange(idx, e.target.value)}
          onKeyDown={e => handleKeyDown(idx, e)}
          onFocus={e => e.target.select()}
          className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 text-center text-lg font-black text-slate-900 outline-none transition focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 sm:h-14 sm:text-xl"
        />
      ))}
    </div>
  );
}
