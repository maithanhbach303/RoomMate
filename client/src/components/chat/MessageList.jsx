import React, { useEffect, useRef } from 'react';
import { ChevronUp, Loader2 } from 'lucide-react';
import MessageBubble from './MessageBubble';
import TypingIndicator from './TypingIndicator';

export default function MessageList({
  messages = [],
  currentUserId,
  partnerName,
  isPartnerTyping = false,
  hasMore = false,
  loading = false,
  loadingOlder = false,
  onLoadOlder,
  onRetry
}) {
  const containerRef = useRef(null);
  const bottomRef = useRef(null);
  const prevCountRef = useRef(0);
  const loadingOlderRef = useRef(false);

  // Smart auto-scroll: scroll to bottom on initial load, when user is near bottom, or after sending own message
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prevCount = prevCountRef.current;
    const isInitialLoad = prevCount === 0 && messages.length > 0;
    const lastMsg = messages[messages.length - 1];
    const sentByMe = lastMsg && lastMsg.sender_id === currentUserId;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;

    if (!loadingOlderRef.current && (isInitialLoad || nearBottom || sentByMe || isPartnerTyping)) {
      bottomRef.current?.scrollIntoView({ behavior: isInitialLoad ? 'auto' : 'smooth' });
    }

    prevCountRef.current = messages.length;
    loadingOlderRef.current = loadingOlder;
  }, [messages, isPartnerTyping, currentUserId, loadingOlder]);

  useEffect(() => {
    prevCountRef.current = 0;
  }, [partnerName]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-50/70">
        <Loader2 className="animate-spin text-brand-600" size={26} />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex flex-1 flex-col gap-2.5 overflow-y-auto bg-slate-50/70 p-4"
    >
      {hasMore && (
        <div className="mb-1 flex justify-center">
          <button
            type="button"
            disabled={loadingOlder}
            onClick={() => {
              loadingOlderRef.current = true;
              onLoadOlder?.();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-600 shadow-sm hover:border-brand-300 hover:text-brand-700 disabled:opacity-60"
          >
            {loadingOlder ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <ChevronUp size={14} />
            )}
            {loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
          </button>
        </div>
      )}

      {messages.length === 0 ? (
        <div className="m-auto text-center">
          <p className="text-sm font-semibold text-slate-500">
            Hãy gửi lời chào để bắt đầu trò chuyện với {partnerName || 'bạn mới'}.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Không chia sẻ mật khẩu, mã OTP hoặc thông tin ngân hàng nhạy cảm.
          </p>
        </div>
      ) : (
        messages.map(msg => (
          <MessageBubble
            key={msg.id || msg.client_temp_id}
            message={msg}
            isMine={msg.sender_id === currentUserId}
            onRetry={onRetry}
          />
        ))
      )}

      {isPartnerTyping && <TypingIndicator name={partnerName} />}
      <div ref={bottomRef} />
    </div>
  );
}
