import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { apiCall } from '../../lib/api';
import OtpInput from './OtpInput';
import PhoneInput, { validateClientPhone } from './PhoneInput';
import PhoneVerificationBadge from './PhoneVerificationBadge';

/**
 * Reusable modal for existing accounts to verify or update their phone number via SMS OTP.
 * Old verified phone remains intact until the new phone OTP check succeeds on the backend.
 */
export default function PhoneVerificationModal({
  open,
  user,
  reason = '',
  onClose,
  onVerified
}) {
  const [step, setStep] = useState('phone'); // 'phone' | 'otp'
  const [countryCode, setCountryCode] = useState('+84');
  const [phone, setPhone] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [phoneMasked, setPhoneMasked] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [mockMode, setMockMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep('phone');
    setOtp('');
    setError('');
    setSessionId('');
    setCooldown(0);
  }, [open]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (!open) return null;

  async function handleSendOtp(e) {
    e?.preventDefault();
    setError('');
    const validationErr = validateClientPhone(phone, countryCode);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setBusy(true);
    try {
      const data = await apiCall('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          country_code: countryCode,
          purpose: 'update_phone'
        })
      });
      setSessionId(data.session_id);
      setPhoneMasked(data.phone_masked);
      setCooldown(data.resend_after || 60);
      setMockMode(Boolean(data.mock_mode));
      setOtp('');
      setStep('otp');
    } catch (err) {
      setError(err.message || 'Không thể gửi mã OTP.');
      if (err.retry_after) setCooldown(err.retry_after);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || busy) return;
    setError('');
    setBusy(true);
    try {
      const data = await apiCall('/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          phone,
          country_code: countryCode,
          purpose: 'update_phone'
        })
      });
      setSessionId(data.session_id);
      setCooldown(data.resend_after || 60);
      setMockMode(Boolean(data.mock_mode));
      setOtp('');
    } catch (err) {
      setError(err.message || 'Không thể gửi lại mã OTP.');
      if (err.retry_after) setCooldown(err.retry_after);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(e) {
    e?.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(otp)) {
      setError('Vui lòng nhập đầy đủ 6 chữ số mã OTP.');
      return;
    }

    setBusy(true);
    try {
      const data = await apiCall('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, code: otp })
      });
      onVerified?.({
        phone_number_masked: data.phone_number_masked,
        phone_verified: true,
        phone_verified_at: data.phone_verified_at
      });
      onClose?.();
    } catch (err) {
      setError(err.message || 'Mã OTP chưa chính xác.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={e => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700">
              <ShieldCheck size={22} />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">
                {user?.phone_verified ? 'Đổi số điện thoại' : 'Xác minh số điện thoại'}
              </h2>
              <div className="mt-1">
                <PhoneVerificationBadge
                  status={step === 'otp' ? 'pending' : user?.phone_verified ? 'verified' : 'unverified'}
                  size="xs"
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {reason && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-800">
            {reason}
          </div>
        )}

        {user?.phone_verified && user?.phone_number_masked && step === 'phone' && (
          <p className="mt-3 text-xs text-slate-500">
            Số đã xác minh hiện tại: <strong className="text-slate-700">{user.phone_number_masked}</strong>.
            Số cũ vẫn được giữ nguyên cho đến khi số mới xác minh thành công.
          </p>
        )}

        {step === 'phone' ? (
          <form onSubmit={handleSendOtp} className="mt-5 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-slate-700">
                Số điện thoại nhận mã SMS OTP
              </label>
              <PhoneInput
                countryCode={countryCode}
                onCountryCodeChange={setCountryCode}
                value={phone}
                onChange={v => {
                  setPhone(v);
                  setError('');
                }}
                disabled={busy}
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !phone.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              Gửi mã OTP qua SMS
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="mt-5 space-y-4">
            <p className="text-sm text-slate-600">
              Nhập mã gồm 6 chữ số đã gửi tới <strong>{phoneMasked}</strong>
            </p>

            {mockMode && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800">
                Chế độ phát triển (Mock SMS): sử dụng mã thử nghiệm do server cấu hình (mặc định: <code>123456</code>).
              </div>
            )}

            <OtpInput value={otp} onChange={setOtp} disabled={busy} />

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || otp.length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              Xác minh số điện thoại
            </button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStep('phone');
                  setError('');
                }}
                className="font-bold text-slate-500 hover:text-slate-800"
              >
                ← Đổi số khác
              </button>
              <button
                type="button"
                disabled={busy || cooldown > 0}
                onClick={handleResend}
                className="inline-flex items-center gap-1 font-bold text-brand-700 disabled:text-slate-400"
              >
                <RefreshCw size={12} />
                {cooldown > 0 ? `Gửi lại sau ${cooldown}s` : 'Gửi lại mã OTP'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
