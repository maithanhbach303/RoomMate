import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createAppointmentService } from '../src/appointments/appointmentService.js';
import { createAndEmitNotification, listNotifications, markNotificationRead } from '../src/notifications/notificationService.js';

const LANDLORD = '11111111-1111-4111-8111-111111111111';
const TENANT_1 = '22222222-2222-4222-8222-222222222222';
const TENANT_2 = '33333333-3333-4333-8333-333333333333';
const STRANGER = '44444444-4444-4444-8444-444444444444';
const LISTING_ACTIVE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LISTING_HIDDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const LISTING_RENTED = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function createApptMockDb() {
  const users = [
    { id: LANDLORD, name: 'Chủ trọ A', email: 'landlord@example.com' },
    { id: TENANT_1, name: 'Người thuê 1', email: 't1@example.com' },
    { id: TENANT_2, name: 'Người thuê 2', email: 't2@example.com' },
    { id: STRANGER, name: 'Người lạ', email: 's@example.com' }
  ];
  const listings = [
    { id: LISTING_ACTIVE, title: 'Phòng đẹp Bình Thạnh', landlord_id: LANDLORD, user_id: LANDLORD, status: 'ACTIVE', price: 3500000, district: 'Bình Thạnh', province: 'TP.HCM', images: [] },
    { id: LISTING_HIDDEN, title: 'Phòng đã ẩn', landlord_id: LANDLORD, user_id: LANDLORD, status: 'HIDDEN', price: 2500000, district: 'Quận 1', province: 'TP.HCM', images: [] },
    { id: LISTING_RENTED, title: 'Phòng đã cho thuê', landlord_id: LANDLORD, user_id: LANDLORD, status: 'RENTED', price: 2800000, district: 'Gò Vấp', province: 'TP.HCM', images: [] }
  ];
  const appointments = [];
  const notifications = [];

  function store(table) {
    if (table === 'users') return users;
    if (table === 'listings') return listings;
    if (table === 'viewing_appointments') return appointments;
    if (table === 'notifications') return notifications;
    return [];
  }

  function query(table) {
    const filters = [];
    let orderSpec = null;
    let limitN = null;
    let rangeSpec = null;
    let action = 'select';
    let payload = null;
    let headOnly = false;

    const exec = () => {
      const s = store(table);
      const matched = s.filter(row => filters.every(fn => fn(row)));

      if (action === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map(item => {
          const row = {
            id: item.id || crypto.randomUUID(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item
          };
          s.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      if (action === 'update') {
        // Simulate Postgres partial unique index for confirmed (listing_id, scheduled_at)
        if (table === 'viewing_appointments' && payload.status === 'confirmed') {
          for (const row of matched) {
            const slot = payload.scheduled_at || row.scheduled_at;
            const conflict = s.some(
              other =>
                other.id !== row.id &&
                other.listing_id === row.listing_id &&
                other.scheduled_at === slot &&
                other.status === 'confirmed'
            );
            if (conflict) {
              return { data: null, error: { code: '23505', message: 'duplicate key value' } };
            }
          }
        }
        for (const r of matched) Object.assign(r, payload);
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
      else if (limitN !== null) out = out.slice(0, limitN);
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
      eq: (col, val) => {
        filters.push(r => String(r[col]) === String(val));
        return q;
      },
      neq: (col, val) => {
        filters.push(r => String(r[col]) !== String(val));
        return q;
      },
      in: (col, vals) => {
        const set = new Set(vals.map(String));
        filters.push(r => set.has(String(r[col])));
        return q;
      },
      gte: (col, val) => {
        filters.push(r => String(r[col]) >= String(val));
        return q;
      },
      lte: (col, val) => {
        filters.push(r => String(r[col]) <= String(val));
        return q;
      },
      order: (col, opts = {}) => {
        orderSpec = { col, asc: opts.ascending !== false };
        return q;
      },
      limit: n => {
        limitN = n;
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
        return {
          data: res.data?.[0] || null,
          error: res.error || (res.data?.[0] ? null : { message: 'Not found' })
        };
      },
      then(resolve, reject) {
        return Promise.resolve(exec()).then(resolve, reject);
      }
    };
    return q;
  }

  return { appointments, notifications, from: table => query(table) };
}

test('appointments: validation rules (own room, hidden/rented, past time) and pending creation', async () => {
  const db = createApptMockDb();
  const svc = createAppointmentService();
  const future1 = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  // Cannot book own listing
  await assert.rejects(
    () => svc.createAppointment(db, { tenantId: LANDLORD, listingId: LISTING_ACTIVE, scheduledAt: future1 }),
    err => err.status === 400
  );

  // Cannot book hidden or rented listing
  await assert.rejects(
    () => svc.createAppointment(db, { tenantId: TENANT_1, listingId: LISTING_HIDDEN, scheduledAt: future1 }),
    err => err.status === 400
  );
  await assert.rejects(
    () => svc.createAppointment(db, { tenantId: TENANT_1, listingId: LISTING_RENTED, scheduledAt: future1 }),
    err => err.status === 400
  );

  // Cannot book in the past
  await assert.rejects(
    () => svc.createAppointment(db, { tenantId: TENANT_1, listingId: LISTING_ACTIVE, scheduledAt: past }),
    err => err.status === 400
  );

  // Booking succeeds as pending (never auto-confirmed) and ignores spoofed landlordId
  const a1 = await svc.createAppointment(db, {
    tenantId: TENANT_1,
    listingId: LISTING_ACTIVE,
    scheduledAt: future1,
    message: 'Em muốn xem phòng chiều mai'
  });
  assert.equal(a1.status, 'pending');
  assert.equal(a1.landlord_id, LANDLORD);

  // Duplicate exact request by same tenant rejected
  await assert.rejects(
    () => svc.createAppointment(db, { tenantId: TENANT_1, listingId: LISTING_ACTIVE, scheduledAt: future1 }),
    err => err.status === 409
  );
});

test('appointments: multiple pending allowed, single confirmed conflict prevented, reschedule/cancel/complete & auth checks', async () => {
  const db = createApptMockDb();
  const svc = createAppointmentService();
  const slot = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const newSlot = new Date(Date.now() + 96 * 60 * 60 * 1000).toISOString();

  // Two tenants can both submit pending requests for the exact same time slot
  const a1 = await svc.createAppointment(db, { tenantId: TENANT_1, listingId: LISTING_ACTIVE, scheduledAt: slot });
  const a2 = await svc.createAppointment(db, { tenantId: TENANT_2, listingId: LISTING_ACTIVE, scheduledAt: slot });
  assert.equal(a1.status, 'pending');
  assert.equal(a2.status, 'pending');

  // Stranger cannot view, confirm, or cancel
  await assert.rejects(() => svc.getAppointmentById(db, a1.id, STRANGER), err => err.status === 403);
  await assert.rejects(() => svc.confirmAppointment(db, { appointmentId: a1.id, landlordId: STRANGER }), err => err.status === 403);
  await assert.rejects(() => svc.cancelAppointment(db, { appointmentId: a1.id, tenantId: TENANT_2 }), err => err.status === 403);

  // Landlord confirms TENANT_1 -> succeeds
  const confirmed = await svc.confirmAppointment(db, { appointmentId: a1.id, landlordId: LANDLORD });
  assert.equal(confirmed.status, 'confirmed');

  // Landlord tries to confirm TENANT_2 for same conflicting slot -> 409 Conflict
  await assert.rejects(
    () => svc.confirmAppointment(db, { appointmentId: a2.id, landlordId: LANDLORD }),
    err => err.status === 409 && err.code === 'APPOINTMENT_CONFLICT'
  );

  // Landlord proposes reschedule for TENANT_2
  const proposed = await svc.proposeReschedule(db, {
    appointmentId: a2.id,
    landlordId: LANDLORD,
    proposedAt: newSlot,
    landlordNote: 'Chuyển sang hôm sau nhé'
  });
  assert.equal(proposed.status, 'reschedule_proposed');
  assert.equal(proposed.proposed_at, newSlot);

  // TENANT_2 accepts reschedule -> confirmed at newSlot
  const accepted = await svc.acceptReschedule(db, { appointmentId: a2.id, tenantId: TENANT_2 });
  assert.equal(accepted.status, 'confirmed');
  assert.equal(accepted.scheduled_at, newSlot);

  // Landlord marks a1 completed
  const completed = await svc.completeAppointment(db, { appointmentId: a1.id, landlordId: LANDLORD });
  assert.equal(completed.status, 'completed');

  // Tenant cancels a2
  const cancelled = await svc.cancelAppointment(db, {
    appointmentId: a2.id,
    tenantId: TENANT_2,
    cancellationReason: 'Bận đột xuất'
  });
  assert.equal(cancelled.status, 'cancelled');

  // Reject requires reason
  const slot3 = new Date(Date.now() + 120 * 60 * 60 * 1000).toISOString();
  const a3 = await svc.createAppointment(db, { tenantId: TENANT_1, listingId: LISTING_ACTIVE, scheduledAt: slot3 });
  await assert.rejects(
    () => svc.rejectAppointment(db, { appointmentId: a3.id, landlordId: LANDLORD, rejectionReason: '' }),
    err => err.status === 400
  );
  const rejected = await svc.rejectAppointment(db, {
    appointmentId: a3.id,
    landlordId: LANDLORD,
    rejectionReason: 'Phòng đang sửa chữa'
  });
  assert.equal(rejected.status, 'rejected');
});

test('notifications: persists to database and emits realtime Socket.IO event', async () => {
  const db = createApptMockDb();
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

  const notif = await createAndEmitNotification(db, mockIo, {
    userId: LANDLORD,
    type: 'appointment_created',
    title: 'Yêu cầu xem phòng mới',
    body: 'Có lịch hẹn mới',
    data: { role: 'landlord' }
  });

  assert.ok(notif.id);
  assert.equal(db.notifications.length, 1);
  assert.equal(emitted.length, 2);
  assert.equal(emitted[0].room, `user:${LANDLORD}`);
  assert.equal(emitted[0].event, 'notification:new');
  assert.equal(emitted[1].event, 'notification:unread_count');
  assert.equal(emitted[1].payload.unread_count, 1);

  const list = await listNotifications(db, LANDLORD);
  assert.equal(list.unread_count, 1);
  await markNotificationRead(db, notif.id, LANDLORD);
  const after = await listNotifications(db, LANDLORD);
  assert.equal(after.unread_count, 0);
});
