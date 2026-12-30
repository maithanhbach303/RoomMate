const CATEGORY_TO_REF_TYPE = {
  message: 'conversation',
  conversation: 'conversation',
  appointment: 'appointment',
  listing: 'listing',
  system: 'system'
};

export async function getUnreadNotificationCount(db, userId) {
  const { count, error } = await db
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) {
    throw Object.assign(new Error('Không thể tải số lượng thông báo chưa đọc.'), { status: 500 });
  }
  return count || 0;
}

async function emitUnreadCount(db, io, userId) {
  if (!io || !userId) return;
  try {
    const count = await getUnreadNotificationCount(db, userId);
    io.to(`user:${userId}`).emit('notification:unread_count', { unread_count: count });
  } catch {
    // Non-fatal
  }
}

/**
 * Persistent notification creator with deduplication and Socket.IO realtime delivery.
 * - Never notifies the actor who triggered the action (`actorId === userId`).
 * - Always writes to Supabase BEFORE emitting so offline users still receive it.
 */
export async function createAndEmitNotification(
  db,
  io,
  {
    userId,
    actorId = null,
    type,
    title,
    content = '',
    body = '',
    referenceId = null,
    referenceType = 'system',
    data = {},
    dedupeKey = null
  }
) {
  if (!userId || !type || !title) return null;
  if (actorId && String(actorId) === String(userId)) return null;

  const text = String(content || body || '').trim();
  const safeRefType = CATEGORY_TO_REF_TYPE[referenceType] || 'system';
  const safeDedupe = typeof dedupeKey === 'string' && dedupeKey.trim() ? dedupeKey.trim().slice(0, 180) : null;

  // Idempotency check if dedupeKey is provided
  if (safeDedupe) {
    const { data: existing } = await db
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .eq('dedupe_key', safeDedupe)
      .maybeSingle();
    if (existing) return existing;
  }

  const { data: saved, error } = await db
    .from('notifications')
    .insert({
      user_id: userId,
      type,
      title,
      body: text,
      content: text,
      reference_id: referenceId || null,
      reference_type: safeRefType,
      data,
      dedupe_key: safeDedupe,
      is_read: false
    })
    .select('*')
    .single();

  if (error) {
    // Ignore duplicate key race cleanly
    if (error.code === '23505') return null;
    // Fallback if 20261231_notification_center.sql columns haven't been added yet
    if (error.code === '42703' || /does not exist/i.test(error.message || '')) {
      const { data: fallbackSaved, error: fbErr } = await db
        .from('notifications')
        .insert({
          user_id: userId,
          type,
          title,
          body: text,
          data,
          is_read: false
        })
        .select('*')
        .single();
      if (fbErr || !fallbackSaved) return null;
      const normalized = {
        ...fallbackSaved,
        content: fallbackSaved.body || '',
        reference_type: safeRefType,
        reference_id: referenceId || null
      };
      if (io) {
        io.to(`user:${userId}`).emit('notification:new', { notification: normalized });
        await emitUnreadCount(db, io, userId);
      }
      return normalized;
    }
    console.error('Notification insert error:', error?.message || error);
    return null;
  }

  if (io && saved) {
    io.to(`user:${userId}`).emit('notification:new', { notification: saved });
    await emitUnreadCount(db, io, userId);
  }

  return saved;
}

export async function listNotifications(
  db,
  userId,
  { category = 'all', unreadOnly = false, page = 1, limit = 20 } = {}
) {
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;

  let query = db
    .from('notifications')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (category === 'unread' || unreadOnly === true || unreadOnly === 'true') {
    query = query.eq('is_read', false);
  } else if (category && category !== 'all' && CATEGORY_TO_REF_TYPE[category]) {
    query = query.eq('reference_type', CATEGORY_TO_REF_TYPE[category]);
  }

  const [{ data, error, count }, unreadCount] = await Promise.all([
    query,
    getUnreadNotificationCount(db, userId)
  ]);

  if (error) {
    // Empty out-of-range page should return [] cleanly rather than erroring
    if (error.code === 'PGRST103') {
      return {
        notifications: [],
        total: 0,
        page: safePage,
        limit: safeLimit,
        pages: 1,
        unread_count: unreadCount
      };
    }
    // Fallback when reference_type column isn't migrated yet
    if (error.code === '42703' || /does not exist/i.test(error.message || '')) {
      const fallback = await db
        .from('notifications')
        .select('*', { count: 'exact' })
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(from, to);
      if (fallback.error) {
        throw Object.assign(new Error('Không thể tải thông báo.'), { status: 500 });
      }
      const mapped = (fallback.data || []).map(n => ({
        ...n,
        content: n.content || n.body || '',
        body: n.body || n.content || '',
        reference_type:
          n.reference_type ||
          (n.type?.startsWith('appointment_')
            ? 'appointment'
            : n.type?.startsWith('message_')
              ? 'conversation'
              : n.type?.startsWith('listing_')
                ? 'listing'
                : 'system')
      }));
      const filtered =
        category === 'unread' || unreadOnly === true || unreadOnly === 'true'
          ? mapped.filter(n => !n.is_read)
          : category && category !== 'all' && CATEGORY_TO_REF_TYPE[category]
            ? mapped.filter(n => n.reference_type === CATEGORY_TO_REF_TYPE[category])
            : mapped;
      const total = filtered.length;
      return {
        notifications: filtered,
        total,
        page: safePage,
        limit: safeLimit,
        pages: Math.max(1, Math.ceil(total / safeLimit)),
        unread_count: unreadCount
      };
    }
    throw Object.assign(new Error('Không thể tải thông báo.'), { status: 500 });
  }

  const total = count || 0;
  return {
    notifications: (data || []).map(n => ({
      ...n,
      content: n.content || n.body || '',
      body: n.body || n.content || ''
    })),
    total,
    page: safePage,
    limit: safeLimit,
    pages: Math.max(1, Math.ceil(total / safeLimit)),
    unread_count: unreadCount
  };
}

export async function markNotificationRead(db, notificationId, userId, io = null) {
  const now = new Date().toISOString();
  const { data, error } = await db
    .from('notifications')
    .update({ is_read: true, read_at: now })
    .eq('id', notificationId)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle();

  if (error) {
    throw Object.assign(new Error('Không thể cập nhật thông báo.'), { status: 500 });
  }
  if (data && io) {
    await emitUnreadCount(db, io, userId);
  }
  return data || null;
}

export async function markAllNotificationsRead(db, userId, io = null) {
  const now = new Date().toISOString();
  const { error } = await db
    .from('notifications')
    .update({ is_read: true, read_at: now })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) {
    throw Object.assign(new Error('Không thể đánh dấu tất cả đã đọc.'), { status: 500 });
  }
  if (io) {
    io.to(`user:${userId}`).emit('notification:unread_count', { unread_count: 0 });
  }
  return { ok: true, unread_count: 0 };
}

export async function deleteNotification(db, notificationId, userId, io = null) {
  const { data: existing, error: findErr } = await db
    .from('notifications')
    .select('id,user_id')
    .eq('id', notificationId)
    .maybeSingle();

  if (findErr) {
    throw Object.assign(new Error('Không thể kiểm tra thông báo.'), { status: 500 });
  }
  if (!existing) {
    throw Object.assign(new Error('Không tìm thấy thông báo.'), { status: 404 });
  }
  if (existing.user_id !== userId) {
    throw Object.assign(new Error('Bạn không có quyền xóa thông báo này.'), { status: 403 });
  }

  const { error } = await db
    .from('notifications')
    .delete()
    .eq('id', notificationId)
    .eq('user_id', userId);

  if (error) {
    throw Object.assign(new Error('Không thể xóa thông báo.'), { status: 500 });
  }
  if (io) {
    await emitUnreadCount(db, io, userId);
  }
  return { ok: true };
}
