import React from 'react';
import { AlertCircle, Check, CheckCheck, Clock, RotateCcw } from 'lucide-react';

function formatMessageTime(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit'
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function MessageBubble({ message, isMine, onRetry }) {
  const isSending = message.local_status === 'SENDING';
  const isFailed = message.local_status === 'FAILED';
  const status = message.status || 'SENT';

  const renderStatus = () => {
    if (!isMine) return null;
    if (isSending) {
      return (
        <span className="inline-flex items-center gap-0.5" title="Đang gửi">
          <Clock size={11} />
        </span>
      );
    }
    if (isFailed) {
      return (
        <span className="inline-flex items-center gap-0.5 text-rose-200" title="Gửi thất bại">
          <AlertCircle size={11} /> Lỗi
        </span>
      );
    }
    if (status === 'READ') {
      return (
        <span className="inline-flex items-center gap-0.5 text-emerald-100" title="Đã xem">
          <CheckCheck size={13} /> Đã xem
        </span>
      );
    }
    if (status === 'DELIVERED') {
      return (
        <span className="inline-flex items-center gap-0.5 text-emerald-100/90" title="Đã nhận">
          <CheckCheck size={13} />
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 text-emerald-100/80" title="Đã gửi">
        <Check size={12} />
      </span>
    );
  };

  return (
    <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
      <div
        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-sm sm:max-w-[72%] ${
          isMine
            ? isFailed
              ? 'bg-rose-600 text-white'
              : 'bg-brand-600 text-white'
            : 'border border-slate-100 bg-white text-slate-800'
        }`}
      >
        <p className="whitespace-pre-wrap break-words leading-6">{message.body}</p>
        <div
          className={`mt-1 flex items-center gap-1.5 text-[10px] ${
            isMine ? 'justify-end text-emerald-100/90' : 'text-slate-400'
          }`}
        >
          <span>{formatMessageTime(message.created_at)}</span>
          {renderStatus()}
        </div>
      </div>

      {isFailed && onRetry && (
        <button
          type="button"
          onClick={() => onRetry(message)}
          className="mt-1 inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100"
        >
          <RotateCcw size={12} /> Gửi lại
        </button>
      )}
    </div>
  );
}
