import React from 'react';

export default function TypingIndicator({ name = 'Người dùng' }) {
  return (
    <div className="flex items-center gap-2 px-1 py-1 text-xs font-medium text-slate-500">
      <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1.5 shadow-sm">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500 [animation-delay:-0.2s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500 [animation-delay:-0.1s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500" />
      </span>
      <span className="truncate">{name} đang nhập...</span>
    </div>
  );
}
