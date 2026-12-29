import { useCallback, useEffect, useRef, useState } from 'react';
import { apiCall } from '../lib/api';

function makeTempId() {
  return `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function mergeMessage(list, incoming, tempIdHint = null) {
  const matchTempId = tempIdHint || incoming.client_temp_id;
  let replaced = false;

  const updated = list.map(msg => {
    if (incoming.id && msg.id === incoming.id) {
      replaced = true;
      return { ...msg, ...incoming, local_status: undefined };
    }
    if (matchTempId && (msg.client_temp_id === matchTempId || msg.id === matchTempId)) {
      replaced = true;
      return { ...msg, ...incoming, local_status: undefined };
    }
    return msg;
  });

  if (!replaced) {
    updated.push(incoming);
  }

  return updated.sort((a, b) => {
    const tA = new Date(a.created_at).getTime();
    const tB = new Date(b.created_at).getTime();
    if (tA !== tB) return tA - tB;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function sortConversations(list) {
  return [...list].sort(
    (a, b) => new Date(b.last_at || 0).getTime() - new Date(a.last_at || 0).getTime()
  );
}

/**
 * Full real-time chat state manager backed by Socket.IO + REST API.
 */
export function useChat({
  user,
  socket,
  connected,
  reconnectCount = 0,
  initialPartnerId = null,
  onRequireEmailVerification
}) {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState(null);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const [onlineIds, setOnlineIds] = useState(() => new Set());
  const [typingByConv, setTypingByConv] = useState({});

  const activeConvRef = useRef(null);
  activeConvRef.current = activeConversationId;
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;
  const typingTimeoutRef = useRef(new Map());

  const activeConversation =
    conversations.find(c => c.id === activeConversationId) || null;

  const loadConversations = useCallback(async () => {
    if (!user?.id) return [];
    setLoadingConversations(true);
    setError('');
    try {
      const data = await apiCall('/conversations');
      const list = data.conversations || [];
      setConversations(list);
      setOnlineIds(prev => {
        const next = new Set(prev);
        for (const c of list) {
          if (c.online) next.add(c.partner_id);
        }
        return next;
      });
      return list;
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách cuộc trò chuyện.');
      return [];
    } finally {
      setLoadingConversations(false);
    }
  }, [user?.id]);

  const markAsRead = useCallback(
    async conversationId => {
      if (!conversationId || !user?.id) return;
      // Clear local unread immediately
      setConversations(prev =>
        prev.map(c => (c.id === conversationId ? { ...c, unread_count: 0 } : c))
      );
      if (socket && connected) {
        socket.emit('message:read', { conversation_id: conversationId });
      } else {
        apiCall(`/conversations/${conversationId}/read`, { method: 'POST' }).catch(() => {});
      }
    },
    [socket, connected, user?.id]
  );

  const loadMessages = useCallback(
    async (conversationId, { silent = false } = {}) => {
      if (!conversationId || !user?.id) return;
      if (!silent) setLoadingMessages(true);
      setError('');
      try {
        const data = await apiCall(
          `/conversations/${conversationId}/messages?limit=30`
        );
        if (activeConvRef.current !== conversationId) return;
        setMessages(data.messages || []);
        setHasMore(Boolean(data.has_more));
        setNextBefore(data.next_before || null);

        // Only mark incoming messages as READ when the user actively opened this conversation
        const hasUnread = (data.messages || []).some(
          m => m.receiver_id === user.id && m.status !== 'READ'
        );
        if (hasUnread) {
          markAsRead(conversationId);
        }
      } catch (err) {
        if (activeConvRef.current === conversationId) {
          setError(err.message || 'Không thể tải tin nhắn.');
        }
      } finally {
        if (!silent) setLoadingMessages(false);
      }
    },
    [user?.id, markAsRead]
  );

  const loadOlderMessages = useCallback(async () => {
    if (!activeConversationId || !hasMore || !nextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const params = new URLSearchParams({ before: nextBefore, limit: '30' });
      const data = await apiCall(
        `/conversations/${activeConversationId}/messages?${params.toString()}`
      );
      if (activeConvRef.current !== activeConversationId) return;
      const older = data.messages || [];
      setMessages(prev => {
        let merged = [...prev];
        for (const msg of older) {
          merged = mergeMessage(merged, msg);
        }
        return merged;
      });
      setHasMore(Boolean(data.has_more));
      setNextBefore(data.next_before || null);
    } catch (err) {
      setError(err.message || 'Không thể tải thêm tin nhắn cũ.');
    } finally {
      setLoadingOlder(false);
    }
  }, [activeConversationId, hasMore, nextBefore, loadingOlder]);

  const startConversationWith = useCallback(
    async partnerId => {
      if (!partnerId || !user?.id || partnerId === user.id) return null;
      try {
        const data = await apiCall('/conversations', {
          method: 'POST',
          body: JSON.stringify({ partner_id: partnerId })
        });
        const conv = data.conversation;
        if (!conv) return null;
        setConversations(prev => {
          const exists = prev.some(c => c.id === conv.id);
          return sortConversations(
            exists ? prev.map(c => (c.id === conv.id ? { ...c, ...conv } : c)) : [conv, ...prev]
          );
        });
        setActiveConversationId(conv.id);
        return conv;
      } catch (err) {
        if (err.code === 'EMAIL_VERIFICATION_REQUIRED' && onRequireEmailVerification) {
          onRequireEmailVerification(err.message);
        } else {
          setError(err.message || 'Không thể bắt đầu cuộc trò chuyện.');
        }
        return null;
      }
    },
    [user?.id, onRequireEmailVerification]
  );

  // Initial conversations fetch + optional partner query auto-open
  useEffect(() => {
    if (!user?.id) {
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      return;
    }

    let cancelled = false;
    loadConversations().then(async list => {
      if (cancelled) return;
      if (initialPartnerId && initialPartnerId !== user.id) {
        const existing = list.find(c => c.partner_id === initialPartnerId);
        if (existing) {
          setActiveConversationId(existing.id);
        } else {
          await startConversationWith(initialPartnerId);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [user?.id, initialPartnerId]);

  // Load messages & join Socket.IO room when activeConversationId changes
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setHasMore(false);
      setNextBefore(null);
      return undefined;
    }

    loadMessages(activeConversationId);

    if (socket && connected) {
      socket.emit('conversation:join', { conversation_id: activeConversationId });
    }

    return () => {
      if (socket && connected) {
        socket.emit('conversation:leave', { conversation_id: activeConversationId });
      }
    };
  }, [activeConversationId, socket, connected, loadMessages]);

  // Resync conversations & active thread after reconnecting
  useEffect(() => {
    if (reconnectCount === 0 || !user?.id) return;
    loadConversations();
    if (activeConvRef.current) {
      loadMessages(activeConvRef.current, { silent: true });
    }
  }, [reconnectCount, user?.id, loadConversations, loadMessages]);

  // Socket event listeners (cleanly attached/detached once per socket instance)
  useEffect(() => {
    if (!socket || !user?.id) return undefined;

    const onPresenceSnapshot = ({ online_user_ids = [] } = {}) => {
      setOnlineIds(new Set(online_user_ids));
    };

    const onPresenceUpdate = ({ user_id, online } = {}) => {
      if (!user_id) return;
      setOnlineIds(prev => {
        const next = new Set(prev);
        if (online) next.add(user_id);
        else next.delete(user_id);
        return next;
      });
    };

    const onTypingUpdate = ({ conversation_id, user_id, is_typing } = {}) => {
      if (!conversation_id || user_id === userIdRef.current) return;
      setTypingByConv(prev => ({ ...prev, [conversation_id]: Boolean(is_typing) }));

      const existingTimer = typingTimeoutRef.current.get(conversation_id);
      if (existingTimer) clearTimeout(existingTimer);
      if (is_typing) {
        const timer = setTimeout(() => {
          setTypingByConv(prev => ({ ...prev, [conversation_id]: false }));
        }, 4000);
        typingTimeoutRef.current.set(conversation_id, timer);
      }
    };

    const onMessageNew = ({ message, conversation_id } = {}) => {
      if (!message) return;
      const convId = conversation_id || message.conversation_id;
      const isViewing = activeConvRef.current === convId;

      if (isViewing) {
        setMessages(prev => mergeMessage(prev, message));
        if (message.receiver_id === userIdRef.current) {
          markAsRead(convId);
        }
      }

      setConversations(prev => {
        const found = prev.some(c => c.id === convId);
        if (!found) {
          loadConversations();
          return prev;
        }
        return sortConversations(
          prev.map(c =>
            c.id === convId
              ? {
                  ...c,
                  last_message: message.body,
                  last_message_id: message.id,
                  last_sender_id: message.sender_id,
                  last_at: message.created_at,
                  unread_count: isViewing
                    ? 0
                    : (c.unread_count || 0) + (message.receiver_id === userIdRef.current ? 1 : 0)
                }
              : c
          )
        );
      });
    };

    const onMessageSent = ({ message, conversation_id, client_temp_id } = {}) => {
      if (!message) return;
      const convId = conversation_id || message.conversation_id;
      if (activeConvRef.current === convId) {
        setMessages(prev => mergeMessage(prev, message, client_temp_id));
      }
      setConversations(prev =>
        sortConversations(
          prev.map(c =>
            c.id === convId
              ? {
                  ...c,
                  last_message: message.body,
                  last_message_id: message.id,
                  last_sender_id: message.sender_id,
                  last_at: message.created_at
                }
              : c
          )
        )
      );
    };

    const onMessageDelivered = ({ conversation_id, message_ids = [], delivered_at } = {}) => {
      if (!message_ids.length) return;
      if (activeConvRef.current === conversation_id) {
        const idSet = new Set(message_ids);
        setMessages(prev =>
          prev.map(m =>
            idSet.has(m.id) && m.status === 'SENT'
              ? { ...m, status: 'DELIVERED', delivered_at }
              : m
          )
        );
      }
    };

    const onMessageRead = ({ conversation_id, message_ids = [], read_at } = {}) => {
      if (!message_ids.length) return;
      if (activeConvRef.current === conversation_id) {
        const idSet = new Set(message_ids);
        setMessages(prev =>
          prev.map(m => (idSet.has(m.id) ? { ...m, status: 'READ', read_at } : m))
        );
      }
    };

    const onConversationRead = ({ conversation_id } = {}) => {
      if (!conversation_id) return;
      setConversations(prev =>
        prev.map(c => (c.id === conversation_id ? { ...c, unread_count: 0 } : c))
      );
    };

    socket.on('presence:snapshot', onPresenceSnapshot);
    socket.on('presence:update', onPresenceUpdate);
    socket.on('typing:update', onTypingUpdate);
    socket.on('message:new', onMessageNew);
    socket.on('message:sent', onMessageSent);
    socket.on('message:delivered', onMessageDelivered);
    socket.on('message:read', onMessageRead);
    socket.on('conversation:read', onConversationRead);

    return () => {
      socket.off('presence:snapshot', onPresenceSnapshot);
      socket.off('presence:update', onPresenceUpdate);
      socket.off('typing:update', onTypingUpdate);
      socket.off('message:new', onMessageNew);
      socket.off('message:sent', onMessageSent);
      socket.off('message:delivered', onMessageDelivered);
      socket.off('message:read', onMessageRead);
      socket.off('conversation:read', onConversationRead);
      for (const timer of typingTimeoutRef.current.values()) {
        clearTimeout(timer);
      }
      typingTimeoutRef.current.clear();
    };
  }, [socket, user?.id, loadConversations, markAsRead]);

  // Send message with optimistic UI + server ack reconciliation
  const sendMessage = useCallback(
    async (rawBody, { existingTempId = null } = {}) => {
      const body = String(rawBody || '').trim();
      const convId = activeConvRef.current;
      if (!body || !convId || !user?.id) return false;

      const conv = conversations.find(c => c.id === convId);
      if (!conv) return false;

      const tempId = existingTempId || makeTempId();
      const optimisticMsg = {
        id: tempId,
        client_temp_id: tempId,
        conversation_id: convId,
        sender_id: user.id,
        receiver_id: conv.partner_id,
        body,
        status: 'SENT',
        local_status: 'SENDING',
        created_at: new Date().toISOString()
      };

      setMessages(prev => mergeMessage(prev, optimisticMsg, tempId));

      const markFailed = () => {
        setMessages(prev =>
          prev.map(m =>
            m.client_temp_id === tempId || m.id === tempId
              ? { ...m, local_status: 'FAILED' }
              : m
          )
        );
      };

      if (socket && connected) {
        return new Promise(resolve => {
          let settled = false;
          const timeout = setTimeout(() => {
            if (!settled) {
              settled = true;
              markFailed();
              resolve(false);
            }
          }, 8000);

          socket.emit(
            'message:send',
            { conversation_id: convId, body, client_temp_id: tempId },
            ack => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              if (ack?.ok && ack.message) {
                setMessages(prev => mergeMessage(prev, ack.message, tempId));
                setConversations(prev =>
                  sortConversations(
                    prev.map(c =>
                      c.id === convId
                        ? {
                            ...c,
                            last_message: ack.message.body,
                            last_message_id: ack.message.id,
                            last_sender_id: ack.message.sender_id,
                            last_at: ack.message.created_at
                          }
                        : c
                    )
                  )
                );
                resolve(true);
              } else {
                markFailed();
                resolve(false);
              }
            }
          );
        });
      }

      // REST fallback when socket temporarily unavailable
      try {
        const data = await apiCall('/messages', {
          method: 'POST',
          body: JSON.stringify({ conversation_id: convId, body, client_temp_id: tempId })
        });
        setMessages(prev => mergeMessage(prev, data.message, tempId));
        return true;
      } catch {
        markFailed();
        return false;
      }
    },
    [conversations, socket, connected, user?.id]
  );

  const retryMessage = useCallback(
    async msg => {
      if (!msg?.body || !msg?.client_temp_id) return false;
      return sendMessage(msg.body, { existingTempId: msg.client_temp_id });
    },
    [sendMessage]
  );

  const emitTyping = useCallback(
    isTyping => {
      if (!socket || !connected || !activeConvRef.current) return;
      socket.emit(isTyping ? 'typing:start' : 'typing:stop', {
        conversation_id: activeConvRef.current
      });
    },
    [socket, connected]
  );

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0);

  return {
    conversations: conversations.map(c => ({
      ...c,
      online: onlineIds.has(c.partner_id)
    })),
    activeConversation: activeConversation
      ? { ...activeConversation, online: onlineIds.has(activeConversation.partner_id) }
      : null,
    activeConversationId,
    setActiveConversationId,
    messages,
    hasMore,
    loadingConversations,
    loadingMessages,
    loadingOlder,
    error,
    setError,
    isPartnerTyping: Boolean(activeConversationId && typingByConv[activeConversationId]),
    totalUnread,
    loadConversations,
    loadOlderMessages,
    startConversationWith,
    sendMessage,
    retryMessage,
    emitTyping
  };
}
