/**
 * Persistent notification service with Socket.IO realtime delivery.
 * Always writes to Supabase BEFORE emitting so offline users still receive notifications.
 */
export async function createAndEmitNotification(db, io, { userId, type, title, body = '', data = {} }) {
  if (!userId || !type || !title) return null;

  const { data: saved, error } = await db
    .from('notifications')
    .insert({
      user_id: userId,
      type,
      title,
      body,
      data,
      is_read: false
    })
    .select('*')
    .single();

  if (error || !saved) {
    console.error('Notification insert error:', error?.message || error);
    return null;
  }

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', { notification: saved });
  }

  return saved;
}

export async function listNotifications(db, userId, { limit = 30 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
  const [{ data, error }, { count, error: countErr }] = await Promise.all([
    db
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit),
    db
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false)
  ]);

  if (error || countErr) {
    throw Object.assign(new Error('Không thể tải thông báo.'), { status: 500 });
  }

  return {
    notifications: data || [],
    unread_count: count || 0
  };
}

export async function markNotificationRead(db, notificationId, userId) {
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
  return data || null;
}

export async function markAllNotificationsRead(db, userId) {
  const now = new Date().toISOString();
  const { error } = await db
    .from('notifications')
    .update({ is_read: true, read_at: now })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) {
    throw Object.assign(new Error('Không thể đánh dấu tất cả đã đọc.'), { status: 500 });
  }
  return { ok: true };
}
