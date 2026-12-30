import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MATCHING_WEIGHTS,
  calculateMatchScore,
  passesMandatoryConstraints
} from '../src/roommate/matchingAlgorithm.js';
import { createRoommateService } from '../src/roommate/roommateService.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const LISTING_1 = '33333333-3333-4333-8333-333333333333';

test('matching weights sum to 100', () => {
  const sum = Object.values(DEFAULT_MATCHING_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(sum, 100);
});

test('calculateMatchScore returns high score for compatible profiles', () => {
  const a = {
    preferred_city: 'TP. Hồ Chí Minh',
    preferred_district: 'Bình Thạnh',
    budget_min: 2500000,
    budget_max: 4000000,
    move_in_date: '2026-12-15',
    preferred_roommates: 2,
    lifestyle_preferences: {
      schedule: 'day',
      sleep_habit: 'early',
      cleanliness: 'very_clean',
      smoking: 'no',
      pets: 'no',
      cooking: 'sometimes'
    },
    matching_preferences: {}
  };
  const b = { ...a, move_in_date: '2026-12-18' };
  const result = calculateMatchScore(a, b);
  assert.equal(result.passedMandatory, true);
  assert.ok(result.score >= 90, `Expected >= 90, got ${result.score}`);
  assert.ok(result.reasons.length > 0);
});

test('passesMandatoryConstraints rejects smoker when require_no_smoking is true', () => {
  const a = {
    preferred_city: 'TP. Hồ Chí Minh',
    budget_min: 2000000,
    budget_max: 3500000,
    lifestyle_preferences: { smoking: 'no', pets: 'no' },
    matching_preferences: { require_no_smoking: true }
  };
  const b = {
    preferred_city: 'TP. Hồ Chí Minh',
    budget_min: 2500000,
    budget_max: 4000000,
    lifestyle_preferences: { smoking: 'yes', pets: 'no' },
    matching_preferences: {}
  };
  assert.equal(passesMandatoryConstraints(a, b), false);
});

test('passesMandatoryConstraints rejects non-overlapping budget when required', () => {
  const a = {
    preferred_city: 'TP. Hồ Chí Minh',
    budget_min: 1000000,
    budget_max: 2000000,
    lifestyle_preferences: {},
    matching_preferences: { require_budget_overlap: true }
  };
  const b = {
    preferred_city: 'TP. Hồ Chí Minh',
    budget_min: 4000000,
    budget_max: 6000000,
    lifestyle_preferences: {},
    matching_preferences: {}
  };
  assert.equal(passesMandatoryConstraints(a, b), false);
});

function createMockDb(seed = {}) {
  const tables = {
    users: [...(seed.users || [])],
    listings: [...(seed.listings || [])],
    roommate_profiles: [...(seed.roommate_profiles || [])],
    roommate_requests: [...(seed.roommate_requests || [])],
    roommate_connections: [...(seed.roommate_connections || [])],
    roommate_groups: [...(seed.roommate_groups || [])],
    roommate_group_members: [...(seed.roommate_group_members || [])],
    roommate_group_favorites: [...(seed.roommate_group_favorites || [])]
  };

  function makeQuery(table) {
    let rows = () => tables[table] || [];
    const filters = [];
    let pendingOp = null;
    let opPayload = null;

    const applyFilters = data => data.filter(row => filters.every(fn => fn(row)));

    const api = {
      select() {
        if (!pendingOp) pendingOp = 'select';
        return api;
      },
      insert(payload) {
        pendingOp = 'insert';
        opPayload = Array.isArray(payload) ? payload : [payload];
        return api;
      },
      update(payload) {
        pendingOp = 'update';
        opPayload = payload;
        return api;
      },
      upsert(payload) {
        pendingOp = 'upsert';
        opPayload = payload;
        return api;
      },
      delete() {
        pendingOp = 'delete';
        return api;
      },
      eq(col, val) {
        filters.push(r => r[col] === val);
        return api;
      },
      neq(col, val) {
        filters.push(r => r[col] !== val);
        return api;
      },
      in(col, vals) {
        filters.push(r => vals.includes(r[col]));
        return api;
      },
      ilike(col, pat) {
        const needle = String(pat).replace(/%/g, '').toLowerCase();
        filters.push(r => String(r[col] || '').toLowerCase().includes(needle));
        return api;
      },
      or(expr) {
        if (expr.includes('and(')) {
          filters.push(r => {
            const parts = expr.split('),and(').map(p => p.replace(/^and\(/, '').replace(/\)$/, ''));
            return parts.some(part =>
              part.split(',').every(cond => {
                const [col, , val] = cond.split('.');
                return String(r[col]) === val;
              })
            );
          });
        } else {
          const conds = expr.split(',');
          filters.push(r =>
            conds.some(cond => {
              const [col, op, val] = cond.split('.');
              if (op === 'eq') return String(r[col]) === val;
              return true;
            })
          );
        }
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      async maybeSingle() {
        const res = await exec();
        return { data: Array.isArray(res.data) ? res.data[0] || null : res.data || null, error: res.error };
      },
      async single() {
        const res = await exec();
        return { data: Array.isArray(res.data) ? res.data[0] || null : res.data || null, error: res.error };
      },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      }
    };

    async function exec() {
      if (pendingOp === 'insert') {
        const created = opPayload.map((p, idx) => ({
          id: p.id || `00000000-0000-4000-8000-${String(Date.now() + idx).slice(-12)}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...p
        }));
        tables[table].push(...created);
        return { data: created, error: null };
      }
      if (pendingOp === 'update') {
        const targets = applyFilters(rows());
        for (const t of targets) Object.assign(t, opPayload);
        return { data: targets, error: null };
      }
      if (pendingOp === 'upsert') {
        const row = {
          id: `00000000-0000-4000-8000-${String(Date.now()).slice(-12)}`,
          created_at: new Date().toISOString(),
          ...opPayload
        };
        tables[table].push(row);
        return { data: [row], error: null };
      }
      if (pendingOp === 'delete') {
        const removeSet = new Set(applyFilters(rows()));
        tables[table] = tables[table].filter(r => !removeSet.has(r));
        return { data: [], error: null };
      }
      return { data: applyFilters(rows()), error: null };
    }

    return api;
  }

  return { from: table => makeQuery(table), tables };
}

test('roommateService enforces Mode B listing ownership and hides private fields', async () => {
  const db = createMockDb({
    users: [
      { id: USER_A, name: 'An', email: 'an@secret.test', phone: '0901234567' },
      { id: USER_B, name: 'Bình', email: 'binh@secret.test', phone: '0909876543' }
    ],
    listings: [{ id: LISTING_1, landlord_id: USER_B, user_id: USER_B, title: 'Phòng của Bình', status: 'ACTIVE' }]
  });
  const svc = createRoommateService();

  // User A cannot link User B's listing
  await assert.rejects(
    () =>
      svc.createOrUpsertProfile(db, USER_A, {
        title: 'Tìm bạn',
        search_mode: 'has_room',
        listing_id: LISTING_1,
        budget_min: 1000000,
        budget_max: 2000000
      }),
    err => err.status === 403
  );

  // User A creates profile with hidden age
  const created = await svc.createOrUpsertProfile(db, USER_A, {
    title: 'Tìm bạn khu Bình Thạnh',
    age: 24,
    show_age: false,
    preferred_city: 'TP. Hồ Chí Minh',
    preferred_district: 'Bình Thạnh',
    budget_min: 2000000,
    budget_max: 3500000
  });
  assert.equal(created.age, 24); // owner sees own age

  // Public viewer does NOT see age, email, or phone
  const detail = await svc.getProfileById(db, created.id, USER_B);
  assert.equal(detail.profile.age, null);
  assert.equal(detail.profile.email, undefined);
  assert.equal(detail.profile.phone, undefined);
});

test('roommateService blocks self-request and duplicate pending request', async () => {
  const db = createMockDb({
    users: [
      { id: USER_A, name: 'An' },
      { id: USER_B, name: 'Bình' }
    ]
  });
  const svc = createRoommateService();

  await assert.rejects(
    () => svc.sendRequest(db, { senderId: USER_A, receiverId: USER_A }),
    err => err.status === 400
  );

  const first = await svc.sendRequest(db, {
    senderId: USER_A,
    receiverId: USER_B,
    message: 'Chào Bình!'
  });
  assert.equal(first.request.status, 'pending');

  await assert.rejects(
    () => svc.sendRequest(db, { senderId: USER_A, receiverId: USER_B }),
    err => err.status === 409
  );
});

test('roommateService prevents non-members from viewing private group details', async () => {
  const db = createMockDb({
    users: [
      { id: USER_A, name: 'An' },
      { id: USER_B, name: 'Bình' }
    ]
  });
  const svc = createRoommateService();

  const { group } = await svc.createGroup(db, USER_A, {
    name: 'Nhóm của An',
    total_budget: 6000000,
    preferred_city: 'TP. Hồ Chí Minh',
    target_occupants: 2
  });

  await assert.rejects(
    () => svc.getGroupDetail(db, group.id, USER_B),
    err => err.status === 403
  );
});
