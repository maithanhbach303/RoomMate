import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import {
  assertMembership,
  getConversationPartnerIds,
  markMessagesDelivered,
  markMessagesRead,
  persistMessage
} from './chatService.js';
import { createPresenceTracker, createRateLimiter } from './presence.js';
import { createAndEmitNotification } from '../notifications/notificationService.js';

export function attachSocketServer(httpServer, { db, jwtSecret, clientOrigins = [] }) {
  const io = new Server(httpServer, {
    cors: {
      origin: clientOrigins.length > 0 ? clientOrigins : ['http://localhost:5173'],
      methods: ['GET', 'POST'],
      credentials: true
    },
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 1e5 // 100 KB max payload per socket message
  });

  const presence = createPresenceTracker();
  const messageLimiter = createRateLimiter({ maxEvents: 20, windowMs: 10_000 });
  const typingLimiter = createRateLimiter({ maxEvents: 15, windowMs: 5_000 });

  // JWT Authentication middleware — derives identity strictly from verified JWT
  io.use((socket, next) => {
    const authToken = socket.handshake.auth?.token;
    const header = socket.handshake.headers?.authorization || '';
    const bearerToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const token = typeof authToken === 'string' && authToken.trim() ? authToken.trim() : bearerToken;

    if (!token) {
      return next(new Error('AUTH_REQUIRED'));
    }

    try {
      const payload = jwt.verify(token, jwtSecret);
      if (!payload?.id) {
        return next(new Error('AUTH_INVALID'));
      }
      socket.user = { id: payload.id, email: payload.email || '' };
      return next();
    } catch {
      return next(new Error('AUTH_EXPIRED'));
    }
  });

  io.on('connection', async socket => {
    const userId = socket.user.id;
    const joinedConversations = new Set();

    // Private per-user room for notifications, new message alerts, read receipts, and presence
    socket.join(`user:${userId}`);

    // Track online presence across multiple tabs/devices
    const becameOnline = presence.connect(userId, socket.id);

    try {
      const partnerIds = await getConversationPartnerIds(db, userId);

      // Send privacy-scoped presence snapshot (only users sharing a conversation)
      socket.emit('presence:snapshot', {
        online_user_ids: presence.filterOnline(partnerIds)
      });

      // Notify partners only when transitioning offline -> online
      if (becameOnline) {
        for (const partnerId of partnerIds) {
          io.to(`user:${partnerId}`).emit('presence:update', {
            user_id: userId,
            online: true
          });
        }
      }

      // Mark any pending SENT messages to this user as DELIVERED (NOT READ!)
      const deliveredRows = await markMessagesDelivered(db, { receiverId: userId });
      if (deliveredRows.length > 0) {
        const grouped = new Map();
        for (const row of deliveredRows) {
          const key = `${row.conversation_id}:${row.sender_id}`;
          if (!grouped.has(key)) {
            grouped.set(key, {
              conversation_id: row.conversation_id,
              sender_id: row.sender_id,
              message_ids: [],
              delivered_at: row.delivered_at
            });
          }
          grouped.get(key).message_ids.push(row.id);
        }
        for (const entry of grouped.values()) {
          io.to(`user:${entry.sender_id}`).emit('message:delivered', {
            conversation_id: entry.conversation_id,
            message_ids: entry.message_ids,
            delivered_at: entry.delivered_at
          });
        }
      }
    } catch (err) {
      console.error('Socket connection setup error:', err?.message || err);
    }

    // Join a private conversation room (verified membership required)
    socket.on('conversation:join', async (payload = {}, ack) => {
      try {
        const conversationId = payload.conversation_id;
        await assertMembership(db, conversationId, userId);
        socket.join(`conv:${conversationId}`);
        joinedConversations.add(conversationId);
        ack?.({ ok: true, conversation_id: conversationId });
      } catch (err) {
        ack?.({ ok: false, error: err.message || 'Không thể tham gia cuộc trò chuyện.' });
      }
    });

    socket.on('conversation:leave', (payload = {}, ack) => {
      const conversationId = payload.conversation_id;
      if (conversationId) {
        socket.leave(`conv:${conversationId}`);
        joinedConversations.delete(conversationId);
        socket.to(`conv:${conversationId}`).emit('typing:update', {
          conversation_id: conversationId,
          user_id: userId,
          is_typing: false
        });
      }
      ack?.({ ok: true });
    });

    // Send a message (persisted to Supabase BEFORE broadcasting)
    socket.on('message:send', async (payload = {}, ack) => {
      if (!messageLimiter.allow(userId)) {
        return ack?.({
          ok: false,
          error: 'Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau vài giây.'
        });
      }

      try {
        // Require email verification only when initiating a brand-new conversation via receiver_id
        if (!payload.conversation_id && payload.receiver_id && payload.receiver_id !== userId) {
          const [userA, userB] =
            userId < payload.receiver_id
              ? [userId, payload.receiver_id]
              : [payload.receiver_id, userId];
          const { data: existingConv } = await db
            .from('conversations')
            .select('id')
            .eq('user_a_id', userA)
            .eq('user_b_id', userB)
            .maybeSingle();
          if (!existingConv) {
            const { data: senderUser } = await db
              .from('users')
              .select('email_verified')
              .eq('id', userId)
              .maybeSingle();
            if (!senderUser?.email_verified) {
              return ack?.({
                ok: false,
                code: 'EMAIL_VERIFICATION_REQUIRED',
                error: 'Vui lòng xác minh email bằng mã OTP trước khi bắt đầu cuộc trò chuyện mới.'
              });
            }
          }
        }

        const result = await persistMessage(db, {
          senderId: userId,
          conversationId: payload.conversation_id || null,
          receiverId: payload.receiver_id || null,
          body: payload.body,
          clientTempId: payload.client_temp_id || null
        });

        let { message } = result;
        const { conversation, receiverId, duplicate } = result;

        // Ensure sender socket joined the conversation room
        socket.join(`conv:${conversation.id}`);
        joinedConversations.add(conversation.id);

        if (!duplicate) {
          // If recipient is currently online, mark DELIVERED immediately (NOT READ!)
          if (presence.isOnline(receiverId)) {
            const delivered = await markMessagesDelivered(db, {
              conversationId: conversation.id,
              receiverId,
              messageIds: [message.id]
            });
            if (delivered.length > 0) {
              message = {
                ...message,
                status: 'DELIVERED',
                delivered_at: delivered[0].delivered_at
              };
            }
          }

          // Broadcast privately to sender's own sessions & recipient's private room
          io.to(`user:${receiverId}`).emit('message:new', {
            message,
            conversation_id: conversation.id
          });
          io.to(`user:${userId}`).emit('message:sent', {
            message,
            conversation_id: conversation.id,
            client_temp_id: payload.client_temp_id || null
          });

          // Clear typing indicator immediately upon sending
          socket.to(`conv:${conversation.id}`).emit('typing:update', {
            conversation_id: conversation.id,
            user_id: userId,
            is_typing: false
          });

          // Persist & emit notification for recipient (deduplicated by message ID)
          createAndEmitNotification(db, io, {
            userId: receiverId,
            actorId: userId,
            type: 'message_new',
            title: 'Tin nhắn mới',
            content: message.body.slice(0, 120),
            referenceId: conversation.id,
            referenceType: 'conversation',
            data: { sender_id: userId, conversation_id: conversation.id, message_id: message.id },
            dedupeKey: `msg:${message.id}`
          }).catch(() => {});
        }

        ack?.({ ok: true, message, conversation_id: conversation.id, duplicate });
      } catch (err) {
        ack?.({ ok: false, error: err.message || 'Không thể gửi tin nhắn.' });
      }
    });

    // Mark eligible incoming messages as READ (only when user opens/views the conversation)
    socket.on('message:read', async (payload = {}, ack) => {
      try {
        const result = await markMessagesRead(db, {
          conversationId: payload.conversation_id,
          readerId: userId
        });

        if (result.messageIds.length > 0 && result.senderId) {
          io.to(`user:${result.senderId}`).emit('message:read', {
            conversation_id: result.conversationId,
            reader_id: userId,
            message_ids: result.messageIds,
            read_at: result.readAt
          });
        }

        // Also update sender/reader's own other tabs so unread count clears everywhere
        io.to(`user:${userId}`).emit('conversation:read', {
          conversation_id: result.conversationId,
          reader_id: userId,
          read_at: result.readAt
        });

        ack?.({ ok: true, ...result });
      } catch (err) {
        ack?.({ ok: false, error: err.message || 'Không thể cập nhật đã xem.' });
      }
    });

    // Typing indicators (verified membership + rate limit)
    socket.on('typing:start', async (payload = {}) => {
      const conversationId = payload.conversation_id;
      if (!conversationId || !typingLimiter.allow(userId)) return;
      if (!joinedConversations.has(conversationId)) {
        try {
          await assertMembership(db, conversationId, userId);
          socket.join(`conv:${conversationId}`);
          joinedConversations.add(conversationId);
        } catch {
          return;
        }
      }
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversation_id: conversationId,
        user_id: userId,
        is_typing: true
      });
    });

    socket.on('typing:stop', (payload = {}) => {
      const conversationId = payload.conversation_id;
      if (!conversationId || !joinedConversations.has(conversationId)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversation_id: conversationId,
        user_id: userId,
        is_typing: false
      });
    });

    socket.on('disconnect', async () => {
      // Clear typing indicators in all conversations this socket was viewing
      for (const conversationId of joinedConversations) {
        socket.to(`conv:${conversationId}`).emit('typing:update', {
          conversation_id: conversationId,
          user_id: userId,
          is_typing: false
        });
      }
      joinedConversations.clear();

      const wentOffline = presence.disconnect(userId, socket.id);
      if (wentOffline) {
        messageLimiter.cleanup(userId);
        typingLimiter.cleanup(userId);
        try {
          const partnerIds = await getConversationPartnerIds(db, userId);
          for (const partnerId of partnerIds) {
            io.to(`user:${partnerId}`).emit('presence:update', {
              user_id: userId,
              online: false
            });
          }
        } catch {
          // Ignore disconnect cleanup error
        }
      }
    });
  });

  return {
    io,
    presence,
    isOnline: userId => presence.isOnline(userId)
  };
}
