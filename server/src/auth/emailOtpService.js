import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createRateLimiter } from '../chat/presence.js';
import { isValidUuid } from '../listingHelpers.js';
import { maskEmail } from './emailMailer.js';

export const OTP_TTL_MINUTES = 5;
export const OTP_TTL_MS = OTP_TTL_MINUTES * 60 * 1000; // 5 minutes
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_VERIFY_ATTEMPTS = 5;
export const MAX_RESENDS = 5;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_CODE_RE = /^\d{6}$/;

function httpError(message, status = 400, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

export function normalizeEmail(rawEmail) {
  if (typeof rawEmail !== 'string') return { ok: false, error: 'Vui lòng nhập địa chỉ email.' };
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Địa chỉ email không hợp lệ.' };
  }
  return { ok: true, email };
}

/**
 * Cryptographically secure random 6-digit OTP (000000–999999).
 */
export function generateOtpCode() {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashOtp(otpCode, salt, secret) {
  return crypto
    .createHmac('sha256', String(secret))
    .update(`${salt}:${otpCode}`)
    .digest('hex');
}

export function verifyOtpHash(otpCode, salt, expectedHash, secret) {
  if (!otpCode || !salt || !expectedHash) return false;
  const actualBuf = Buffer.from(hashOtp(otpCode, salt, secret), 'hex');
  const expectedBuf = Buffer.from(String(expectedHash), 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function createEmailOtpService({ db, mailer, jwtSecret }) {
  const ipLimiter = createRateLimiter({ maxEvents: 15, windowMs: 15 * 60 * 1000 });
  const emailLimiter = createRateLimiter({ maxEvents: 5, windowMs: 60 * 60 * 1000 });

  function signVerificationProof({ email, sessionId }) {
    return jwt.sign(
      { purpose: 'email_verified', email, session_id: sessionId },
      jwtSecret,
      { expiresIn: '15m' }
    );
  }

  function nextOtpPair() {
    const code =
      mailer.isMockMode?.() && process.env.OTP_DEV_CODE?.trim()
        ? process.env.OTP_DEV_CODE.trim()
        : generateOtpCode();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashOtp(code, salt, jwtSecret);
    return { code, salt, hash };
  }

  async function sendOtp({ rawEmail, purpose = 'register', userId = null, ip = 'unknown' }) {
    if (!['register', 'verify_email'].includes(purpose)) {
      throw httpError('Mục đích xác minh không hợp lệ.', 400);
    }

    let targetEmail;
    if (purpose === 'verify_email') {
      if (!userId) throw httpError('Vui lòng đăng nhập để xác minh email.', 401);
      // Always derive email from authenticated DB user — never trust client-supplied userId/email
      const { data: user, error: uErr } = await db
        .from('users')
        .select('id,email,email_verified')
        .eq('id', userId)
        .maybeSingle();
      if (uErr || !user) throw httpError('Không tìm thấy tài khoản.', 404);
      if (user.email_verified) {
        throw httpError('Email tài khoản của bạn đã được xác minh rồi.', 400);
      }
      targetEmail = user.email.trim().toLowerCase();
    } else {
      const norm = normalizeEmail(rawEmail);
      if (!norm.ok) throw httpError(norm.error, 400);
      targetEmail = norm.email;

      const { data: existing, error: lookupErr } = await db
        .from('users')
        .select('id')
        .eq('email', targetEmail)
        .maybeSingle();
      if (lookupErr) throw httpError('Không thể kiểm tra email.', 500);
      if (existing) {
        throw httpError('Email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác.', 409);
      }
    }

    if (!ipLimiter.allow(`ip:${ip}`)) {
      throw httpError('Bạn đã yêu cầu OTP quá nhiều lần. Vui lòng thử lại sau.', 429);
    }
    if (!emailLimiter.allow(`email:${targetEmail}`)) {
      throw httpError('Email này đã vượt giới hạn gửi OTP. Vui lòng thử lại sau 1 giờ.', 429);
    }

    // Enforce 60s resend cooldown on active pending session
    const { data: latest } = await db
      .from('email_verification_sessions')
      .select('*')
      .eq('email', targetEmail)
      .eq('purpose', purpose)
      .eq('status', 'PENDING')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nowMs = Date.now();
    if (latest) {
      const elapsedSec = Math.floor((nowMs - new Date(latest.last_sent_at).getTime()) / 1000);
      if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
        const retryAfter = RESEND_COOLDOWN_SECONDS - elapsedSec;
        throw httpError(`Vui lòng chờ ${retryAfter} giây trước khi gửi lại mã OTP.`, 429, {
          retry_after: retryAfter
        });
      }
      await db
        .from('email_verification_sessions')
        .update({ status: 'EXPIRED' })
        .eq('id', latest.id);
    }

    const { code, salt, hash } = nextOtpPair();

    // Send email first so we don't store orphaned active sessions if SMTP fails
    const dispatch = await mailer.sendOtpEmail({
      to: targetEmail,
      otpCode: code,
      purpose,
      expiresMinutes: OTP_TTL_MINUTES
    });

    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();

    const { data: session, error: insertErr } = await db
      .from('email_verification_sessions')
      .insert({
        email: targetEmail,
        purpose,
        user_id: purpose === 'verify_email' ? userId : null,
        otp_hash: hash,
        otp_salt: salt,
        status: 'PENDING',
        attempts: 0,
        max_attempts: MAX_VERIFY_ATTEMPTS,
        resend_count: 0,
        last_sent_at: nowIso,
        expires_at: expiresAt,
        ip_address: String(ip || '').slice(0, 64)
      })
      .select('id,expires_at,status')
      .single();

    if (insertErr || !session) {
      throw httpError('Không thể tạo phiên xác minh email.', 500);
    }

    return {
      session_id: session.id,
      email_masked: maskEmail(targetEmail),
      expires_at: session.expires_at,
      expires_in_seconds: OTP_TTL_MINUTES * 60,
      resend_after: RESEND_COOLDOWN_SECONDS,
      mock_mode: dispatch.provider === 'dev_mock'
    };
  }

  async function resendOtp({ sessionId, rawEmail, purpose = 'register', userId = null, ip = 'unknown' }) {
    if (!isValidUuid(sessionId)) {
      return sendOtp({ rawEmail, purpose, userId, ip });
    }

    const { data: session, error } = await db
      .from('email_verification_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (error || !session) {
      throw httpError('Phiên xác minh không tồn tại. Vui lòng yêu cầu mã OTP mới.', 404);
    }
    if (session.purpose === 'verify_email' && session.user_id !== userId) {
      throw httpError('Bạn không có quyền truy cập phiên xác minh này.', 403);
    }
    if (session.status !== 'PENDING') {
      throw httpError('Phiên xác minh đã kết thúc. Vui lòng yêu cầu mã OTP mới.', 400);
    }
    if (session.resend_count >= MAX_RESENDS) {
      throw httpError('Bạn đã gửi lại OTP quá số lần cho phép. Vui lòng thử lại sau.', 429);
    }

    const nowMs = Date.now();
    const elapsedSec = Math.floor((nowMs - new Date(session.last_sent_at).getTime()) / 1000);
    if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
      const retryAfter = RESEND_COOLDOWN_SECONDS - elapsedSec;
      throw httpError(`Vui lòng chờ ${retryAfter} giây trước khi gửi lại mã OTP.`, 429, {
        retry_after: retryAfter
      });
    }

    if (!ipLimiter.allow(`ip:${ip}`)) {
      throw httpError('Bạn đã yêu cầu OTP quá nhiều lần. Vui lòng thử lại sau.', 429);
    }
    if (!emailLimiter.allow(`email:${session.email}`)) {
      throw httpError('Email này đã vượt giới hạn gửi OTP. Vui lòng thử lại sau 1 giờ.', 429);
    }

    const { code, salt, hash } = nextOtpPair();
    const dispatch = await mailer.sendOtpEmail({
      to: session.email,
      otpCode: code,
      purpose: session.purpose,
      expiresMinutes: OTP_TTL_MINUTES
    });

    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();

    await db
      .from('email_verification_sessions')
      .update({
        otp_hash: hash,
        otp_salt: salt,
        resend_count: session.resend_count + 1,
        attempts: 0,
        last_sent_at: nowIso,
        expires_at: expiresAt
      })
      .eq('id', session.id);

    return {
      session_id: session.id,
      email_masked: maskEmail(session.email),
      expires_at: expiresAt,
      expires_in_seconds: OTP_TTL_MINUTES * 60,
      resend_after: RESEND_COOLDOWN_SECONDS,
      mock_mode: dispatch.provider === 'dev_mock'
    };
  }

  async function verifyOtp({ sessionId, code, userId = null }) {
    if (!isValidUuid(sessionId)) {
      throw httpError('Phiên xác minh OTP không hợp lệ.', 400);
    }
    const otpCode = String(code || '').trim();
    if (!OTP_CODE_RE.test(otpCode)) {
      throw httpError('Mã OTP phải gồm đúng 6 chữ số.', 400);
    }

    const { data: session, error } = await db
      .from('email_verification_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (error || !session) {
      throw httpError('Phiên xác minh không tồn tại hoặc đã hết hạn.', 404);
    }
    if (session.purpose === 'verify_email') {
      if (!userId) throw httpError('Vui lòng đăng nhập để xác minh email.', 401);
      if (session.user_id !== userId) {
        throw httpError('Bạn không có quyền xác minh phiên này.', 403);
      }
    }
    if (session.status === 'LOCKED') {
      throw httpError('Bạn đã nhập sai quá 5 lần. Vui lòng yêu cầu mã OTP mới.', 429);
    }
    if (session.status === 'CONSUMED' || session.status === 'VERIFIED') {
      throw httpError('Mã OTP này đã được sử dụng.', 400);
    }
    if (session.status === 'EXPIRED' || new Date(session.expires_at).getTime() <= Date.now()) {
      await db
        .from('email_verification_sessions')
        .update({ status: 'EXPIRED' })
        .eq('id', session.id);
      throw httpError('Mã OTP đã hết hạn (quá 5 phút). Vui lòng gửi lại mã mới.', 400);
    }
    if (session.attempts >= session.max_attempts) {
      await db
        .from('email_verification_sessions')
        .update({ status: 'LOCKED' })
        .eq('id', session.id);
      throw httpError('Bạn đã nhập sai quá 5 lần. Vui lòng yêu cầu mã OTP mới.', 429);
    }

    const valid = verifyOtpHash(otpCode, session.otp_salt, session.otp_hash, jwtSecret);
    if (!valid) {
      const nextAttempts = session.attempts + 1;
      const locked = nextAttempts >= session.max_attempts;
      await db
        .from('email_verification_sessions')
        .update({
          attempts: nextAttempts,
          status: locked ? 'LOCKED' : 'PENDING'
        })
        .eq('id', session.id);

      const remaining = Math.max(0, session.max_attempts - nextAttempts);
      throw httpError(
        locked
          ? 'Bạn đã nhập sai quá 5 lần. Phiên xác minh đã bị khóa, vui lòng yêu cầu mã mới.'
          : `Mã OTP chưa chính xác. Bạn còn ${remaining} lần thử.`,
        locked ? 429 : 400,
        { remaining_attempts: remaining, locked }
      );
    }

    const verifiedAt = new Date().toISOString();

    if (session.purpose === 'verify_email') {
      const { error: updateErr } = await db
        .from('users')
        .update({
          email_verified: true,
          email_verified_at: verifiedAt
        })
        .eq('id', userId);
      if (updateErr) throw httpError('Không thể cập nhật trạng thái xác minh email.', 500);

      await db
        .from('email_verification_sessions')
        .update({ status: 'CONSUMED' })
        .eq('id', session.id);

      return {
        verified: true,
        email_verified: true,
        email_verified_at: verifiedAt
      };
    }

    // Registration flow: invalidate OTP reuse by marking VERIFIED and issuing single-use proof JWT
    await db
      .from('email_verification_sessions')
      .update({ status: 'VERIFIED' })
      .eq('id', session.id);

    return {
      verified: true,
      email_masked: maskEmail(session.email),
      verification_token: signVerificationProof({
        email: session.email,
        sessionId: session.id
      })
    };
  }

  async function consumeRegistrationProof(verificationToken, expectedEmail) {
    if (!verificationToken || typeof verificationToken !== 'string') {
      throw httpError('Vui lòng xác minh email bằng mã OTP trước khi đăng ký.', 400);
    }

    let payload;
    try {
      payload = jwt.verify(verificationToken, jwtSecret);
    } catch {
      throw httpError('Xác minh email đã hết hạn. Vui lòng gửi lại OTP.', 400);
    }

    if (payload?.purpose !== 'email_verified' || !payload?.email || !payload?.session_id) {
      throw httpError('Mã xác minh email không hợp lệ.', 400);
    }
    if (expectedEmail && payload.email !== expectedEmail.trim().toLowerCase()) {
      throw httpError('Email đăng ký không khớp với email đã xác minh OTP.', 400);
    }

    const { data: session, error } = await db
      .from('email_verification_sessions')
      .select('*')
      .eq('id', payload.session_id)
      .maybeSingle();

    if (error || !session || session.purpose !== 'register') {
      throw httpError('Phiên xác minh email không hợp lệ.', 400);
    }
    if (session.status !== 'VERIFIED') {
      throw httpError('Mã xác minh email đã được sử dụng hoặc hết hạn.', 400);
    }

    await db
      .from('email_verification_sessions')
      .update({ status: 'CONSUMED' })
      .eq('id', session.id);

    return {
      email: session.email,
      verifiedAt: new Date().toISOString()
    };
  }

  return {
    sendOtp,
    resendOtp,
    verifyOtp,
    consumeRegistrationProof
  };
}
