import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { apiCall } from '../../lib/api';
import EmailVerificationBadge from './EmailVerificationBadge';
import OtpInput from './OtpInput';

/**
 * Two-step registration flow with 6-digit Email OTP verification (Nodemailer + Gmail SMTP):
 * Step 1: Name, Email, Password, Confirm Password -> Send OTP email
 * Step 2: 6-digit OTP -> Verify OTP -> Complete account registration
 */
export default function RegisterForm({ onSuccess, onSwitchToLogin }) {
  const [step, setStep] = useState(1); // 1: info, 2: otp
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [sessionId, setSessionId] = useState('');
  const [emailMasked, setEmailMasked] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [mockMode, setMockMode] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function handleStep1Submit(e) {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (!name.trim()) return setError('Vui lòng nhập họ và tên.');
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return setError('Vui lòng nhập địa chỉ email hợp lệ.');
    }
    if (password.length < 8) return setError('Mật khẩu phải có ít nhất 8 ký tự.');
    if (password !== confirmPassword) return setError('Mật khẩu xác nhận chưa khớp.');

    setBusy(true);
    try {
      const data = await apiCall('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          purpose: 'register'
        })
      });
      setSessionId(data.session_id);
      setEmailMasked(data.email_masked);
      setCooldown(data.resend_after || 60);
      setMockMode(Boolean(data.mock_mode));
      setOtp('');
      setStep(2);
      setInfoMsg(`Đã gửi mã OTP gồm 6 chữ số đến ${data.email_masked}.`);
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
    setInfoMsg('');
    setBusy(true);
    try {
      const data = await apiCall('/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          email: email.trim().toLowerCase(),
          purpose: 'register'
        })
      });
      setSessionId(data.session_id);
      setCooldown(data.resend_after || 60);
      setMockMode(Boolean(data.mock_mode));
      setOtp('');
      setInfoMsg('Đã gửi lại mã OTP mới vào email của bạn.');
    } catch (err) {
      setError(err.message || 'Không thể gửi lại mã OTP.');
      if (err.retry_after) setCooldown(err.retry_after);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyAndRegister(e) {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!/^\d{6}$/.test(otp)) {
      return setError('Vui lòng nhập đầy đủ 6 chữ số mã OTP.');
    }

    setBusy(true);
    try {
      // 1. Verify OTP hash on backend
      const verified = await apiCall('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, code: otp })
      });

      // 2. Complete registration using backend-signed email proof token
      const registered = await apiCall('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          confirm_password: confirmPassword,
          email_verification_token: verified.verification_token
        })
      });

      onSuccess?.(registered);
    } catch (err) {
      setError(err.message || 'Không thể hoàn tất đăng ký.');
    } finally {
      setBusy(false);
    }
  }

  if (step === 2) {
    return (
      <form onSubmit={handleVerifyAndRegister} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setStep(1);
              setError('');
              setInfoMsg('');
            }}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft size={14} /> Chỉnh sửa thông tin
          </button>
          <EmailVerificationBadge status="pending" size="xs" />
        </div>

        <p className="text-sm text-slate-600">
          Nhập mã xác minh 6 chữ số đã gửi tới <strong>{emailMasked}</strong>. Mã hết hạn sau <strong>5 phút</strong>.
        </p>

        {mockMode && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800">
            Chế độ phát triển (Mock Email): sử dụng mã test do server cấu hình (<code>OTP_DEV_CODE</code>).
          </div>
        )}

        {infoMsg && !error && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
            <span>{infoMsg}</span>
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
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 font-bold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {busy ? <Loader2 size={17} className="animate-spin" /> : <CheckCircle2 size={17} />}
          {busy ? 'Đang xác minh...' : 'Xác minh & tạo tài khoản'}
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            disabled={busy || cooldown > 0}
            onClick={handleResend}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 disabled:text-slate-400"
          >
            <RefreshCw size={13} />
            {cooldown > 0 ? `Gửi lại mã sau ${cooldown}s` : 'Gửi lại mã OTP'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleStep1Submit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-bold text-slate-700">Họ và tên</span>
        <input
          required
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Tên hiển thị"
          className="input"
        />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-bold text-slate-700">Email (nhận mã OTP)</span>
        <input
          required
          type="email"
          value={email}
          onChange={e => {
            setEmail(e.target.value);
            if (error) setError('');
          }}
          placeholder="you@example.com"
          className="input"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-bold text-slate-700">Mật khẩu</span>
          <input
            required
            minLength={8}
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Ít nhất 8 ký tự"
            className="input"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-bold text-slate-700">Xác nhận mật khẩu</span>
          <input
            required
            minLength={8}
            type="password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            placeholder="Nhập lại mật khẩu"
            className="input"
          />
        </label>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 font-bold text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {busy && <Loader2 size={17} className="animate-spin" />}
        {busy ? 'Đang gửi mã OTP...' : 'Tiếp tục & gửi mã OTP'}
      </button>

      <p className="text-center text-sm text-slate-500">
        Đã có tài khoản?{' '}
        <button type="button" onClick={onSwitchToLogin} className="font-bold text-brand-700">
          Đăng nhập
        </button>
      </p>
    </form>
  );
}
