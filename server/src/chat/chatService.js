import { isValidUuid } from '../listingHelpers.js';

export const MAX_MESSAGE_LENGTH = 2000;
export const DEFAULT_MESSAGES_LIMIT = 30;
export const MAX_MESSAGES_LIMIT = 100;

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export function sortUserPair(idOne, idTwo) {
  return String(idOne) < String(idTwo) ? [String(idOne), String(idTwo)] : [String(idTwo), String(idOne)];
}

export function validateMessageBody(rawBody) {
  if (typeof rawBody !== 'string') {
    return { ok: false, error: 'Nội dung tin nhắn không hợp lệ.' };
  }
  const body = rawBody.trim();
  if (!body) {
    return { ok: false, error: 'Tin nhắn không được để trống.' };
  }
  if (body.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `Tin nhắn không được vượt quá ${MAX_MESSAGE_LENGTH} ký tự.`
    };
  }
  return { ok: true, body };
}

export function getPartnerIdFromConversation(conversation, currentUserId) {
  if (!conversation) return null;
  return conversation.user_a_id === currentUserId
    ? conversation.user_b_id
    : conversation.user_a_id;
}

export function isConversationMember(conversation, userId) {
  return Boolean(
    conversation &&
      userId &&
      (conversation.user_a_id === userId || conversation.user_b_id === userId)
  );
}

/**
 * Verifies conversation exists and user is strictly a member.
 */
export async function assertMembership(db, conversationId, userId) {
  if (!isValidUuid(conversationId)) {
    throw httpError('Mã cuộc trò chuyện không hợp lệ.', 400);
  }
  const { data: conversation, error } = await db
    .from('conversations')
    .select('*')
    .eq('id', conversationId)
    .maybeSingle();

  if (error) throw httpError('Không thể kiểm tra cuộc trò chuyện.', 500);
  if (!conversation) throw httpError('Cuộc trò chuyện không tồn tại.', 404);
  if (!isConversationMember(conversation, userId)) {
    throw httpError('Bạn không có quyền truy cập cuộc trò chuyện này.', 403);
  }

  return conversation;
}

/**
 * Gets or creates the single canonical private 1-on-1 conversation between two users.
 */
export async function getOrCreateConversation(db, userId, partnerId) {
  if (!isValidUuid(userId) || !isValidUuid(partnerId)) {
    throw httpError('Mã người dùng không hợp lệ.', 400);
  }
  if (userId === partnerId) {
    throw httpError('Bạn không thể bắt đầu trò chuyện với chính mình.', 400);
  }

  // Ensure partner exists
  const { data: partner, error: partnerErr } = await db
    .from('users')
    .select('id,name')
    .eq('id', partnerId)
    .maybeSingle();
  if (partnerErr) throw httpError('Không thể kiểm tra người nhận.', 500);
  if (!partner) throw httpError('Người dùng không tồn tại.', 404);

  // Use atomic SQL RPC when migration is installed
  const { data: rpcConv, error: rpcErr } = await db.rpc('get_or_create_conversation', {
    user_one: userId,
    user_two: partnerId
  });

  if (!rpcErr && rpcConv) {
    const conv = Array.isArray(rpcConv) ? rpcConv[0] : rpcConv;
    return { conversation: conv, partner };
  }

  // Fallback using ordered pair upsert (safe against duplicate pairs)
  const [userA, userB] = sortUserPair(userId, partnerId);
  const { data: existing, error: findErr } = await db
    .from('conversations')
    .select('*')
    .eq('user_a_id', userA)
    .eq('user_b_id', userB)
    .maybeSingle();

  if (findErr) {
    throw httpError('Chưa chạy migration real-time chat trên Supabase.', 500);
  }

  let conv = existing;
  if (!conv) {
    const { data: created, error: createErr } = await db
      .from('conversations')
      .insert({ user_a_id: userA, user_b_id: userB })
      .select()
      .single();

    if (createErr) {
      // Handle rare concurrent race by re-reading
      const { data: retry } = await db
        .from('conversations')
        .select('*')
        .eq('user_a_id', userA)
        .eq('user_b_id', userB)
        .maybeSingle();
      if (!retry) throw httpError('Không thể tạo cuộc trò chuyện.', 500);
      conv = retry;
    } else {
      conv = created;
    }
  }

  await db
    .from('conversation_participants')
    .upsert(
      [
        { conversation_id: conv.id, user_id: userA },
        { conversation_id: conv.id, user_id: userB }
      ],
      { onConflict: 'conversation_id,user_id' }
    );

  return { conversation: conv, partner };
}

/**
 * Lists all conversations belonging to `userId` with partner info, unread counts, and online status.
 */
export async function listConversations(db, userId, { isOnlineFn = () => false } = {}) {
  const { data: convs, error } = await db
    .from('conversations')
    .select('*')
    .or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false })
    .limit(100);

  if (error) {
    throw httpError('Không thể tải danh sách hội thoại.', 500);
  }

  if (!convs || convs.length === 0) return [];

  const convIds = convs.map(c => c.id);
  const partnerIds = [...new Set(convs.map(c => getPartnerIdFromConversation(c, userId)))];

  const [{ data: users }, { data: unreadRows }] = await Promise.all([
    db.from('users').select('id,name').in('id', partnerIds),
    db
      .from('messages')
      .select('conversation_id')
      .in('conversation_id', convIds)
      .eq('receiver_id', userId)
      .neq('status', 'READ')
  ]);

  const userNameMap = new Map((users || []).map(u => [u.id, u.name]));
  const unreadCountMap = new Map();
  for (const row of unreadRows || []) {
    unreadCountMap.set(row.conversation_id, (unreadCountMap.get(row.conversation_id) || 0) + 1);
  }

  return convs.map(conv => {
    const partnerId = getPartnerIdFromConversation(conv, userId);
    return {
      id: conv.id,
      partner_id: partnerId,
      partner_name: userNameMap.get(partnerId) || 'Thành viên RoomMate',
      last_message_id: conv.last_message_id || null,
      last_message: conv.last_message_body || '',
      last_sender_id: conv.last_message_sender_id || null,
      last_at: conv.last_message_at || conv.created_at,
      unread_count: unreadCountMap.get(conv.id) || 0,
      online: Boolean(isOnlineFn(partnerId))
    };
  });
}

/**
 * Returns partner user IDs sharing a conversation with `userId` (for scoped presence updates).
 */
export async function getConversationPartnerIds(db, userId) {
  const { data, error } = await db
    .from('conversations')
    .select('user_a_id,user_b_id')
    .or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`);
  if (error || !data) return [];
  return [...new Set(data.map(c => getPartnerIdFromConversation(c, userId)).filter(Boolean))];
}

/**
 * Paginated message history for a conversation (chronological ascending order).
 */
export async function getConversationMessages(
  db,
  conversationId,
  userId,
  { before = '', limit = DEFAULT_MESSAGES_LIMIT } = {}
) {
  const conversation = await assertMembership(db, conversationId, userId);
  const safeLimit = Math.min(MAX_MESSAGES_LIMIT, Math.max(1, parseInt(limit, 10) || DEFAULT_MESSAGES_LIMIT));

  let query = db
    .from('messages')
    .select('id,conversation_id,sender_id,receiver_id,body,status,delivered_at,read_at,client_temp_id,created_at')
    .eq('conversation_id', conversation.id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(safeLimit + 1);

  if (before && !Number.isNaN(Date.parse(before))) {
    query = query.lt('created_at', new Date(before).toISOString());
  }

  const { data, error } = await query;
  if (error) throw httpError('Không thể tải lịch sử tin nhắn.', 500);

  const rows = data || [];
  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;
  const messages = pageRows.reverse(); // chronological order for UI

  return {
    conversation,
    messages,
    hasMore,
    nextBefore: messages.length > 0 ? messages[0].created_at : null
  };
}

/**
 * Persists a message to Supabase before broadcasting via Socket.IO.
 * Supports idempotency via `clientTempId` to prevent duplicates on retry/reconnect.
 */
export async function persistMessage(
  db,
  { senderId, conversationId = null, receiverId = null, body, clientTempId = null }
) {
  const check = validateMessageBody(body);
  if (!check.ok) throw httpError(check.error, 400);

  const safeTempId =
    typeof clientTempId === 'string' && clientTempId.trim()
      ? clientTempId.trim().slice(0, 100)
      : null;

  let conversation;
  let targetReceiverId;

  if (conversationId) {
    conversation = await assertMembership(db, conversationId, senderId);
    targetReceiverId = getPartnerIdFromConversation(conversation, senderId);
  } else if (receiverId) {
    const res = await getOrCreateConversation(db, senderId, receiverId);
    conversation = res.conversation;
    targetReceiverId = receiverId;
  } else {
    throw httpError('Thiếu thông tin cuộc trò chuyện hoặc người nhận.', 400);
  }

  if (targetReceiverId === senderId) {
    throw httpError('Bạn không thể nhắn tin cho chính mình.', 400);
  }

  // Idempotency check if client retries with same clientTempId
  if (safeTempId) {
    const { data: existingMsg } = await db
      .from('messages')
      .select('id,conversation_id,sender_id,receiver_id,body,status,delivered_at,read_at,client_temp_id,created_at')
      .eq('sender_id', senderId)
      .eq('client_temp_id', safeTempId)
      .maybeSingle();
    if (existingMsg) {
      return { message: existingMsg, conversation, receiverId: targetReceiverId, duplicate: true };
    }
  }

  const insertPayload = {
    conversation_id: conversation.id,
    sender_id: senderId,
    receiver_id: targetReceiverId,
    body: check.body,
    status: 'SENT',
    client_temp_id: safeTempId
  };

  const { data: message, error: insertErr } = await db
    .from('messages')
    .insert(insertPayload)
    .select('id,conversation_id,sender_id,receiver_id,body,status,delivered_at,read_at,client_temp_id,created_at')
    .single();

  if (insertErr) {
    throw httpError('Không thể lưu tin nhắn.', 500);
  }

  // Update conversation summary
  await db
    .from('conversations')
    .update({
      last_message_id: message.id,
      last_message_body: message.body,
      last_message_sender_id: message.sender_id,
      last_message_at: message.created_at,
      updated_at: message.created_at
    })
    .eq('id', conversation.id);

  return {
    message,
    conversation: {
      ...conversation,
      last_message_id: message.id,
      last_message_body: message.body,
      last_message_sender_id: message.sender_id,
      last_message_at: message.created_at
    },
    receiverId: targetReceiverId,
    duplicate: false
  };
}

/**
 * Marks incoming SENT messages as DELIVERED (does NOT mark as READ).
 */
export async function markMessagesDelivered(db, { conversationId, receiverId, messageIds = null }) {
  const now = new Date().toISOString();
  let query = db
    .from('messages')
    .update({ status: 'DELIVERED', delivered_at: now })
    .eq('receiver_id', receiverId)
    .eq('status', 'SENT');

  if (conversationId) {
    query = query.eq('conversation_id', conversationId);
  }
  if (Array.isArray(messageIds) && messageIds.length > 0) {
    query = query.in('id', messageIds);
  }

  const { data, error } = await query.select('id,conversation_id,sender_id,delivered_at');
  if (error) return [];
  return data || [];
}

/**
 * Marks eligible incoming messages (SENT or DELIVERED) in a conversation as READ.
 * Only allowed for conversation members.
 */
export async function markMessagesRead(db, { conversationId, readerId }) {
  const conversation = await assertMembership(db, conversationId, readerId);
  const now = new Date().toISOString();

  const { data: updated, error } = await db
    .from('messages')
    .update({ status: 'READ', read_at: now, delivered_at: now })
    .eq('conversation_id', conversation.id)
    .eq('receiver_id', readerId)
    .neq('status', 'READ')
    .select('id,sender_id,read_at');

  if (error) {
    throw httpError('Không thể cập nhật trạng thái đã xem.', 500);
  }

  const updatedIds = (updated || []).map(row => row.id);
  const senderId = getPartnerIdFromConversation(conversation, readerId);

  if (updatedIds.length > 0) {
    await db
      .from('conversation_participants')
      .upsert(
        {
          conversation_id: conversation.id,
          user_id: readerId,
          last_read_message_id: updatedIds[updatedIds.length - 1],
          last_read_at: now
        },
        { onConflict: 'conversation_id,user_id' }
      );
  }

  return {
    conversationId: conversation.id,
    readerId,
    senderId,
    messageIds: updatedIds,
    readAt: now
  };
}
