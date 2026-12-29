import nodemailer from 'nodemailer';

function getEmailConfig() {
  const user = process.env.EMAIL_USER?.trim() || '';
  const pass = process.env.EMAIL_APP_PASSWORD?.trim() || '';
  const from = process.env.EMAIL_FROM?.trim() || (user ? `RoomMate <${user}>` : '');
  const isProd = process.env.NODE_ENV === 'production';
  const explicitMock = process.env.OTP_DEV_MOCK === 'true';
  const hasCreds = Boolean(user && pass);

  return {
    user,
    pass,
    from,
    isProd,
    hasCreds,
    mockMode: !isProd && (explicitMock || !hasCreds)
  };
}

export function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return '';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || ''}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

export function getEmailOtpStatus() {
  const cfg = getEmailConfig();
  return {
    provider: cfg.mockMode ? 'dev_mock' : 'gmail_smtp',
    configured: cfg.hasCreds || cfg.mockMode,
    mock_mode: cfg.mockMode
  };
}

export function buildOtpEmailHtml({ otpCode, purpose = 'register', expiresMinutes = 5 }) {
  const heading =
    purpose === 'verify_email'
      ? 'Xác minh địa chỉ email tài khoản RoomMate'
      : 'Mã xác minh đăng ký RoomMate';
  const intro =
    purpose === 'verify_email'
      ? 'Bạn vừa yêu cầu xác minh email cho tài khoản RoomMate của mình. Vui lòng nhập mã OTP bên dưới để hoàn tất.'
      : 'Chào mừng bạn đến với RoomMate! Vui lòng nhập mã OTP bên dưới để xác minh email và hoàn tất đăng ký tài khoản.';

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${heading}</title>
</head>
<body style="margin:0;padding:0;background:#f7f8f6;font-family:Inter,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:20px;border:1px solid #e2e8f0;overflow:hidden;">
          <tr>
            <td style="background:#102d22;padding:24px 32px;text-align:left;">
              <span style="font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.02em;">room<span style="color:#4ade80;">mate.</span></span>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 12px;font-size:20px;font-weight:800;color:#0f172a;">${heading}</h1>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#475569;">${intro}</p>

              <div style="background:#effcf5;border:1px solid #bbf7d0;border-radius:16px;padding:20px;text-align:center;margin-bottom:24px;">
                <p style="margin:0 0 8px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#16834a;">Mã xác minh (OTP)</p>
                <p style="margin:0;font-size:34px;font-weight:900;letter-spacing:0.28em;color:#11683c;font-family:monospace;">${otpCode}</p>
              </div>

              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#475569;">
                Mã có hiệu lực trong <strong>${expiresMinutes} phút</strong>. Nếu mã hết hạn hoặc bạn không nhận được email, hãy quay lại trang RoomMate và bấm <strong>Gửi lại mã OTP</strong> sau 60 giây.
              </p>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;">
                Vì lý do bảo mật, tuyệt đối không chia sẻ mã này cho bất kỳ ai. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;text-align:center;">
              © ${new Date().getFullYear()} RoomMate — Tìm phòng trọ & bạn ở ghép.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildOtpEmailText({ otpCode, purpose = 'register', expiresMinutes = 5 }) {
  const title =
    purpose === 'verify_email'
      ? 'Xác minh email tài khoản RoomMate'
      : 'Mã xác minh đăng ký RoomMate';
  return `${title}\n\nMã OTP của bạn là: ${otpCode}\n\nMã có hiệu lực trong ${expiresMinutes} phút.\nNếu mã hết hạn, hãy quay lại RoomMate và chọn "Gửi lại mã OTP" sau 60 giây.\nKhông chia sẻ mã này cho bất kỳ ai.`;
}

/**
 * Creates a Gmail SMTP mailer via Nodemailer.
 * - Never exposes EMAIL_USER / EMAIL_APP_PASSWORD to clients or error responses.
 * - Strictly refuses mock mode when NODE_ENV === 'production'.
 */
export function createEmailMailer({ transportFactory = nodemailer.createTransport } = {}) {
  let cachedTransport = null;
  let cachedKey = '';

  function getTransport(cfg) {
    const key = `${cfg.user}:${cfg.pass.length}`;
    if (!cachedTransport || cachedKey !== key) {
      cachedTransport = transportFactory({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
          user: cfg.user,
          pass: cfg.pass
        }
      });
      cachedKey = key;
    }
    return cachedTransport;
  }

  return {
    isMockMode() {
      return getEmailConfig().mockMode;
    },

    async sendOtpEmail({ to, otpCode, purpose = 'register', expiresMinutes = 5 }) {
      const cfg = getEmailConfig();

      if (cfg.mockMode) {
        console.log(`[DEV EMAIL MOCK] OTP dispatched to ${maskEmail(to)} (purpose: ${purpose})`);
        return { ok: true, provider: 'dev_mock' };
      }

      if (!cfg.hasCreds) {
        throw Object.assign(
          new Error('Dịch vụ gửi email OTP chưa được cấu hình trên máy chủ.'),
          { status: 503 }
        );
      }

      const subject =
        purpose === 'verify_email'
          ? 'RoomMate — Xác minh địa chỉ email của bạn'
          : 'RoomMate — Mã xác minh đăng ký tài khoản';

      try {
        const transporter = getTransport(cfg);
        await transporter.sendMail({
          from: cfg.from,
          to,
          subject,
          text: buildOtpEmailText({ otpCode, purpose, expiresMinutes }),
          html: buildOtpEmailHtml({ otpCode, purpose, expiresMinutes })
        });
        return { ok: true, provider: 'gmail_smtp' };
      } catch {
        throw Object.assign(
          new Error('Không thể gửi email xác minh lúc này. Vui lòng thử lại sau.'),
          { status: 502 }
        );
      }
    }
  };
}
