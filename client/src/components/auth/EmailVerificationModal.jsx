import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, MailCheck, RefreshCw, X } from 'lucide-react';
import { apiCall } from '../../lib/api';
import EmailVerificationBadge from './EmailVerificationBadge';
import OtpInput from './OtpInput';

/**
 * Modal for existing unverified accounts to verify their email via 6-digit OTP.
 */
export default function EmailVerificationModal({
  open,
  user,
  reason = '',
  onClose,
  onVerified
}) {
  const [step, setStep] = useState('send'); // 'send' | 'otp'
  const [sessionId, setSessionId] = useState('');
  const [emailMasked, setEmailMasked] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [mockMode, setMockMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep('send');
    setOtp('');
    setError('');
    setSuccessMsg('');
    setSessionId('');
    setCooldown(0);
  }, [open]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (!open) return null;

  async function handleSendOtp() {
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const data = await apiCall('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ purpose: 'verify_email' })
      });
      setSessionId(data.session_id);
      setEmailMasked(data.email_masked || user?.email || '');
      setCooldown(data.resend_after || 60);
      setMockMode(Boolean(data.mock_mode));
      setOtp('');
      setStep('otp');
      setSuccessMsg(`Đã gửi mã OTP gồm 6 chữ số đến ${data.email_masked || user?.email}.`);
    } catch (err) {
      setError(err.message || 'Không thể gửi mã OTP qua email.');
      if (err.retry_after) setCooldown(err.retry_after);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || busy) return;
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const data = await apiCall('/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, purpose: 'verify_email' })
      });
      setSessionId(data.session_id);
      setCooldown(data.resend_after || 60);
      setMockMode(Boolean(data.mock_mode));
      setOtp('');
      setSuccessMsg('Đã gửi lại mã OTP mới qua email.');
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
    setSuccessMsg('');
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
        email_verified: true,
        email_verified_at: data.email_verified_at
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
              <MailCheck size={22} />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">Xác minh email</h2>
              <div className="mt-1">
                <EmailVerificationBadge
                  status={step === 'otp' ? 'pending' : user?.email_verified ? 'verified' : 'unverified'}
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

        {step === 'send' ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
              <p className="text-xs font-semibold text-slate-500">Địa chỉ email tài khoản</p>
              <p className="mt-0.5 font-extrabold text-slate-900">{user?.email || '—'}</p>
            </div>
            <p className="text-xs leading-5 text-slate-500">
              Chúng tôi sẽ gửi mã xác minh gồm 6 chữ số tới email trên. Mã có hiệu lực trong 5 phút.
            </p>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleSendOtp}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              Gửi mã OTP qua email
            </button>
          </div>
        ) : (
          <form onSubmit={handleVerify} className="mt-5 space-y-4">
            <p className="text-sm text-slate-600">
              Nhập mã gồm 6 chữ số đã gửi tới <strong>{emailMasked}</strong>. Mã hết hạn sau 5 phút.
            </p>

            {mockMode && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800">
                Chế độ phát triển (Mock Email): sử dụng mã thử nghiệm do server cấu hình (<code>OTP_DEV_CODE</code>).
              </div>
            )}

            {successMsg && !error && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                <span>{successMsg}</span>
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
              Xác minh email
            </button>

            <div className="flex items-center justify-center">
              <button
                type="button"
                disabled={busy || cooldown > 0}
                onClick={handleResend}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 disabled:text-slate-400"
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
