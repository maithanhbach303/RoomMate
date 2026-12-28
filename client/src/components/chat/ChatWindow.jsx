import React from 'react';
import { ArrowLeft, MessageCircle, WifiOff } from 'lucide-react';
import MessageInput from './MessageInput';
import MessageList from './MessageList';
import OnlineStatus from './OnlineStatus';

export default function ChatWindow({
  conversation,
  currentUserId,
  messages = [],
  connectionStatus = 'connected',
  hasMore = false,
  loadingMessages = false,
  loadingOlder = false,
  isPartnerTyping = false,
  onBack,
  onLoadOlder,
  onSend,
  onRetry,
  onTyping
}) {
  if (!conversation) {
    return (
      <div className="hidden flex-1 flex-col items-center justify-center bg-slate-50/60 p-8 text-center md:flex">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-brand-700">
          <MessageCircle size={28} />
        </div>
        <h3 className="mt-4 text-base font-extrabold text-slate-800">
          Chọn một cuộc trò chuyện
        </h3>
        <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">
          Trao đổi trực tiếp với chủ trọ hoặc người tìm trọ theo thời gian thực ngay trên RoomMate.
        </p>
      </div>
    );
  }

  const reconnecting = connectionStatus === 'reconnecting' || connectionStatus === 'error';
  const sendDisabled = reconnecting;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-white">
      {/* Header */}
      <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Quay lại danh sách hội thoại"
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 md:hidden"
          >
            <ArrowLeft size={19} />
          </button>
        )}

        <div className="relative shrink-0">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-brand-600 text-sm font-black text-white">
            {(conversation.partner_name || 'R').slice(0, 1).toUpperCase()}
          </div>
          <span className="absolute -bottom-0.5 -right-0.5">
            <OnlineStatus online={conversation.online} size="xs" />
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold text-slate-900">
            {conversation.partner_name}
          </p>
          {isPartnerTyping ? (
            <p className="text-[11px] font-semibold text-brand-600">Đang nhập tin nhắn...</p>
          ) : (
            <OnlineStatus online={conversation.online} showLabel size="xs" />
          )}
        </div>
      </header>

      {/* Reconnecting banner */}
      {reconnecting && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800">
          <WifiOff size={14} />
          <span>
            {connectionStatus === 'error'
              ? 'Không thể kết nối máy chủ chat. Đang thử lại...'
              : 'Mất kết nối. Đang kết nối lại...'}
          </span>
        </div>
      )}

      {/* Messages */}
      <MessageList
        messages={messages}
        currentUserId={currentUserId}
        partnerName={conversation.partner_name}
        isPartnerTyping={isPartnerTyping}
        hasMore={hasMore}
        loading={loadingMessages}
        loadingOlder={loadingOlder}
        onLoadOlder={onLoadOlder}
        onRetry={onRetry}
      />

      {/* Composer */}
      <MessageInput
        disabled={sendDisabled}
        onSend={onSend}
        onTyping={onTyping}
      />
    </div>
  );
}
