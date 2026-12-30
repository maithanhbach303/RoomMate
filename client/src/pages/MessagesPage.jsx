import React, { useEffect } from 'react';
import { LogIn, Wifi, WifiOff } from 'lucide-react';
import ChatLayout from '../components/chat/ChatLayout';
import ChatWindow from '../components/chat/ChatWindow';
import ConversationList from '../components/chat/ConversationList';
import { useChat } from '../hooks/useChat';

export default function MessagesPage({
  user,
  socket,
  connected = false,
  connectionStatus = 'disconnected',
  reconnectCount = 0,
  initialPartnerId = null,
  onClearInitialPartner,
  onRequireLogin,
  onRequireEmailVerification,
  onNotify
}) {
  const chat = useChat({
    user,
    socket,
    connected,
    reconnectCount,
    initialPartnerId,
    onRequireEmailVerification
  });

  useEffect(() => {
    if (chat.error) {
      onNotify?.(chat.error, 'error');
    }
  }, [chat.error, onNotify]);

  // Clear ?partner= once opened so refreshing/back-button stays clean
  useEffect(() => {
    if (initialPartnerId && chat.activeConversationId && onClearInitialPartner) {
      onClearInitialPartner();
    }
  }, [initialPartnerId, chat.activeConversationId, onClearInitialPartner]);

  if (!user) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <LogIn size={26} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-900">Hộp thư RoomMate</h1>
          <p className="mt-2 text-sm text-slate-500">
            Đăng nhập để nhắn tin thời gian thực với chủ trọ và người tìm trọ.
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-6 rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
          >
            Đăng nhập ngay
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="py-6 sm:py-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand-600">
            Liên lạc thời gian thực
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-900">Tin nhắn</h1>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
            connected
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : connectionStatus === 'connecting' || connectionStatus === 'reconnecting'
                ? 'border-amber-200 bg-amber-50 text-amber-700'
                : 'border-slate-200 bg-slate-100 text-slate-500'
          }`}
        >
          {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
          {connected
            ? 'Đã kết nối'
            : connectionStatus === 'reconnecting'
              ? 'Đang kết nối lại...'
              : connectionStatus === 'connecting'
                ? 'Đang kết nối...'
                : 'Ngoại tuyến'}
        </span>
      </div>

      <ChatLayout
        showChatOnMobile={Boolean(chat.activeConversationId)}
        sidebar={
          <ConversationList
            conversations={chat.conversations}
            activeConversationId={chat.activeConversationId}
            currentUserId={user.id}
            loading={chat.loadingConversations}
            error={chat.error}
            onSelect={conv => chat.setActiveConversationId(conv.id)}
            onRetry={chat.loadConversations}
          />
        }
        main={
          <ChatWindow
            conversation={chat.activeConversation}
            currentUserId={user.id}
            messages={chat.messages}
            connectionStatus={connectionStatus}
            hasMore={chat.hasMore}
            loadingMessages={chat.loadingMessages}
            loadingOlder={chat.loadingOlder}
            isPartnerTyping={chat.isPartnerTyping}
            onBack={() => chat.setActiveConversationId(null)}
            onLoadOlder={chat.loadOlderMessages}
            onSend={chat.sendMessage}
            onRetry={chat.retryMessage}
            onTyping={chat.emitTyping}
          />
        }
      />
    </section>
  );
}
