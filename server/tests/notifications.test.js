import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createAndEmitNotification,
  deleteNotification,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from '../src/notifications/notificationService.js';

const USER_1 = '11111111-1111-4111-8111-111111111111';
const USER_2 = '22222222-2222-4222-8222-222222222222';

function createNotifMockDb() {
  const rows = [];

  function query() {
    const filters = [];
    let orderSpec = null;
    let rangeSpec = null;
    let action = 'select';
    let payload = null;
    let headOnly = false;

    const exec = () => {
      const matched = rows.filter(r => filters.every(fn => fn(r)));

      if (action === 'insert') {
        if (
          payload.dedupe_key &&
          rows.some(r => r.user_id === payload.user_id && r.dedupe_key === payload.dedupe_key)
        ) {
          return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
        const saved = {
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          ...payload
        };
        rows.push(saved);
        return { data: [saved], error: null };
      }

      if (action === 'update') {
        for (const r of matched) Object.assign(r, payload);
        return { data: matched, error: null };
      }

      if (action === 'delete') {
        const ids = new Set(matched.map(r => r.id));
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (ids.has(rows[i].id)) rows.splice(i, 1);
        }
        return { data: matched, error: null };
      }

      let out = [...matched];
      if (orderSpec) {
        out.sort((a, b) => {
          const va = a[orderSpec.col] || '';
          const vb = b[orderSpec.col] || '';
          return orderSpec.asc ? (va < vb ? -1 : 1) : va > vb ? -1 : 1;
        });
      }
      const total = out.length;
      if (rangeSpec) out = out.slice(rangeSpec.from, rangeSpec.to + 1);
      return { data: headOnly ? null : out, count: total, error: null };
    };

    const q = {
      select: (_cols, opts) => {
        if (opts?.head) headOnly = true;
        return q;
      },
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
      delete: () => {
        action = 'delete';
        return q;
      },
      eq: (col, val) => {
        filters.push(r => r[col] === val);
        return q;
      },
      order: (col, opts = {}) => {
        orderSpec = { col, asc: opts.ascending !== false };
        return q;
      },
      range: (from, to) => {
        rangeSpec = { from, to };
        return q;
      },
      async maybeSingle() {
        const res = exec();
        return { data: res.data?.[0] || null, error: res.error };
      },
      async single() {
        const res = exec();
        return { data: res.data?.[0] || null, error: res.error };
      },
      then(resolve, reject) {
        return Promise.resolve(exec()).then(resolve, reject);
      }
    };
    return q;
  }

  return { rows, from: () => query() };
}

test('notification center: self-skip, deduplication, realtime emit, offline persistence, filtering, pagination & delete auth', async () => {
  const db = createNotifMockDb();
  const emitted = [];
  const mockIo = {
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        }
      };
    }
  };

  // 1. Actor self-notification is skipped
  const selfNotif = await createAndEmitNotification(db, mockIo, {
    userId: USER_1,
    actorId: USER_1,
    type: 'message_new',
    title: 'Self test'
  });
  assert.equal(selfNotif, null);
  assert.equal(db.rows.length, 0);

  // 2. Deduplication prevents duplicate notifications
  const n1 = await createAndEmitNotification(db, mockIo, {
    userId: USER_1,
    actorId: USER_2,
    type: 'message_new',
    title: 'Tin nhắn mới',
    content: 'Phòng còn không?',
    referenceType: 'conversation',
    dedupeKey: 'msg:1'
  });
  const n1Dup = await createAndEmitNotification(db, mockIo, {
    userId: USER_1,
    actorId: USER_2,
    type: 'message_new',
    title: 'Tin nhắn mới',
    content: 'Phòng còn không?',
    referenceType: 'conversation',
    dedupeKey: 'msg:1'
  });
  assert.equal(n1.id, n1Dup.id);
  assert.equal(db.rows.length, 1);
  assert.ok(emitted.some(e => e.room === `user:${USER_1}` && e.event === 'notification:new'));
  assert.ok(emitted.some(e => e.room === `user:${USER_1}` && e.event === 'notification:unread_count' && e.payload.unread_count === 1));

  // 3. Offline notification persists without io
  await createAndEmitNotification(db, null, {
    userId: USER_1,
    type: 'appointment_confirmed',
    title: 'Lịch hẹn đã xác nhận',
    content: 'Chủ trọ đã xác nhận',
    referenceType: 'appointment'
  });
  await createAndEmitNotification(db, null, {
    userId: USER_1,
    type: 'listing_approved',
    title: 'Tin đăng đã duyệt',
    content: 'Tin đăng đã hiển thị',
    referenceType: 'listing'
  });

  // 4. Filter by category & pagination
  assert.equal(await getUnreadNotificationCount(db, USER_1), 3);
  const msgOnly = await listNotifications(db, USER_1, { category: 'message', page: 1, limit: 10 });
  assert.equal(msgOnly.total, 1);
  const apptOnly = await listNotifications(db, USER_1, { category: 'appointment', page: 1, limit: 10 });
  assert.equal(apptOnly.total, 1);
  const page1 = await listNotifications(db, USER_1, { category: 'all', page: 1, limit: 2 });
  assert.equal(page1.notifications.length, 2);
  assert.equal(page1.pages, 2);

  // 5. Mark single read & authorization on delete
  await markNotificationRead(db, n1.id, USER_1, mockIo);
  assert.equal(await getUnreadNotificationCount(db, USER_1), 2);

  // USER_2 cannot delete USER_1's notification
  await assert.rejects(
    () => deleteNotification(db, n1.id, USER_2, mockIo),
    err => err.status === 403
  );

  // USER_1 deletes own notification
  await deleteNotification(db, n1.id, USER_1, mockIo);
  assert.equal(db.rows.length, 2);

  // Mark all read clears unread count and emits realtime update
  await markAllNotificationsRead(db, USER_1, mockIo);
  assert.equal(await getUnreadNotificationCount(db, USER_1), 0);
  assert.ok(emitted.some(e => e.event === 'notification:unread_count' && e.payload.unread_count === 0));
});
