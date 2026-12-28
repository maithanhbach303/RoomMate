import { maskPhoneNumber } from './phoneUtils.js';

function getTwilioConfig() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const verifyServiceSid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim() || '';
  const isProd = process.env.NODE_ENV === 'production';
  const explicitMock = process.env.OTP_DEV_MOCK === 'true';
  const hasCreds = Boolean(accountSid && authToken && verifyServiceSid);

  return {
    accountSid,
    authToken,
    verifyServiceSid,
    isProd,
    hasCreds,
    mockMode: !isProd && (explicitMock || !hasCreds)
  };
}

export function getOtpProviderStatus() {
  const cfg = getTwilioConfig();
  return {
    provider: cfg.mockMode ? 'dev_mock' : 'twilio',
    configured: cfg.hasCreds || cfg.mockMode,
    mock_mode: cfg.mockMode
  };
}

/**
 * Creates a Twilio Verify SMS OTP provider.
 * - Never exposes credentials or raw OTP codes in logs or error messages.
 * - Strictly refuses mock mode in production (`NODE_ENV === 'production'`).
 */
export function createTwilioVerifyProvider({ fetchImpl = fetch } = {}) {
  return {
    isMockMode() {
      return getTwilioConfig().mockMode;
    },

    async sendSmsOtp(phoneE164) {
      const cfg = getTwilioConfig();

      if (cfg.mockMode) {
        console.log(`[DEV SMS MOCK] Verification OTP dispatched for ${maskPhoneNumber(phoneE164)}`);
        return { ok: true, provider: 'dev_mock', status: 'pending' };
      }

      if (!cfg.hasCreds) {
        throw Object.assign(
          new Error('Dịch vụ xác minh SMS chưa được cấu hình trên máy chủ.'),
          { status: 503 }
        );
      }

      const authHeader = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
      const url = `https://verify.twilio.com/v2/Services/${encodeURIComponent(cfg.verifyServiceSid)}/Verifications`;
      const body = new URLSearchParams({ To: phoneE164, Channel: 'sms' });

      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: body.toString()
        });
      } catch {
        throw Object.assign(
          new Error('Không thể kết nối nhà cung cấp SMS. Vui lòng thử lại sau.'),
          { status: 502 }
        );
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const code = errData?.code;
        if (code === 60200 || code === 60205) {
          throw Object.assign(new Error('Số điện thoại không thể nhận tin nhắn SMS.'), {
            status: 400
          });
        }
        if (code === 60203 || res.status === 429) {
          throw Object.assign(
            new Error('Bạn đã yêu cầu mã OTP quá nhiều lần. Vui lòng thử lại sau.'),
            { status: 429 }
          );
        }
        throw Object.assign(
          new Error('Không thể gửi mã OTP lúc này. Vui lòng thử lại sau.'),
          { status: 502 }
        );
      }

      return { ok: true, provider: 'twilio', status: 'pending' };
    },

    async checkSmsOtp(phoneE164, otpCode) {
      const cfg = getTwilioConfig();

      if (cfg.mockMode) {
        // Explicit dev test code only — NEVER accepts arbitrary OTP values!
        const devCode = (process.env.OTP_DEV_CODE?.trim() || '123456');
        const approved = otpCode === devCode;
        return {
          ok: approved,
          status: approved ? 'approved' : 'pending',
          provider: 'dev_mock'
        };
      }

      if (!cfg.hasCreds) {
        throw Object.assign(
          new Error('Dịch vụ xác minh SMS chưa được cấu hình trên máy chủ.'),
          { status: 503 }
        );
      }

      const authHeader = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
      const url = `https://verify.twilio.com/v2/Services/${encodeURIComponent(cfg.verifyServiceSid)}/VerificationCheck`;
      const body = new URLSearchParams({ To: phoneE164, Code: otpCode });

      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: body.toString()
        });
      } catch {
        throw Object.assign(
          new Error('Không thể kết nối nhà cung cấp SMS. Vui lòng thử lại sau.'),
          { status: 502 }
        );
      }

      if (res.status === 404) {
        return { ok: false, expired: true, status: 'expired', provider: 'twilio' };
      }

      if (!res.ok) {
        if (res.status === 429) {
          throw Object.assign(
            new Error('Bạn đã thử xác minh quá nhiều lần. Vui lòng yêu cầu mã mới.'),
            { status: 429 }
          );
        }
        throw Object.assign(
          new Error('Không thể xác minh mã OTP lúc này. Vui lòng thử lại sau.'),
          { status: 502 }
        );
      }

      const data = await res.json().catch(() => ({}));
      return {
        ok: data?.status === 'approved',
        status: data?.status || 'pending',
        provider: 'twilio'
      };
    }
  };
}
