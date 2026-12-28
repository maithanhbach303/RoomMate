import jwt from 'jsonwebtoken';
import { createRateLimiter } from '../chat/presence.js';
import { isValidUuid } from '../listingHelpers.js';
import { maskPhoneNumber, normalizePhoneToE164 } from './phoneUtils.js';

export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_VERIFY_ATTEMPTS = 5;
export const MAX_RESENDS = 5;

const OTP_CODE_RE = /^\d{6}$/;

function httpError(message, status = 400, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

export function createOtpService({ db, provider, jwtSecret }) {
  const ipLimiter = createRateLimiter({ maxEvents: 15, windowMs: 15 * 60 * 1000 });
  const phoneLimiter = createRateLimiter({ maxEvents: 5, windowMs: 60 * 60 * 1000 });

  async function findOwnerByPhone(phoneE164) {
    const { data, error } = await db
      .from('users')
      .select('id,phone_verified')
      .eq('phone_number', phoneE164)
      .maybeSingle();
    if (error) throw httpError('Không thể kiểm tra số điện thoại.', 500);
    return data || null;
  }

  function signVerificationProof({ phoneE164, sessionId }) {
    return jwt.sign(
      { purpose: 'phone_verified', phone_number: phoneE164, session_id: sessionId },
      jwtSecret,
      { expiresIn: '15m' }
    );
  }

  async function sendOtp({
    rawPhone,
    countryCode = '+84',
    purpose = 'register',
    userId = null,
    ip = 'unknown'
  }) {
    if (!['register', 'update_phone'].includes(purpose)) {
      throw httpError('Mục đích xác minh không hợp lệ.', 400);
    }
    if (purpose === 'update_phone' && !userId) {
      throw httpError('Vui lòng đăng nhập để cập nhật số điện thoại.', 401);
    }

    const norm = normalizePhoneToE164(rawPhone, countryCode);
    if (!norm.ok) throw httpError(norm.error, 400);
    const phoneE164 = norm.phone;

    if (!ipLimiter.allow(`ip:${ip}`)) {
      throw httpError('Bạn đã yêu cầu OTP quá nhiều lần. Vui lòng thử lại sau.', 429);
    }
    if (!phoneLimiter.allow(`phone:${phoneE164}`)) {
      throw httpError('Số điện thoại này đã vượt giới hạn gửi OTP. Vui lòng thử lại sau 1 giờ.', 429);
    }

    // Prevent another account from claiming an already-used phone number
    const existingOwner = await findOwnerByPhone(phoneE164);
    if (existingOwner && existingOwner.id !== userId) {
      if (purpose === 'update_phone') {
        throw httpError('Số điện thoại này đã được liên kết với một tài khoản khác.', 409);
      }
      // Generic message for registration to reduce phone enumeration signal
      throw httpError('Không thể gửi mã xác minh cho số điện thoại này. Hãy thử đăng nhập hoặc dùng số khác.', 409);
    }

    // Check resend cooldown against the most recent PENDING session
    const { data: latest } = await db
      .from('phone_verification_sessions')
      .select('*')
      .eq('phone_number', phoneE164)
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
      // Expire previous pending session
      await db
        .from('phone_verification_sessions')
        .update({ status: 'EXPIRED' })
        .eq('id', latest.id);
    }

    // Dispatch SMS via Twilio Verify (or dev mock outside production)
    const dispatch = await provider.sendSmsOtp(phoneE164);

    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();

    const { data: session, error: insertErr } = await db
      .from('phone_verification_sessions')
      .insert({
        phone_number: phoneE164,
        purpose,
        user_id: purpose === 'update_phone' ? userId : null,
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
      throw httpError('Không thể tạo phiên xác minh OTP.', 500);
    }

    return {
      session_id: session.id,
      phone_masked: maskPhoneNumber(phoneE164),
      expires_at: session.expires_at,
      resend_after: RESEND_COOLDOWN_SECONDS,
      mock_mode: dispatch.provider === 'dev_mock'
    };
  }

  async function resendOtp({
    sessionId,
    rawPhone,
    countryCode = '+84',
    purpose = 'register',
    userId = null,
    ip = 'unknown'
  }) {
    if (!isValidUuid(sessionId)) {
      return sendOtp({ rawPhone, countryCode, purpose, userId, ip });
    }

    const { data: session, error } = await db
      .from('phone_verification_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (error || !session) {
      throw httpError('Phiên xác minh không tồn tại. Vui lòng gửi lại OTP.', 404);
    }
    if (session.purpose === 'update_phone' && session.user_id !== userId) {
      throw httpError('Bạn không có quyền truy cập phiên xác minh này.', 403);
    }
    if (session.status !== 'PENDING') {
      throw httpError('Phiên xác minh đã kết thúc. Vui lòng gửi yêu cầu OTP mới.', 400);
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
    if (!phoneLimiter.allow(`phone:${session.phone_number}`)) {
      throw httpError('Số điện thoại này đã vượt giới hạn gửi OTP. Vui lòng thử lại sau 1 giờ.', 429);
    }

    const dispatch = await provider.sendSmsOtp(session.phone_number);
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();

    await db
      .from('phone_verification_sessions')
      .update({
        resend_count: session.resend_count + 1,
        attempts: 0,
        last_sent_at: nowIso,
        expires_at: expiresAt
      })
      .eq('id', session.id);

    return {
      session_id: session.id,
      phone_masked: maskPhoneNumber(session.phone_number),
      expires_at: expiresAt,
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
      .from('phone_verification_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (error || !session) {
      throw httpError('Phiên xác minh không tồn tại hoặc đã hết hạn.', 404);
    }
    if (session.purpose === 'update_phone') {
      if (!userId) throw httpError('Vui lòng đăng nhập để xác minh số điện thoại.', 401);
      if (session.user_id !== userId) {
        throw httpError('Bạn không có quyền xác minh phiên này.', 403);
      }
    }
    if (session.status === 'LOCKED') {
      throw httpError('Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã OTP mới.', 429);
    }
    if (session.status === 'CONSUMED' || session.status === 'VERIFIED') {
      throw httpError('Mã OTP này đã được sử dụng.', 400);
    }
    if (session.status === 'EXPIRED' || new Date(session.expires_at).getTime() <= Date.now()) {
      await db
        .from('phone_verification_sessions')
        .update({ status: 'EXPIRED' })
        .eq('id', session.id);
      throw httpError('Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.', 400);
    }
    if (session.attempts >= session.max_attempts) {
      await db
        .from('phone_verification_sessions')
        .update({ status: 'LOCKED' })
        .eq('id', session.id);
      throw httpError('Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã OTP mới.', 429);
    }

    const check = await provider.checkSmsOtp(session.phone_number, otpCode);
    if (check.expired) {
      await db
        .from('phone_verification_sessions')
        .update({ status: 'EXPIRED' })
        .eq('id', session.id);
      throw httpError('Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.', 400);
    }

    if (!check.ok) {
      const nextAttempts = session.attempts + 1;
      const locked = nextAttempts >= session.max_attempts;
      await db
        .from('phone_verification_sessions')
        .update({
          attempts: nextAttempts,
          status: locked ? 'LOCKED' : 'PENDING'
        })
        .eq('id', session.id);

      const remaining = Math.max(0, session.max_attempts - nextAttempts);
      throw httpError(
        locked
          ? 'Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã OTP mới.'
          : `Mã OTP chưa chính xác. Bạn còn ${remaining} lần thử.`,
        locked ? 429 : 400,
        { remaining_attempts: remaining, locked }
      );
    }

    const verifiedAt = new Date().toISOString();

    if (session.purpose === 'update_phone') {
      // Double-check uniqueness right before updating the verified phone number
      const existingOwner = await findOwnerByPhone(session.phone_number);
      if (existingOwner && existingOwner.id !== userId) {
        throw httpError('Số điện thoại này đã được liên kết với tài khoản khác.', 409);
      }

      // Only NOW overwrite the user's verified phone number
      const { error: updateErr } = await db
        .from('users')
        .update({
          phone_number: session.phone_number,
          phone_verified: true,
          phone_verified_at: verifiedAt
        })
        .eq('id', userId);
      if (updateErr) {
        throw httpError('Không thể cập nhật số điện thoại đã xác minh.', 500);
      }

      await db
        .from('profiles')
        .upsert(
          { user_id: userId, phone: session.phone_number },
          { onConflict: 'user_id' }
        );

      await db
        .from('phone_verification_sessions')
        .update({ status: 'CONSUMED' })
        .eq('id', session.id);

      return {
        verified: true,
        phone_number_masked: maskPhoneNumber(session.phone_number),
        phone_verified_at: verifiedAt
      };
    }

    // Registration flow: mark session VERIFIED and issue signed short-lived proof token
    await db
      .from('phone_verification_sessions')
      .update({ status: 'VERIFIED' })
      .eq('id', session.id);

    return {
      verified: true,
      phone_number_masked: maskPhoneNumber(session.phone_number),
      verification_token: signVerificationProof({
        phoneE164: session.phone_number,
        sessionId: session.id
      })
    };
  }

  /**
   * Validates and atomically consumes a registration phone verification proof JWT.
   */
  async function consumeRegistrationProof(verificationToken) {
    if (!verificationToken || typeof verificationToken !== 'string') {
      throw httpError('Vui lòng xác minh số điện thoại bằng mã OTP trước khi đăng ký.', 400);
    }

    let payload;
    try {
      payload = jwt.verify(verificationToken, jwtSecret);
    } catch {
      throw httpError('Xác minh số điện thoại đã hết hạn. Vui lòng gửi lại OTP.', 400);
    }

    if (payload?.purpose !== 'phone_verified' || !payload?.phone_number || !payload?.session_id) {
      throw httpError('Mã xác minh số điện thoại không hợp lệ.', 400);
    }

    const { data: session, error } = await db
      .from('phone_verification_sessions')
      .select('*')
      .eq('id', payload.session_id)
      .maybeSingle();

    if (error || !session || session.purpose !== 'register') {
      throw httpError('Phiên xác minh số điện thoại không hợp lệ.', 400);
    }
    if (session.status !== 'VERIFIED') {
      throw httpError('Phiên xác minh số điện thoại đã được sử dụng hoặc hết hạn.', 400);
    }
    if (session.phone_number !== payload.phone_number) {
      throw httpError('Số điện thoại không khớp với phiên xác minh.', 400);
    }

    const existingOwner = await findOwnerByPhone(session.phone_number);
    if (existingOwner) {
      throw httpError('Số điện thoại này đã được đăng ký tài khoản.', 409);
    }

    await db
      .from('phone_verification_sessions')
      .update({ status: 'CONSUMED' })
      .eq('id', session.id);

    return {
      phoneNumber: session.phone_number,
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
