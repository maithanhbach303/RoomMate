import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildOtpEmailHtml,
  buildOtpEmailText,
  createEmailMailer,
  getEmailOtpStatus,
  maskEmail
} from '../src/auth/emailMailer.js';
import {
  OTP_TTL_MINUTES,
  createEmailOtpService,
  generateOtpCode,
  hashOtp,
  normalizeEmail,
  verifyOtpHash
} from '../src/auth/emailOtpService.js';

const JWT_SECRET = 'test-roommate-email-otp-secret-at-least-32-chars';
const USER_1 = '11111111-1111-4111-8111-111111111111';
const USER_2 = '22222222-2222-4222-8222-222222222222';

function createEmailMockDb(initialUsers = []) {
  const users = [...initialUsers];
  const sessions = [];

  function storeFor(table) {
    if (table === 'users') return users;
    if (table === 'email_verification_sessions') return sessions;
    return [];
  }

  function query(table) {
    const filters = [];
    let orderSpec = [];
    let limitN = null;
    let action = 'select';
    let payload = null;

    const exec = () => {
      const store = storeFor(table);
      const matched = store.filter(row => filters.every(fn => fn(row)));

      if (action === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map(item => {
          const row = {
            id: item.id || crypto.randomUUID(),
            created_at: new Date().toISOString(),
            ...item
          };
          store.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      if (action === 'update') {
        for (const r of matched) Object.assign(r, payload);
        return { data: matched, error: null };
      }

      let out = [...matched];
      for (const { col, asc } of orderSpec) {
        out.sort((a, b) => {
          const va = a[col] || '';
          const vb = b[col] || '';
          return asc ? (va < vb ? -1 : 1) : va > vb ? -1 : 1;
        });
      }
      if (limitN !== null) out = out.slice(0, limitN);
      return { data: out, error: null };
    };

    const q = {
      select: () => q,
      insert: val => {
        action = 'insert';
        payload = val;
        return q;
      },
      update: val => {
        action = 'update';
        payload = val;
        return q;
      },
      eq: (col, val) => {
        filters.push(r => String(r[col]) === String(val));
        return q;
      },
      order: (col, opts = {}) => {
        orderSpec.push({ col, asc: opts.ascending !== false });
        return q;
      },
      limit: n => {
        limitN = n;
        return q;
      },
      async maybeSingle() {
        const { data, error } = exec();
        return { data: data[0] || null, error };
      },
      async single() {
        const { data, error } = exec();
        return { data: data[0] || null, error: data[0] ? error : { message: 'Not found' } };
      },
      then(resolve, reject) {
        return Promise.resolve(exec()).then(resolve, reject);
      }
    };
    return q;
  }

  return { users, sessions, from: table => query(table) };
}

test('normalizeEmail, OTP generation, salted HMAC hashing, and HTML template work cleanly', () => {
  assert.deepEqual(normalizeEmail('  User@Example.COM '), { ok: true, email: 'user@example.com' });
  assert.equal(normalizeEmail('not-an-email').ok, false);
  assert.equal(normalizeEmail('').ok, false);

  assert.equal(maskEmail('nguyen@gmail.com'), 'ng***@gmail.com');

  const otp = generateOtpCode();
  assert.match(otp, /^\d{6}$/);

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashOtp(otp, salt, JWT_SECRET);
  assert.notEqual(hash, otp);
  assert.equal(verifyOtpHash(otp, salt, hash, JWT_SECRET), true);
  assert.equal(verifyOtpHash('000000', salt, hash, JWT_SECRET), otp === '000000');

  const html = buildOtpEmailHtml({ otpCode: '482910', purpose: 'register', expiresMinutes: OTP_TTL_MINUTES });
  assert.ok(html.includes('482910'));
  assert.ok(html.includes('5 phút'));
  assert.ok(html.includes('room'));

  const text = buildOtpEmailText({ otpCode: '482910', purpose: 'verify_email', expiresMinutes: OTP_TTL_MINUTES });
  assert.ok(text.includes('482910'));
});

test('emailMailer uses Gmail SMTP, forbids mock mode in production, and sanitizes delivery errors', async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevUser = process.env.EMAIL_USER;
  const prevPass = process.env.EMAIL_APP_PASSWORD;
  const prevFrom = process.env.EMAIL_FROM;
  const prevMock = process.env.OTP_DEV_MOCK;

  try {
    process.env.NODE_ENV = 'production';
    process.env.OTP_DEV_MOCK = 'true';
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_APP_PASSWORD;

    assert.equal(getEmailOtpStatus().mock_mode, false);
    const unconfigured = createEmailMailer();
    await assert.rejects(
      () => unconfigured.sendOtpEmail({ to: 'a@example.com', otpCode: '123456' }),
      err => err.status === 503
    );

    process.env.EMAIL_USER = 'roommate.test@gmail.com';
    process.env.EMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
    process.env.EMAIL_FROM = 'RoomMate <roommate.test@gmail.com>';

    let sentMail = null;
    const mailer = createEmailMailer({
      transportFactory: opts => {
        assert.equal(opts.host, 'smtp.gmail.com');
        assert.equal(opts.port, 465);
        assert.equal(opts.secure, true);
        return {
          async sendMail(msg) {
            sentMail = msg;
            return { messageId: 'mock-id' };
          }
        };
      }
    });

    const res = await mailer.sendOtpEmail({ to: 'user@example.com', otpCode: '654321' });
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'gmail_smtp');
    assert.equal(sentMail.to, 'user@example.com');
    assert.equal(sentMail.from, 'RoomMate <roommate.test@gmail.com>');
    assert.ok(sentMail.html.includes('654321'));

    // SMTP failure must not leak credentials or raw error
    const failingMailer = createEmailMailer({
      transportFactory: () => ({
        async sendMail() {
          throw new Error('AUTH FAILED password=abcd efgh ijkl mnop');
        }
      })
    });
    await assert.rejects(
      () => failingMailer.sendOtpEmail({ to: 'user@example.com', otpCode: '654321' }),
      err => err.status === 502 && !err.message.includes('abcd efgh')
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevUser !== undefined) process.env.EMAIL_USER = prevUser;
    else delete process.env.EMAIL_USER;
    if (prevPass !== undefined) process.env.EMAIL_APP_PASSWORD = prevPass;
    else delete process.env.EMAIL_APP_PASSWORD;
    if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
    else delete process.env.EMAIL_FROM;
    if (prevMock !== undefined) process.env.OTP_DEV_MOCK = prevMock;
    else delete process.env.OTP_DEV_MOCK;
  }
});

test('emailOtpService: full registration flow, hashed storage, expiry, cooldown, max attempts, duplicate, and existing account verification', async () => {
  const db = createEmailMockDb([
    { id: USER_1, name: 'Existing Unverified', email: 'unverified@example.com', email_verified: false },
    { id: USER_2, name: 'Existing Verified', email: 'taken@example.com', email_verified: true }
  ]);

  const dispatched = [];
  const mockMailer = {
    isMockMode: () => false,
    async sendOtpEmail({ to, otpCode, purpose }) {
      dispatched.push({ to, otpCode, purpose });
      return { ok: true, provider: 'gmail_smtp' };
    }
  };

  const otpService = createEmailOtpService({ db, mailer: mockMailer, jwtSecret: JWT_SECRET });

  // 1. Duplicate registration email rejected
  await assert.rejects(
    () => otpService.sendOtp({ rawEmail: 'taken@example.com', purpose: 'register', ip: '1.1.1.1' }),
    err => err.status === 409
  );

  // 2. Send registration OTP & ensure plaintext OTP is NOT stored in DB
  const sent = await otpService.sendOtp({
    rawEmail: 'newuser@example.com',
    purpose: 'register',
    ip: '1.1.1.1'
  });
  const realCode = dispatched[dispatched.length - 1].otpCode;
  const storedSession = db.sessions.find(s => s.id === sent.session_id);
  assert.notEqual(storedSession.otp_hash, realCode);
  assert.ok(storedSession.otp_salt);
  assert.equal(sent.expires_in_seconds, 300); // 5 minutes

  // 3. Resend cooldown enforced
  await assert.rejects(
    () => otpService.resendOtp({ sessionId: sent.session_id, ip: '1.1.1.1' }),
    err => err.status === 429 && err.retry_after > 0
  );

  // 4. Incorrect OTP decrements attempts
  const wrongCode = realCode === '000000' ? '111111' : '000000';
  await assert.rejects(
    () => otpService.verifyOtp({ sessionId: sent.session_id, code: wrongCode }),
    err => err.status === 400 && err.remaining_attempts === 4
  );

  // 5. Correct OTP succeeds & single-use proof token prevents reuse/replay
  const verified = await otpService.verifyOtp({ sessionId: sent.session_id, code: realCode });
  assert.equal(verified.verified, true);
  assert.ok(verified.verification_token);

  // Re-verifying the same OTP fails
  await assert.rejects(
    () => otpService.verifyOtp({ sessionId: sent.session_id, code: realCode }),
    err => err.status === 400
  );

  const consumed = await otpService.consumeRegistrationProof(
    verified.verification_token,
    'newuser@example.com'
  );
  assert.equal(consumed.email, 'newuser@example.com');

  // Replaying proof token fails
  await assert.rejects(
    () => otpService.consumeRegistrationProof(verified.verification_token, 'newuser@example.com'),
    err => err.status === 400
  );

  // 6. Expired OTP (> 5 minutes) rejected
  const expSent = await otpService.sendOtp({
    rawEmail: 'expired@example.com',
    purpose: 'register',
    ip: '1.1.1.2'
  });
  const expCode = dispatched[dispatched.length - 1].otpCode;
  db.sessions.find(s => s.id === expSent.session_id).expires_at = new Date(
    Date.now() - 1000
  ).toISOString();
  await assert.rejects(
    () => otpService.verifyOtp({ sessionId: expSent.session_id, code: expCode }),
    err => err.status === 400
  );

  // 7. Max 5 attempts locks session
  const lockSent = await otpService.sendOtp({
    rawEmail: 'lock@example.com',
    purpose: 'register',
    ip: '1.1.1.3'
  });
  const lockWrong = dispatched[dispatched.length - 1].otpCode === '999999' ? '888888' : '999999';
  for (let i = 0; i < 4; i += 1) {
    await assert.rejects(
      () => otpService.verifyOtp({ sessionId: lockSent.session_id, code: lockWrong }),
      err => err.status === 400
    );
  }
  await assert.rejects(
    () => otpService.verifyOtp({ sessionId: lockSent.session_id, code: lockWrong }),
    err => err.status === 429 && err.locked === true
  );

  // 8. Existing unverified account verification flow (uses DB email, blocks other users)
  await assert.rejects(
    () => otpService.sendOtp({ purpose: 'verify_email', userId: null }),
    err => err.status === 401
  );
  const existingSent = await otpService.sendOtp({
    purpose: 'verify_email',
    userId: USER_1,
    ip: '1.1.1.4'
  });
  const existingCode = dispatched[dispatched.length - 1].otpCode;

  // USER_2 cannot verify USER_1's session
  await assert.rejects(
    () => otpService.verifyOtp({ sessionId: existingSent.session_id, code: existingCode, userId: USER_2 }),
    err => err.status === 403
  );

  const existingVerified = await otpService.verifyOtp({
    sessionId: existingSent.session_id,
    code: existingCode,
    userId: USER_1
  });
  assert.equal(existingVerified.email_verified, true);
  assert.equal(db.users[0].email_verified, true);
});

test('security check: no email credentials or Twilio secrets exist in client/src', () => {
  const clientSrc = path.resolve(import.meta.dirname, '../../client/src');
  const walk = dir =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  for (const file of walk(clientSrc)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /EMAIL_APP_PASSWORD|EMAIL_USER|TWILIO_ACCOUNT_SID|TWILIO_AUTH_TOKEN|TWILIO_VERIFY_SERVICE_SID/i.test(
        content
      ),
      false,
      `Found forbidden secret reference in ${file}`
    );
  }
});
