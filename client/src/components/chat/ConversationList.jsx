import React, { useMemo, useState } from 'react';
import { Loader2, MessageCircle, RefreshCw, Search } from 'lucide-react';
import ConversationItem from './ConversationItem';

export default function ConversationList({
  conversations = [],
  activeConversationId,
  currentUserId,
  loading = false,
  error = '',
  onSelect,
  onRetry
}) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      c =>
        (c.partner_name || '').toLowerCase().includes(q) ||
        (c.last_message || '').toLowerCase().includes(q)
    );
  }, [conversations, search]);

  return (
    <aside className="flex h-full flex-col border-slate-100 bg-white md:border-r">
      <div className="border-b border-slate-100 p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Hội thoại ({conversations.length})
          </span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              title="Làm mới danh sách"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-brand-700"
            >
              <RefreshCw size={14} />
            </button>
          )}
        </div>
        <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <Search size={15} className="shrink-0 text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Tìm người trò chuyện..."
            className="w-full bg-transparent text-xs outline-none placeholder:text-slate-400"
          />
        </label>
      </div>

      <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
        {loading ? (
          <div className="grid place-items-center py-14 text-slate-400">
            <Loader2 className="animate-spin text-brand-600" size={24} />
          </div>
        ) : error && conversations.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-xs font-semibold text-rose-600">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white"
              >
                Thử lại
              </button>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-5 py-14 text-center text-sm text-slate-500">
            <MessageCircle className="mx-auto mb-2 text-slate-300" size={28} />
            <p className="font-semibold text-slate-600">
              {search ? 'Không tìm thấy hội thoại' : 'Chưa có cuộc trò chuyện nào'}
            </p>
            {!search && (
              <p className="mt-1 text-xs text-slate-400">
                Nhấn &ldquo;Nhắn tin trong RoomMate&rdquo; ở trang chi tiết phòng để bắt đầu.
              </p>
            )}
          </div>
        ) : (
          filtered.map(conv => (
            <ConversationItem
              key={conv.id}
              conversation={conv}
              selected={conv.id === activeConversationId}
              currentUserId={currentUserId}
              onSelect={onSelect}
            />
          ))
        )}
      </div>
    </aside>
  );
}
