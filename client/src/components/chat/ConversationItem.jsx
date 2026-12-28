import React from 'react';
import OnlineStatus from './OnlineStatus';

function formatShortTime(iso) {
  if (!iso) return '';
  try {
    const date = new Date(iso);
    const now = new Date();
    const sameDay =
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear();

    if (sameDay) {
      return new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(date);
    }
    return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' }).format(date);
  } catch {
    return '';
  }
}

export default function ConversationItem({ conversation, selected, currentUserId, onSelect }) {
  const unread = Number(conversation.unread_count || 0);
  const initial = (conversation.partner_name || 'R').slice(0, 1).toUpperCase();
  const lastPreview = conversation.last_message
    ? conversation.last_sender_id === currentUserId
      ? `Bạn: ${conversation.last_message}`
      : conversation.last_message
    : 'Chưa có tin nhắn';

  return (
    <button
      type="button"
      onClick={() => onSelect(conversation)}
      className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition ${
        selected ? 'bg-brand-50/90' : 'hover:bg-slate-50'
      }`}
    >
      <div className="relative shrink-0">
        <div className="grid h-11 w-11 place-items-center rounded-full bg-brand-600 text-sm font-black text-white">
          {initial}
        </div>
        <span className="absolute -bottom-0.5 -right-0.5">
          <OnlineStatus online={conversation.online} />
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className={`truncate text-sm ${unread > 0 ? 'font-extrabold text-slate-950' : 'font-bold text-slate-900'}`}>
            {conversation.partner_name}
          </p>
          <span className="shrink-0 text-[10px] font-medium text-slate-400">
            {formatShortTime(conversation.last_at)}
          </span>
        </div>

        <div className="mt-1 flex items-center justify-between gap-2">
          <p
            className={`truncate text-xs ${
              unread > 0 ? 'font-semibold text-slate-800' : 'text-slate-500'
            }`}
          >
            {lastPreview}
          </p>
          {unread > 0 && (
            <span className="grid h-5 min-w-[20px] shrink-0 place-items-center rounded-full bg-brand-600 px-1.5 text-[10px] font-extrabold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
