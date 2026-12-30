import { createRateLimiter } from '../chat/presence.js';
import { cleanText, isValidUuid } from '../listingHelpers.js';

export const APPOINTMENT_STATUSES = [
  'pending',
  'confirmed',
  'rejected',
  'reschedule_proposed',
  'completed',
  'cancelled'
];

function httpError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

export function formatVNTime(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function parseFutureDate(rawIso, label = 'Thời gian hẹn') {
  if (!rawIso || typeof rawIso !== 'string') {
    throw httpError(`Vui lòng chọn ${label.toLowerCase()}.`, 400);
  }
  const date = new Date(rawIso);
  if (Number.isNaN(date.getTime())) {
    throw httpError(`${label} không hợp lệ.`, 400);
  }
  if (date.getTime() <= Date.now()) {
    throw httpError(`${label} phải ở trong tương lai.`, 400);
  }
  return date.toISOString();
}

async function hasConfirmedConflict(db, { listingId, scheduledAt, excludeId = null }) {
  let query = db
    .from('viewing_appointments')
    .select('id')
    .eq('listing_id', listingId)
    .eq('scheduled_at', scheduledAt)
    .eq('status', 'confirmed')
    .limit(1);

  if (excludeId) {
    query = query.neq('id', excludeId);
  }

  const { data, error } = await query;
  if (error) {
    throw httpError('Không thể kiểm tra trùng lịch xem phòng.', 500);
  }
  return Array.isArray(data) && data.length > 0;
}

async function enrichAppointments(db, rows = []) {
  if (!rows.length) return [];

  const listingIds = [...new Set(rows.map(r => r.listing_id).filter(Boolean))];
  const userIds = [
    ...new Set(rows.flatMap(r => [r.tenant_id, r.landlord_id]).filter(Boolean))
  ];

  const [{ data: listings }, { data: users }] = await Promise.all([
    listingIds.length
      ? db
          .from('listings')
          .select('id,title,price,province,city,district,ward,address,images,status')
          .in('id', listingIds)
      : Promise.resolve({ data: [] }),
    userIds.length
      ? db.from('users').select('id,name,email').in('id', userIds)
      : Promise.resolve({ data: [] })
  ]);

  const listingMap = new Map((listings || []).map(l => [l.id, l]));
  const userMap = new Map((users || []).map(u => [u.id, u]));

  return rows.map(row => {
    const l = listingMap.get(row.listing_id);
    const tenant = userMap.get(row.tenant_id);
    const landlord = userMap.get(row.landlord_id);
    const imgs = Array.isArray(l?.images) ? l.images : [];
    const cover = imgs.find(i => i?.is_cover)?.url || imgs[0]?.url || '';
    const fullAddress = l
      ? [l.address, l.ward, l.district, l.province || l.city]
          .map(p => (typeof p === 'string' ? p.trim() : ''))
          .filter(Boolean)
          .join(', ')
      : '';

    return {
      ...row,
      listing: l
        ? {
            id: l.id,
            title: l.title,
            price: Number(l.price || 0),
            address: fullAddress,
            cover_image: cover,
            status: l.status
          }
        : null,
      tenant_name: tenant?.name || 'Người tìm trọ',
      landlord_name: landlord?.name || 'Chủ trọ'
    };
  });
}

export function createAppointmentService() {
  const bookingLimiter = createRateLimiter({ maxEvents: 10, windowMs: 10 * 60 * 1000 });

  async function createAppointment(db, { tenantId, listingId, scheduledAt, message = '' }) {
    if (!isValidUuid(listingId)) {
      throw httpError('Mã phòng trọ không hợp lệ.', 400);
    }
    if (!bookingLimiter.allow(tenantId)) {
      throw httpError('Bạn đã gửi yêu cầu đặt lịch quá nhiều lần. Vui lòng thử lại sau.', 429);
    }

    const scheduledIso = parseFutureDate(scheduledAt, 'Thời gian xem phòng');
    const cleanMessage = cleanText(message, 1000);

    // Fetch listing from DB — NEVER trust frontend landlord_id
    const { data: listing, error: listingErr } = await db
      .from('listings')
      .select('id,title,landlord_id,user_id,status')
      .eq('id', listingId)
      .maybeSingle();

    if (listingErr) throw httpError('Không thể kiểm tra thông tin phòng.', 500);
    if (!listing) throw httpError('Tin đăng phòng trọ không tồn tại.', 404);
    if (listing.status !== 'ACTIVE') {
      throw httpError('Không thể đặt lịch cho tin đăng đã ẩn, nháp hoặc đã cho thuê.', 400);
    }

    const landlordId = listing.landlord_id || listing.user_id;
    if (landlordId === tenantId) {
      throw httpError('Bạn không thể đặt lịch xem phòng của chính mình.', 400);
    }

    // Prevent exact duplicate active booking by the same tenant at the same time
    const { data: dupRows } = await db
      .from('viewing_appointments')
      .select('id')
      .eq('listing_id', listing.id)
      .eq('tenant_id', tenantId)
      .eq('scheduled_at', scheduledIso)
      .in('status', ['pending', 'confirmed', 'reschedule_proposed'])
      .limit(1);

    if (dupRows && dupRows.length > 0) {
      throw httpError('Bạn đã có lịch hẹn cho phòng này vào thời gian đã chọn.', 409);
    }

    // Never auto-confirm; always starts as pending (allows multiple pending requests)
    const { data: created, error } = await db
      .from('viewing_appointments')
      .insert({
        listing_id: listing.id,
        tenant_id: tenantId,
        landlord_id: landlordId,
        scheduled_at: scheduledIso,
        status: 'pending',
        message: cleanMessage
      })
      .select('*')
      .single();

    if (error || !created) {
      throw httpError('Không thể tạo lịch xem phòng.', 500);
    }

    const [enriched] = await enrichAppointments(db, [created]);
    return enriched;
  }

  async function listTenantAppointments(db, tenantId, { status = 'all' } = {}) {
    let query = db
      .from('viewing_appointments')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('scheduled_at', { ascending: false });

    if (status && status !== 'all') {
      if (!APPOINTMENT_STATUSES.includes(status)) {
        throw httpError('Trạng thái lọc không hợp lệ.', 400);
      }
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) throw httpError('Không thể tải danh sách lịch hẹn.', 500);
    return enrichAppointments(db, data || []);
  }

  async function listLandlordAppointments(
    db,
    landlordId,
    { status = 'all', listingId = '', date = '' } = {}
  ) {
    let query = db
      .from('viewing_appointments')
      .select('*')
      .eq('landlord_id', landlordId)
      .order('scheduled_at', { ascending: false });

    if (status && status !== 'all') {
      if (!APPOINTMENT_STATUSES.includes(status)) {
        throw httpError('Trạng thái lọc không hợp lệ.', 400);
      }
      query = query.eq('status', status);
    }

    if (listingId && listingId !== 'all') {
      if (!isValidUuid(listingId)) {
        throw httpError('Mã phòng lọc không hợp lệ.', 400);
      }
      query = query.eq('listing_id', listingId);
    }

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      // Filter full day in Asia/Ho_Chi_Minh (+07:00)
      const start = new Date(`${date}T00:00:00+07:00`).toISOString();
      const end = new Date(`${date}T23:59:59.999+07:00`).toISOString();
      query = query.gte('scheduled_at', start).lte('scheduled_at', end);
    }

    const { data, error } = await query;
    if (error) throw httpError('Không thể tải danh sách lịch hẹn của chủ trọ.', 500);
    return enrichAppointments(db, data || []);
  }

  async function getAppointmentById(db, appointmentId, userId) {
    if (!isValidUuid(appointmentId)) {
      throw httpError('Mã lịch hẹn không hợp lệ.', 400);
    }
    const { data: row, error } = await db
      .from('viewing_appointments')
      .select('*')
      .eq('id', appointmentId)
      .maybeSingle();

    if (error) throw httpError('Không thể tải thông tin lịch hẹn.', 500);
    if (!row) throw httpError('Không tìm thấy lịch hẹn.', 404);
    if (row.tenant_id !== userId && row.landlord_id !== userId) {
      throw httpError('Bạn không có quyền xem lịch hẹn này.', 403);
    }
    const [enriched] = await enrichAppointments(db, [row]);
    return enriched;
  }

  async function getOwnedAppointment(db, appointmentId) {
    if (!isValidUuid(appointmentId)) {
      throw httpError('Mã lịch hẹn không hợp lệ.', 400);
    }
    const { data: row, error } = await db
      .from('viewing_appointments')
      .select('*')
      .eq('id', appointmentId)
      .maybeSingle();
    if (error) throw httpError('Không thể tải thông tin lịch hẹn.', 500);
    if (!row) throw httpError('Không tìm thấy lịch hẹn.', 404);
    return row;
  }

  async function confirmAppointment(db, { appointmentId, landlordId, landlordNote = '' }) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.landlord_id !== landlordId) {
      throw httpError('Bạn không có quyền xác nhận lịch hẹn này.', 403);
    }
    if (appt.status !== 'pending') {
      throw httpError('Chỉ có thể xác nhận lịch hẹn đang chờ xác nhận.', 400);
    }
    if (new Date(appt.scheduled_at).getTime() <= Date.now()) {
      throw httpError('Không thể xác nhận lịch hẹn đã qua thời gian.', 400);
    }

    // Conflict check before confirming
    const conflict = await hasConfirmedConflict(db, {
      listingId: appt.listing_id,
      scheduledAt: appt.scheduled_at,
      excludeId: appt.id
    });
    if (conflict) {
      throw httpError(
        'Khung giờ này của phòng đã có một lịch hẹn khác được xác nhận. Vui lòng từ chối hoặc đề xuất đổi lịch.',
        409,
        'APPOINTMENT_CONFLICT'
      );
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        status: 'confirmed',
        confirmed_at: now,
        landlord_note: cleanText(landlordNote, 1000) || appt.landlord_note || ''
      })
      .eq('id', appt.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();

    if (error) {
      // Unique index violation (race condition caught at DB level)
      if (error.code === '23505') {
        throw httpError(
          'Khung giờ này vừa được xác nhận cho một lịch hẹn khác. Vui lòng chọn đề xuất đổi lịch.',
          409,
          'APPOINTMENT_CONFLICT'
        );
      }
      throw httpError('Không thể xác nhận lịch hẹn.', 500);
    }
    if (!updated) {
      throw httpError('Trạng thái lịch hẹn đã thay đổi. Vui lòng tải lại trang.', 409);
    }

    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  async function rejectAppointment(db, { appointmentId, landlordId, rejectionReason = '' }) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.landlord_id !== landlordId) {
      throw httpError('Bạn không có quyền từ chối lịch hẹn này.', 403);
    }
    if (!['pending', 'reschedule_proposed', 'confirmed'].includes(appt.status)) {
      throw httpError('Không thể từ chối lịch hẹn ở trạng thái hiện tại.', 400);
    }
    const reason = cleanText(rejectionReason, 1000);
    if (!reason) {
      throw httpError('Vui lòng nhập lý do từ chối lịch hẹn.', 400);
    }

    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        status: 'rejected',
        rejection_reason: reason
      })
      .eq('id', appt.id)
      .select('*')
      .single();

    if (error) throw httpError('Không thể từ chối lịch hẹn.', 500);
    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  async function proposeReschedule(
    db,
    { appointmentId, landlordId, proposedAt, landlordNote = '' }
  ) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.landlord_id !== landlordId) {
      throw httpError('Bạn không có quyền đề xuất đổi lịch hẹn này.', 403);
    }
    if (!['pending', 'confirmed', 'reschedule_proposed'].includes(appt.status)) {
      throw httpError('Không thể đề xuất đổi lịch cho lịch hẹn ở trạng thái hiện tại.', 400);
    }

    const proposedIso = parseFutureDate(proposedAt, 'Thời gian đề xuất mới');
    const conflict = await hasConfirmedConflict(db, {
      listingId: appt.listing_id,
      scheduledAt: proposedIso,
      excludeId: appt.id
    });
    if (conflict) {
      throw httpError(
        'Khung giờ đề xuất đã có lịch hẹn khác được xác nhận.',
        409,
        'APPOINTMENT_CONFLICT'
      );
    }

    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        status: 'reschedule_proposed',
        proposed_at: proposedIso,
        landlord_note: cleanText(landlordNote, 1000)
      })
      .eq('id', appt.id)
      .select('*')
      .single();

    if (error) throw httpError('Không thể gửi đề xuất đổi lịch.', 500);
    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  async function completeAppointment(db, { appointmentId, landlordId }) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.landlord_id !== landlordId) {
      throw httpError('Bạn không có quyền cập nhật lịch hẹn này.', 403);
    }
    if (appt.status !== 'confirmed') {
      throw httpError('Chỉ có thể đánh dấu hoàn thành lịch hẹn đã xác nhận.', 400);
    }

    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString()
      })
      .eq('id', appt.id)
      .select('*')
      .single();

    if (error) throw httpError('Không thể đánh dấu hoàn thành lịch hẹn.', 500);
    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  async function cancelAppointment(db, { appointmentId, tenantId, cancellationReason = '' }) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.tenant_id !== tenantId) {
      throw httpError('Bạn không có quyền hủy lịch hẹn này.', 403);
    }
    if (!['pending', 'confirmed', 'reschedule_proposed'].includes(appt.status)) {
      throw httpError('Không thể hủy lịch hẹn ở trạng thái hiện tại.', 400);
    }

    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        status: 'cancelled',
        cancellation_reason: cleanText(cancellationReason, 1000)
      })
      .eq('id', appt.id)
      .select('*')
      .single();

    if (error) throw httpError('Không thể hủy lịch hẹn.', 500);
    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  async function acceptReschedule(db, { appointmentId, tenantId }) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.tenant_id !== tenantId) {
      throw httpError('Bạn không có quyền phản hồi đề xuất này.', 403);
    }
    if (appt.status !== 'reschedule_proposed' || !appt.proposed_at) {
      throw httpError('Lịch hẹn hiện không có đề xuất đổi lịch.', 400);
    }
    if (new Date(appt.proposed_at).getTime() <= Date.now()) {
      throw httpError('Thời gian đề xuất mới đã qua. Vui lòng liên hệ chủ trọ.', 400);
    }

    const conflict = await hasConfirmedConflict(db, {
      listingId: appt.listing_id,
      scheduledAt: appt.proposed_at,
      excludeId: appt.id
    });
    if (conflict) {
      throw httpError(
        'Rất tiếc, khung giờ đề xuất này vừa được xác nhận cho người khác.',
        409,
        'APPOINTMENT_CONFLICT'
      );
    }

    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        scheduled_at: appt.proposed_at,
        proposed_at: null,
        status: 'confirmed',
        confirmed_at: new Date().toISOString()
      })
      .eq('id', appt.id)
      .eq('status', 'reschedule_proposed')
      .select('*')
      .maybeSingle();

    if (error) {
      if (error.code === '23505') {
        throw httpError(
          'Khung giờ đề xuất vừa được xác nhận cho lịch hẹn khác.',
          409,
          'APPOINTMENT_CONFLICT'
        );
      }
      throw httpError('Không thể chấp nhận đề xuất đổi lịch.', 500);
    }
    if (!updated) {
      throw httpError('Trạng thái lịch hẹn đã thay đổi. Vui lòng tải lại trang.', 409);
    }

    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  async function rejectReschedule(db, { appointmentId, tenantId, cancellationReason = '' }) {
    const appt = await getOwnedAppointment(db, appointmentId);
    if (appt.tenant_id !== tenantId) {
      throw httpError('Bạn không có quyền phản hồi đề xuất này.', 403);
    }
    if (appt.status !== 'reschedule_proposed') {
      throw httpError('Lịch hẹn hiện không có đề xuất đổi lịch.', 400);
    }

    const { data: updated, error } = await db
      .from('viewing_appointments')
      .update({
        status: 'cancelled',
        cancellation_reason: cleanText(cancellationReason, 1000) || 'Người thuê không phù hợp với lịch đề xuất mới.'
      })
      .eq('id', appt.id)
      .select('*')
      .single();

    if (error) throw httpError('Không thể từ chối đề xuất đổi lịch.', 500);
    const [enriched] = await enrichAppointments(db, [updated]);
    return enriched;
  }

  return {
    createAppointment,
    listTenantAppointments,
    listLandlordAppointments,
    getAppointmentById,
    confirmAppointment,
    rejectAppointment,
    proposeReschedule,
    completeAppointment,
    cancelAppointment,
    acceptReschedule,
    rejectReschedule
  };
}
