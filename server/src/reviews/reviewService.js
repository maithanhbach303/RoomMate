import { createRateLimiter } from '../chat/presence.js';
import { deleteFromCloudinary, isOwnedCloudinaryPublicId } from '../cloudinary.js';
import { cleanText, isValidImageUrl, isValidUuid } from '../listingHelpers.js';

export const MAX_REVIEW_IMAGES = 5;
export const REPORT_REASONS = [
  'Nội dung không phù hợp / xúc phạm',
  'Thông tin sai sự thật',
  'Spam hoặc quảng cáo',
  'Hình ảnh không liên quan',
  'Khác'
];

function httpError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function validateRating(rawRating) {
  const num = Number(rawRating);
  if (!Number.isInteger(num) || num < 1 || num > 5) {
    throw httpError('Điểm đánh giá phải là số nguyên từ 1 đến 5 sao.', 400);
  }
  return num;
}

function normalizeReviewImages(rawImages, ownerUserId) {
  if (rawImages === undefined || rawImages === null) return [];
  if (!Array.isArray(rawImages)) {
    throw httpError('Danh sách hình ảnh đánh giá không hợp lệ.', 400);
  }
  if (rawImages.length > MAX_REVIEW_IMAGES) {
    throw httpError(`Mỗi đánh giá chỉ được đính kèm tối đa ${MAX_REVIEW_IMAGES} hình ảnh.`, 400);
  }

  const normalized = [];
  const seen = new Set();
  for (const entry of rawImages) {
    const url = typeof entry === 'string' ? entry.trim() : String(entry?.url || entry?.image_url || '').trim();
    if (!url) continue;
    if (!isValidImageUrl(url)) {
      throw httpError('Đường dẫn hình ảnh đánh giá không hợp lệ.', 400);
    }
    if (seen.has(url)) continue;
    seen.add(url);

    const rawPublicId =
      typeof entry === 'object' && typeof entry?.public_id === 'string'
        ? entry.public_id.trim().slice(0, 250)
        : '';
    const safePublicId =
      rawPublicId && isOwnedCloudinaryPublicId(rawPublicId, ownerUserId) ? rawPublicId : null;

    normalized.push({ image_url: url, public_id: safePublicId });
  }
  return normalized;
}

export function computeReviewStats(visibleReviews = []) {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;

  for (const r of visibleReviews) {
    if (r.status === 'hidden') continue;
    const star = Number(r.rating);
    if (star >= 1 && star <= 5) {
      distribution[star] += 1;
      sum += star;
    }
  }

  const total = Object.values(distribution).reduce((a, b) => a + b, 0);
  const average = total > 0 ? Math.round((sum / total) * 10) / 10 : 0;

  return {
    total,
    average,
    distribution
  };
}

async function enrichReviews(db, rows = [], viewerId = null) {
  if (!rows.length) return [];

  const reviewIds = rows.map(r => r.id);
  const userIds = [...new Set(rows.map(r => r.reviewer_id).filter(Boolean))];

  const [{ data: images }, { data: replies }, { data: users }] = await Promise.all([
    db.from('review_images').select('id,review_id,image_url,public_id,created_at').in('review_id', reviewIds),
    db.from('review_replies').select('id,review_id,landlord_id,content,created_at,updated_at').in('review_id', reviewIds),
    userIds.length
      ? db.from('users').select('id,name').in('id', userIds)
      : Promise.resolve({ data: [] })
  ]);

  const landlordIds = [...new Set((replies || []).map(r => r.landlord_id).filter(Boolean))];
  const { data: landlords } = landlordIds.length
    ? await db.from('users').select('id,name').in('id', landlordIds)
    : { data: [] };

  const userNameMap = new Map((users || []).map(u => [u.id, u.name]));
  const landlordNameMap = new Map((landlords || []).map(u => [u.id, u.name]));
  const imagesByReview = new Map();
  for (const img of images || []) {
    if (!imagesByReview.has(img.review_id)) imagesByReview.set(img.review_id, []);
    imagesByReview.get(img.review_id).push(img);
  }
  const replyByReview = new Map();
  for (const rep of replies || []) {
    replyByReview.set(rep.review_id, {
      ...rep,
      landlord_name: landlordNameMap.get(rep.landlord_id) || 'Chủ trọ'
    });
  }

  return rows.map(row => {
    const isAuthor = Boolean(viewerId && row.reviewer_id === viewerId);
    const rawImgs = imagesByReview.get(row.id) || [];
    return {
      id: row.id,
      listing_id: row.listing_id,
      reviewer_id: row.reviewer_id,
      reviewer_name: userNameMap.get(row.reviewer_id) || 'Thành viên RoomMate',
      rating: Number(row.rating),
      content: row.content || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
      is_owner: isAuthor,
      images: rawImgs.map(img => ({
        id: img.id,
        url: img.image_url,
        ...(isAuthor && img.public_id ? { public_id: img.public_id } : {})
      })),
      reply: replyByReview.get(row.id) || null
    };
  });
}

export function createReviewService() {
  const reviewLimiter = createRateLimiter({ maxEvents: 10, windowMs: 15 * 60 * 1000 });
  const reportLimiter = createRateLimiter({ maxEvents: 10, windowMs: 15 * 60 * 1000 });

  async function checkReviewEligibility(db, listingId, userId) {
    if (!userId) return { can_review: false, reason: 'auth_required', has_reviewed: false };

    const { data: listing } = await db
      .from('listings')
      .select('id,landlord_id,user_id')
      .eq('id', listingId)
      .maybeSingle();

    if (!listing) return { can_review: false, reason: 'not_found', has_reviewed: false };
    const landlordId = listing.landlord_id || listing.user_id;
    if (landlordId === userId) {
      return { can_review: false, reason: 'own_listing', has_reviewed: false };
    }

    const [{ data: existingReview }, { data: completedAppt }] = await Promise.all([
      db
        .from('listing_reviews')
        .select('id')
        .eq('listing_id', listingId)
        .eq('reviewer_id', userId)
        .maybeSingle(),
      db
        .from('viewing_appointments')
        .select('id')
        .eq('listing_id', listingId)
        .eq('tenant_id', userId)
        .eq('status', 'completed')
        .limit(1)
        .maybeSingle()
    ]);

    const hasReviewed = Boolean(existingReview);
    const eligible = Boolean(completedAppt);

    return {
      can_review: eligible && !hasReviewed,
      has_reviewed: hasReviewed,
      my_review_id: existingReview?.id || null,
      reason: hasReviewed ? 'already_reviewed' : eligible ? 'ok' : 'no_completed_appointment'
    };
  }

  async function listReviewsForListing(db, listingId, { sort = 'newest', viewerId = null } = {}) {
    if (!isValidUuid(listingId)) {
      throw httpError('Mã phòng trọ không hợp lệ.', 400);
    }

    const sortMap = {
      newest: { col: 'created_at', ascending: false },
      oldest: { col: 'created_at', ascending: true },
      highest: { col: 'rating', ascending: false },
      lowest: { col: 'rating', ascending: true }
    };
    const sortSpec = sortMap[sort] || sortMap.newest;

    const { data: allRows, error } = await db
      .from('listing_reviews')
      .select('*')
      .eq('listing_id', listingId)
      .eq('status', 'visible')
      .order(sortSpec.col, { ascending: sortSpec.ascending });

    if (error) {
      throw httpError('Không thể tải danh sách đánh giá.', 500);
    }

    const rows = allRows || [];
    const stats = computeReviewStats(rows);
    const reviews = await enrichReviews(db, rows, viewerId);
    const eligibility = await checkReviewEligibility(db, listingId, viewerId);

    return {
      stats,
      reviews,
      eligibility
    };
  }

  async function createReview(db, { listingId, reviewerId, rating, content = '', images = [] }) {
    if (!isValidUuid(listingId)) {
      throw httpError('Mã phòng trọ không hợp lệ.', 400);
    }
    if (!reviewLimiter.allow(reviewerId)) {
      throw httpError('Bạn đã gửi đánh giá quá nhanh. Vui lòng thử lại sau.', 429);
    }

    const validRating = validateRating(rating);
    const cleanContent = cleanText(content, 2000);
    const normalizedImages = normalizeReviewImages(images, reviewerId);

    const { data: listing, error: listingErr } = await db
      .from('listings')
      .select('id,title,landlord_id,user_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listingErr) throw httpError('Không thể kiểm tra tin đăng.', 500);
    if (!listing) throw httpError('Tin đăng phòng trọ không tồn tại.', 404);

    const landlordId = listing.landlord_id || listing.user_id;
    if (landlordId === reviewerId) {
      throw httpError('Chủ trọ không thể tự đánh giá tin đăng của chính mình.', 403);
    }

    // Check duplicate review
    const { data: existing } = await db
      .from('listing_reviews')
      .select('id')
      .eq('listing_id', listingId)
      .eq('reviewer_id', reviewerId)
      .maybeSingle();

    if (existing) {
      throw httpError(
        'Bạn đã đánh giá phòng này rồi. Vui lòng chỉnh sửa đánh giá hiện có.',
        409,
        'REVIEW_DUPLICATE'
      );
    }

    // Must have a COMPLETED viewing appointment as verified proof
    const { data: completedAppt, error: apptErr } = await db
      .from('viewing_appointments')
      .select('id')
      .eq('listing_id', listingId)
      .eq('tenant_id', reviewerId)
      .eq('status', 'completed')
      .limit(1)
      .maybeSingle();

    if (apptErr) throw httpError('Không thể xác thực điều kiện đánh giá.', 500);
    if (!completedAppt) {
      throw httpError(
        'Bạn chỉ có thể đánh giá phòng sau khi hoàn thành lịch hẹn xem phòng.',
        403,
        'REVIEW_NOT_ELIGIBLE'
      );
    }

    const { data: created, error: insertErr } = await db
      .from('listing_reviews')
      .insert({
        listing_id: listingId,
        reviewer_id: reviewerId,
        rating: validRating,
        content: cleanContent,
        status: 'visible'
      })
      .select('*')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        throw httpError('Bạn đã đánh giá phòng này rồi.', 409, 'REVIEW_DUPLICATE');
      }
      throw httpError('Không thể lưu đánh giá.', 500);
    }

    if (normalizedImages.length > 0) {
      await db.from('review_images').insert(
        normalizedImages.map(img => ({
          review_id: created.id,
          image_url: img.image_url,
          public_id: img.public_id
        }))
      );
    }

    const [enriched] = await enrichReviews(db, [created], reviewerId);
    return {
      review: enriched,
      landlord_id: landlordId,
      listing_title: listing.title
    };
  }

  async function updateReview(db, { reviewId, reviewerId, rating, content, images }) {
    if (!isValidUuid(reviewId)) throw httpError('Mã đánh giá không hợp lệ.', 400);

    const { data: existing, error } = await db
      .from('listing_reviews')
      .select('*')
      .eq('id', reviewId)
      .maybeSingle();

    if (error) throw httpError('Không thể tải đánh giá.', 500);
    if (!existing) throw httpError('Không tìm thấy đánh giá.', 404);
    if (existing.reviewer_id !== reviewerId) {
      throw httpError('Bạn không có quyền chỉnh sửa đánh giá này.', 403);
    }

    const updates = {};
    if (rating !== undefined) updates.rating = validateRating(rating);
    if (content !== undefined) updates.content = cleanText(content, 2000);

    let updated = existing;
    if (Object.keys(updates).length > 0) {
      const { data: resRow, error: upErr } = await db
        .from('listing_reviews')
        .update(updates)
        .eq('id', reviewId)
        .select('*')
        .single();
      if (upErr) throw httpError('Không thể cập nhật đánh giá.', 500);
      updated = resRow;
    }

    if (images !== undefined) {
      const normalizedImages = normalizeReviewImages(images, reviewerId);
      const { data: oldImgs } = await db
        .from('review_images')
        .select('id,public_id')
        .eq('review_id', reviewId);

      const keepPublicIds = new Set(normalizedImages.map(i => i.public_id).filter(Boolean));
      const removedPublicIds = (oldImgs || [])
        .map(i => i.public_id)
        .filter(pid => pid && isOwnedCloudinaryPublicId(pid, reviewerId) && !keepPublicIds.has(pid));

      await db.from('review_images').delete().eq('review_id', reviewId);
      if (normalizedImages.length > 0) {
        await db.from('review_images').insert(
          normalizedImages.map(img => ({
            review_id: reviewId,
            image_url: img.image_url,
            public_id: img.public_id
          }))
        );
      }

      if (removedPublicIds.length > 0) {
        Promise.allSettled(removedPublicIds.map(pid => deleteFromCloudinary(pid))).catch(() => {});
      }
    }

    const [enriched] = await enrichReviews(db, [updated], reviewerId);
    return enriched;
  }

  async function deleteReview(db, { reviewId, reviewerId }) {
    if (!isValidUuid(reviewId)) throw httpError('Mã đánh giá không hợp lệ.', 400);

    const { data: existing, error } = await db
      .from('listing_reviews')
      .select('id,reviewer_id,listing_id')
      .eq('id', reviewId)
      .maybeSingle();

    if (error) throw httpError('Không thể tải đánh giá.', 500);
    if (!existing) throw httpError('Không tìm thấy đánh giá.', 404);
    if (existing.reviewer_id !== reviewerId) {
      throw httpError('Bạn không có quyền xóa đánh giá này.', 403);
    }

    const { data: oldImgs } = await db
      .from('review_images')
      .select('public_id')
      .eq('review_id', reviewId);

    const { error: delErr } = await db.from('listing_reviews').delete().eq('id', reviewId);
    if (delErr) throw httpError('Không thể xóa đánh giá.', 500);

    const publicIds = (oldImgs || [])
      .map(i => i.public_id)
      .filter(pid => pid && isOwnedCloudinaryPublicId(pid, reviewerId));
    if (publicIds.length > 0) {
      Promise.allSettled(publicIds.map(pid => deleteFromCloudinary(pid))).catch(() => {});
    }

    return { ok: true, listing_id: existing.listing_id };
  }

  async function createReply(db, { reviewId, landlordId, content }) {
    if (!isValidUuid(reviewId)) throw httpError('Mã đánh giá không hợp lệ.', 400);
    const text = cleanText(content, 1500);
    if (!text) throw httpError('Nội dung phản hồi không được để trống.', 400);

    const { data: review } = await db
      .from('listing_reviews')
      .select('id,listing_id,reviewer_id')
      .eq('id', reviewId)
      .maybeSingle();
    if (!review) throw httpError('Không tìm thấy đánh giá.', 404);

    const { data: listing } = await db
      .from('listings')
      .select('id,title,landlord_id,user_id')
      .eq('id', review.listing_id)
      .maybeSingle();
    const ownerId = listing?.landlord_id || listing?.user_id;
    if (!listing || ownerId !== landlordId) {
      throw httpError('Chỉ chủ trọ của tin đăng này mới được phản hồi đánh giá.', 403);
    }

    const { data: existingReply } = await db
      .from('review_replies')
      .select('id')
      .eq('review_id', reviewId)
      .maybeSingle();
    if (existingReply) {
      throw httpError('Đánh giá này đã có phản hồi. Hãy chỉnh sửa phản hồi hiện có.', 409);
    }

    const { data: created, error } = await db
      .from('review_replies')
      .insert({
        review_id: reviewId,
        landlord_id: landlordId,
        content: text
      })
      .select('*')
      .single();

    if (error) throw httpError('Không thể lưu phản hồi.', 500);

    const { data: landlordUser } = await db
      .from('users')
      .select('name')
      .eq('id', landlordId)
      .maybeSingle();

    return {
      reply: { ...created, landlord_name: landlordUser?.name || 'Chủ trọ' },
      reviewer_id: review.reviewer_id,
      listing_id: listing.id,
      listing_title: listing.title
    };
  }

  async function updateReply(db, { reviewId, landlordId, content }) {
    if (!isValidUuid(reviewId)) throw httpError('Mã đánh giá không hợp lệ.', 400);
    const text = cleanText(content, 1500);
    if (!text) throw httpError('Nội dung phản hồi không được để trống.', 400);

    const { data: existing } = await db
      .from('review_replies')
      .select('*')
      .eq('review_id', reviewId)
      .maybeSingle();
    if (!existing) throw httpError('Không tìm thấy phản hồi.', 404);
    if (existing.landlord_id !== landlordId) {
      throw httpError('Bạn không có quyền chỉnh sửa phản hồi này.', 403);
    }

    const { data: updated, error } = await db
      .from('review_replies')
      .update({ content: text })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (error) throw httpError('Không thể cập nhật phản hồi.', 500);
    return updated;
  }

  async function deleteReply(db, { reviewId, landlordId }) {
    if (!isValidUuid(reviewId)) throw httpError('Mã đánh giá không hợp lệ.', 400);

    const { data: existing } = await db
      .from('review_replies')
      .select('id,landlord_id')
      .eq('review_id', reviewId)
      .maybeSingle();
    if (!existing) throw httpError('Không tìm thấy phản hồi.', 404);
    if (existing.landlord_id !== landlordId) {
      throw httpError('Bạn không có quyền xóa phản hồi này.', 403);
    }

    const { error } = await db.from('review_replies').delete().eq('id', existing.id);
    if (error) throw httpError('Không thể xóa phản hồi.', 500);
    return { ok: true };
  }

  async function reportReview(db, { reviewId, reporterId, reason, description = '' }) {
    if (!isValidUuid(reviewId)) throw httpError('Mã đánh giá không hợp lệ.', 400);
    if (!reportLimiter.allow(reporterId)) {
      throw httpError('Bạn đã gửi báo cáo quá nhiều lần. Vui lòng thử lại sau.', 429);
    }

    const cleanReason = cleanText(reason, 120);
    if (!cleanReason) throw httpError('Vui lòng chọn lý do báo cáo.', 400);

    const { data: review } = await db
      .from('listing_reviews')
      .select('id,reviewer_id')
      .eq('id', reviewId)
      .maybeSingle();
    if (!review) throw httpError('Không tìm thấy đánh giá.', 404);
    if (review.reviewer_id === reporterId) {
      throw httpError('Bạn không thể tự báo cáo đánh giá của chính mình.', 400);
    }

    const { data: created, error } = await db
      .from('review_reports')
      .insert({
        review_id: reviewId,
        reporter_id: reporterId,
        reason: cleanReason,
        description: cleanText(description, 1000),
        status: 'pending'
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        throw httpError('Bạn đã báo cáo đánh giá này trước đó.', 409);
      }
      throw httpError('Không thể gửi báo cáo.', 500);
    }

    return created;
  }

  return {
    listReviewsForListing,
    createReview,
    updateReview,
    deleteReview,
    createReply,
    updateReply,
    deleteReply,
    reportReview,
    checkReviewEligibility
  };
}
