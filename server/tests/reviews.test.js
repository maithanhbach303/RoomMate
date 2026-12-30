import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { computeReviewStats, createReviewService } from '../src/reviews/reviewService.js';

const LANDLORD = '11111111-1111-4111-8111-111111111111';
const TENANT_ELIGIBLE = '22222222-2222-4222-8222-222222222222';
const TENANT_INELIGIBLE = '33333333-3333-4333-8333-333333333333';
const TENANT_2 = '44444444-4444-4444-8444-444444444444';
const LISTING_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createReviewMockDb() {
  const users = [
    { id: LANDLORD, name: 'Chủ trọ A' },
    { id: TENANT_ELIGIBLE, name: 'An' },
    { id: TENANT_INELIGIBLE, name: 'Bình' },
    { id: TENANT_2, name: 'Cường' }
  ];
  const listings = [
    { id: LISTING_1, title: 'Phòng đẹp Q1', landlord_id: LANDLORD, user_id: LANDLORD, status: 'ACTIVE' }
  ];
  const viewing_appointments = [
    { id: 'appt-1', listing_id: LISTING_1, tenant_id: TENANT_ELIGIBLE, status: 'completed' },
    { id: 'appt-2', listing_id: LISTING_1, tenant_id: TENANT_2, status: 'completed' },
    { id: 'appt-3', listing_id: LISTING_1, tenant_id: TENANT_INELIGIBLE, status: 'pending' }
  ];
  const listing_reviews = [];
  const review_images = [];
  const review_replies = [];
  const review_reports = [];

  const map = {
    users,
    listings,
    viewing_appointments,
    listing_reviews,
    review_images,
    review_replies,
    review_reports
  };

  function query(table) {
    const filters = [];
    let orderSpec = null;
    let limitN = null;
    let action = 'select';
    let payload = null;

    const exec = () => {
      const store = map[table] || [];
      const matched = store.filter(r => filters.every(fn => fn(r)));

      if (action === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = [];
        for (const item of items) {
          if (
            table === 'listing_reviews' &&
            store.some(r => r.listing_id === item.listing_id && r.reviewer_id === item.reviewer_id)
          ) {
            return { data: null, error: { code: '23505', message: 'duplicate' } };
          }
          if (
            table === 'review_reports' &&
            store.some(r => r.review_id === item.review_id && r.reporter_id === item.reporter_id)
          ) {
            return { data: null, error: { code: '23505', message: 'duplicate' } };
          }
          const row = {
            id: crypto.randomUUID(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item
          };
          store.push(row);
          inserted.push(row);
        }
        return { data: inserted, error: null };
      }

      if (action === 'update') {
        for (const r of matched) Object.assign(r, payload);
        return { data: matched, error: null };
      }

      if (action === 'delete') {
        const ids = new Set(matched.map(r => r.id));
        for (let i = store.length - 1; i >= 0; i -= 1) {
          if (ids.has(store[i].id)) store.splice(i, 1);
        }
        return { data: matched, error: null };
      }

      let out = [...matched];
      if (orderSpec) {
        out.sort((a, b) => {
          const va = a[orderSpec.col] ?? '';
          const vb = b[orderSpec.col] ?? '';
          return orderSpec.asc ? (va < vb ? -1 : 1) : va > vb ? -1 : 1;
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
      delete: () => {
        action = 'delete';
        return q;
      },
      eq: (col, val) => {
        filters.push(r => String(r[col]) === String(val));
        return q;
      },
      in: (col, vals) => {
        const s = new Set(vals.map(String));
        filters.push(r => s.has(String(r[col])));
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

  return { ...map, from: table => query(table) };
}

test('computeReviewStats calculates average and star distribution ignoring hidden reviews', () => {
  const stats = computeReviewStats([
    { rating: 5, status: 'visible' },
    { rating: 4, status: 'visible' },
    { rating: 1, status: 'hidden' }
  ]);
  assert.equal(stats.total, 2);
  assert.equal(stats.average, 4.5);
  assert.equal(stats.distribution[5], 1);
  assert.equal(stats.distribution[4], 1);
  assert.equal(stats.distribution[1], 0);
});

test('reviews: eligibility, duplicate block, CRUD, images limit, replies, reports & authorization', async () => {
  const db = createReviewMockDb();
  const svc = createReviewService();

  // Landlord cannot review own listing
  await assert.rejects(
    () => svc.createReview(db, { listingId: LISTING_1, reviewerId: LANDLORD, rating: 5, content: 'Self' }),
    err => err.status === 403
  );

  // Tenant without completed appointment cannot review
  await assert.rejects(
    () => svc.createReview(db, { listingId: LISTING_1, reviewerId: TENANT_INELIGIBLE, rating: 4, content: 'Pending only' }),
    err => err.status === 403 && err.code === 'REVIEW_NOT_ELIGIBLE'
  );

  // More than 5 images rejected
  await assert.rejects(
    () =>
      svc.createReview(db, {
        listingId: LISTING_1,
        reviewerId: TENANT_ELIGIBLE,
        rating: 5,
        content: 'Too many photos',
        images: Array.from({ length: 6 }, (_, i) => `https://example.com/${i}.jpg`)
      }),
    err => err.status === 400
  );

  // Eligible tenant creates review with 2 images
  const created = await svc.createReview(db, {
    listingId: LISTING_1,
    reviewerId: TENANT_ELIGIBLE,
    rating: 5,
    content: 'Phòng sạch đẹp',
    images: ['https://example.com/a.jpg', 'https://example.com/b.jpg']
  });
  assert.equal(created.review.rating, 5);
  assert.equal(created.review.images.length, 2);

  // Duplicate review rejected
  await assert.rejects(
    () => svc.createReview(db, { listingId: LISTING_1, reviewerId: TENANT_ELIGIBLE, rating: 3, content: 'Dup' }),
    err => err.status === 409 && err.code === 'REVIEW_DUPLICATE'
  );

  // Non-author (even landlord) cannot edit or delete tenant's review
  await assert.rejects(
    () => svc.updateReview(db, { reviewId: created.review.id, reviewerId: LANDLORD, rating: 5 }),
    err => err.status === 403
  );
  await assert.rejects(
    () => svc.deleteReview(db, { reviewId: created.review.id, reviewerId: LANDLORD }),
    err => err.status === 403
  );

  // Author edits own review
  const edited = await svc.updateReview(db, {
    reviewId: created.review.id,
    reviewerId: TENANT_ELIGIBLE,
    rating: 4,
    content: 'Cập nhật: phòng ổn'
  });
  assert.equal(edited.rating, 4);

  // Only listing landlord can reply
  await assert.rejects(
    () => svc.createReply(db, { reviewId: created.review.id, landlordId: TENANT_2, content: 'Fake reply' }),
    err => err.status === 403
  );
  const replyRes = await svc.createReply(db, {
    reviewId: created.review.id,
    landlordId: LANDLORD,
    content: 'Cảm ơn bạn!'
  });
  assert.equal(replyRes.reply.content, 'Cảm ơn bạn!');

  // Landlord updates reply
  const editedReply = await svc.updateReply(db, {
    reviewId: created.review.id,
    landlordId: LANDLORD,
    content: 'Cảm ơn bạn đã ghé xem phòng!'
  });
  assert.equal(editedReply.content, 'Cảm ơn bạn đã ghé xem phòng!');

  // Report review (cannot self-report, cannot duplicate report)
  await assert.rejects(
    () => svc.reportReview(db, { reviewId: created.review.id, reporterId: TENANT_ELIGIBLE, reason: 'Spam' }),
    err => err.status === 400
  );
  await svc.reportReview(db, {
    reviewId: created.review.id,
    reporterId: LANDLORD,
    reason: 'Thông tin sai sự thật'
  });
  await assert.rejects(
    () =>
      svc.reportReview(db, {
        reviewId: created.review.id,
        reporterId: LANDLORD,
        reason: 'Spam'
      }),
    err => err.status === 409
  );

  // Second eligible tenant adds review -> verify average & distribution
  await svc.createReview(db, {
    listingId: LISTING_1,
    reviewerId: TENANT_2,
    rating: 2,
    content: 'Hơi ồn'
  });
  const listRes = await svc.listReviewsForListing(db, LISTING_1, { sort: 'highest' });
  assert.equal(listRes.stats.total, 2);
  assert.equal(listRes.stats.average, 3);
  assert.equal(listRes.reviews[0].rating, 4);

  // Landlord deletes reply; author deletes review -> stats update
  await svc.deleteReply(db, { reviewId: created.review.id, landlordId: LANDLORD });
  await svc.deleteReview(db, { reviewId: created.review.id, reviewerId: TENANT_ELIGIBLE });
  const afterDel = await svc.listReviewsForListing(db, LISTING_1);
  assert.equal(afterDel.stats.total, 1);
  assert.equal(afterDel.stats.average, 2);
});
