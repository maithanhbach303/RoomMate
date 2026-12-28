import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { maskPhoneNumber, normalizePhoneToE164 } from '../src/auth/phoneUtils.js';
import { createTwilioVerifyProvider, getOtpProviderStatus } from '../src/auth/twilioVerify.js';
import { createOtpService } from '../src/auth/otpService.js';

const JWT_SECRET = 'test-roommate-otp-secret-key-at-least-32-chars';
const USER_1 = '11111111-1111-4111-8111-111111111111';
const USER_2 = '22222222-2222-4222-8222-222222222222';

function createOtpMockDb(initialUsers = []) {
  const users = [...initialUsers];
  const profiles = [];
  const sessions = [];

  function storeFor(table) {
    if (table === 'users') return users;
    if (table === 'profiles') return profiles;
    if (table === 'phone_verification_sessions') return sessions;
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

      if (action === 'upsert') {
        const existing = store.find(r => r.user_id === payload.user_id);
        if (existing) Object.assign(existing, payload);
        else store.push({ ...payload });
        return { data: [payload], error: null };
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
      upsert: val => {
        action = 'upsert';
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

  return { users, profiles, sessions, from: table => query(table) };
}

test('normalizePhoneToE164 and maskPhoneNumber handle Vietnamese and invalid numbers', () => {
  assert.deepEqual(normalizePhoneToE164('0901234567'), { ok: true, phone: '+84901234567' });
  assert.deepEqual(normalizePhoneToE164('090 123-4567'), { ok: true, phone: '+84901234567' });
  assert.deepEqual(normalizePhoneToE164('+84912345678'), { ok: true, phone: '+84912345678' });
  assert.deepEqual(normalizePhoneToE164('84987654321'), { ok: true, phone: '+84987654321' });
  assert.deepEqual(normalizePhoneToE164('0084356789012'), { ok: true, phone: '+84356789012' });
  assert.deepEqual(normalizePhoneToE164('0701234567'), { ok: true, phone: '+84701234567' });

  // Invalid VN formats
  assert.equal(normalizePhoneToE164('0123456789').ok, false); // invalid mobile prefix 01
  assert.equal(normalizePhoneToE164('090123').ok, false); // too short
  assert.equal(normalizePhoneToE164('abc1234567').ok, false);
  assert.equal(normalizePhoneToE164('').ok, false);

  // Masking hides sensitive middle digits
  assert.equal(maskPhoneNumber('+84901234567'), '+84 ••• ••4 567');
});

test('Twilio Verify provider sends/checks OTP, maps errors, and forbids mock mode in production', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSid = process.env.TWILIO_ACCOUNT_SID;
  const prevToken = process.env.TWILIO_AUTH_TOKEN;
  const prevService = process.env.TWILIO_VERIFY_SERVICE_SID;
  const prevMock = process.env.OTP_DEV_MOCK;

  try {
    // Production MUST refuse mock mode even if creds missing or OTP_DEV_MOCK=true
    process.env.NODE_ENV = 'production';
    process.env.OTP_DEV_MOCK = 'true';
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_VERIFY_SERVICE_SID;

    assert.equal(getOtpProviderStatus().mock_mode, false);
    const prodProvider = createTwilioVerifyProvider();
    await assert.rejects(
      () => prodProvider.sendSmsOtp('+84901234567'),
      err => err.status === 503
    );

    // Configured Twilio mocked calls
    process.env.TWILIO_ACCOUNT_SID = 'ACtest123';
    process.env.TWILIO_AUTH_TOKEN = 'secret-token';
    process.env.TWILIO_VERIFY_SERVICE_SID = 'VAtest456';

    const provider = createTwilioVerifyProvider({
      fetchImpl: async (url, opts) => {
        assert.match(url, /^https:\/\/verify\.twilio\.com\/v2\/Services\/VAtest456\//);
        assert.ok(opts.headers.Authorization.startsWith('Basic '));
        if (url.endsWith('/Verifications')) {
          return new Response(JSON.stringify({ status: 'pending' }), { status: 201 });
        }
        if (url.endsWith('/VerificationCheck')) {
          const params = new URLSearchParams(opts.body);
          return new Response(
            JSON.stringify({ status: params.get('Code') === '654321' ? 'approved' : 'pending' }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }
    });

    assert.equal((await provider.sendSmsOtp('+84901234567')).ok, true);
    assert.equal((await provider.checkSmsOtp('+84901234567', '654321')).ok, true);
    assert.equal((await provider.checkSmsOtp('+84901234567', '000000')).ok, false);

    // Error mapping (429 rate limit) without exposing provider secrets
    const errProvider = createTwilioVerifyProvider({
      fetchImpl: async () =>
        new Response(JSON.stringify({ code: 60203, message: 'sensitive raw detail' }), {
          status: 429
        })
    });
    await assert.rejects(
      () => errProvider.sendSmsOtp('+84901234567'),
      err => err.status === 429 && !err.message.includes('sensitive raw detail')
    );

    // Expired (404)
    const expProvider = createTwilioVerifyProvider({
      fetchImpl: async () => new Response('{}', { status: 404 })
    });
    assert.equal((await expProvider.checkSmsOtp('+84901234567', '111111')).expired, true);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSid !== undefined) process.env.TWILIO_ACCOUNT_SID = prevSid;
    else delete process.env.TWILIO_ACCOUNT_SID;
    if (prevToken !== undefined) process.env.TWILIO_AUTH_TOKEN = prevToken;
    else delete process.env.TWILIO_AUTH_TOKEN;
    if (prevService !== undefined) process.env.TWILIO_VERIFY_SERVICE_SID = prevService;
    else delete process.env.TWILIO_VERIFY_SERVICE_SID;
    if (prevMock !== undefined) process.env.OTP_DEV_MOCK = prevMock;
    else delete process.env.OTP_DEV_MOCK;
  }
});

test('otpService: registration flow, replay block, cooldown, max attempts, expiration, duplicate, and safe phone change', async () => {
  const db = createOtpMockDb([
    {
      id: USER_1,
      name: 'Existing User',
      phone_number: '+84900000001',
      phone_verified: true,
      phone_verified_at: '2026-01-01T00:00:00.000Z'
    },
    {
      id: USER_2,
      name: 'Other User',
      phone_number: '+84900000002',
      phone_verified: true,
      phone_verified_at: '2026-01-01T00:00:00.000Z'
    }
  ]);

  const mockProvider = {
    async sendSmsOtp() {
      return { ok: true, provider: 'twilio', status: 'pending' };
    },
    async checkSmsOtp(_phone, code) {
      return { ok: code === '246810', status: code === '246810' ? 'approved' : 'pending' };
    }
  };

  const otp = createOtpService({ db, provider: mockProvider, jwtSecret: JWT_SECRET });

  // 1. Send OTP for registration
  const sent = await otp.sendOtp({
    rawPhone: '0901112233',
    purpose: 'register',
    ip: '127.0.0.1'
  });
  assert.ok(sent.session_id);
  assert.equal(sent.phone_masked, '+84 ••• ••2 233');

  // 2. Resend cooldown enforced
  await assert.rejects(
    () => otp.resendOtp({ sessionId: sent.session_id, ip: '127.0.0.1' }),
    err => err.status === 429 && err.retry_after > 0
  );

  // 3. Incorrect OTP reduces attempts
  await assert.rejects(
    () => otp.verifyOtp({ sessionId: sent.session_id, code: '000000' }),
    err => err.status === 400 && err.remaining_attempts === 4
  );

  // 4. Correct OTP succeeds & issues registration proof (single-use)
  const verified = await otp.verifyOtp({ sessionId: sent.session_id, code: '246810' });
  assert.equal(verified.verified, true);
  assert.ok(verified.verification_token);

  const consumed = await otp.consumeRegistrationProof(verified.verification_token);
  assert.equal(consumed.phoneNumber, '+84901112233');

  // Replay must fail!
  await assert.rejects(
    () => otp.consumeRegistrationProof(verified.verification_token),
    err => err.status === 400
  );

  // 5. Max verification attempts locks session
  const lockSession = await otp.sendOtp({
    rawPhone: '0905556677',
    purpose: 'register',
    ip: '127.0.0.2'
  });
  for (let i = 0; i < 4; i += 1) {
    await assert.rejects(
      () => otp.verifyOtp({ sessionId: lockSession.session_id, code: '999999' }),
      err => err.status === 400
    );
  }
  await assert.rejects(
    () => otp.verifyOtp({ sessionId: lockSession.session_id, code: '999999' }),
    err => err.status === 429 && err.locked === true
  );

  // 6. Expired OTP rejected
  const expSession = await otp.sendOtp({
    rawPhone: '0907778899',
    purpose: 'register',
    ip: '127.0.0.3'
  });
  db.sessions.find(s => s.id === expSession.session_id).expires_at = new Date(
    Date.now() - 5000
  ).toISOString();
  await assert.rejects(
    () => otp.verifyOtp({ sessionId: expSession.session_id, code: '246810' }),
    err => err.status === 400
  );

  // 7. Unauthorized update_phone without userId rejected
  await assert.rejects(
    () => otp.sendOtp({ rawPhone: '0903334455', purpose: 'update_phone', userId: null }),
    err => err.status === 401
  );

  // 8. Duplicate phone already owned by USER_2 rejected
  await assert.rejects(
    () => otp.sendOtp({ rawPhone: '+84900000002', purpose: 'update_phone', userId: USER_1 }),
    err => err.status === 409
  );

  // 9. Safe phone change for USER_1: wrong OTP keeps old verified phone untouched!
  const changeSent = await otp.sendOtp({
    rawPhone: '0903334455',
    purpose: 'update_phone',
    userId: USER_1,
    ip: '127.0.0.4'
  });
  await assert.rejects(
    () => otp.verifyOtp({ sessionId: changeSent.session_id, code: '111111', userId: USER_1 }),
    err => err.status === 400
  );
  assert.equal(db.users[0].phone_number, '+84900000001'); // still intact!
  assert.equal(db.users[0].phone_verified, true);

  // Wrong user cannot verify USER_1's session
  await assert.rejects(
    () => otp.verifyOtp({ sessionId: changeSent.session_id, code: '246810', userId: USER_2 }),
    err => err.status === 403
  );

  // Correct OTP updates USER_1's verified phone number
  const changeVerified = await otp.verifyOtp({
    sessionId: changeSent.session_id,
    code: '246810',
    userId: USER_1
  });
  assert.equal(changeVerified.verified, true);
  assert.equal(db.users[0].phone_number, '+84903334455');
  assert.equal(db.users[0].phone_verified, true);
});

test('security check: no Twilio credentials exist in client/src', () => {
  const clientSrc = path.resolve(import.meta.dirname, '../../client/src');
  const walk = dir =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  for (const file of walk(clientSrc)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /TWILIO_ACCOUNT_SID|TWILIO_AUTH_TOKEN|TWILIO_VERIFY_SERVICE_SID/i.test(content),
      false,
      `Found forbidden Twilio secret reference in ${file}`
    );
  }
});
