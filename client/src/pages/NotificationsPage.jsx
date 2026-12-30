import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  LogIn,
  MessageCircle,
  RefreshCw,
  Trash2
} from 'lucide-react';
import { apiCall } from '../lib/api';
import { formatVNDateTime } from '../lib/dateTime';
import { getNotificationCategoryLabel, resolveNotificationTarget } from '../lib/notifications';

const FILTER_TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'unread', label: 'Chưa đọc' },
  { id: 'message', label: 'Tin nhắn' },
  { id: 'appointment', label: 'Lịch hẹn' },
  { id: 'listing', label: 'Tin đăng' }
];

function CategoryIcon({ refType, unread }) {
  const Icon =
    refType === 'conversation'
      ? MessageCircle
      : refType === 'appointment'
        ? Calendar
        : refType === 'listing'
          ? Building2
          : Bell;

  return (
    <div
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${
        unread ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-400'
      }`}
    >
      <Icon size={20} />
    </div>
  );
}

export default function NotificationsPage({
  user,
  socket,
  onRequireLogin,
  onNavigate,
  onNotify
}) {
  const [items, setItems] = useState([]);
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        category,
        page: String(page),
        limit: '15'
      });
      const data = await apiCall(`/notifications?${params.toString()}`);
      setItems(data.notifications || []);
      setPages(data.pages || 1);
      setTotal(data.total || 0);
      setUnreadCount(data.unread_count || 0);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách thông báo.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, category, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime updates via existing Socket.IO
  useEffect(() => {
    if (!socket || !user?.id) return undefined;
    const onNew = () => load();
    const onUnread = ({ unread_count } = {}) => {
      if (typeof unread_count === 'number') setUnreadCount(Math.max(0, unread_count));
    };
    socket.on('notification:new', onNew);
    socket.on('notification:unread_count', onUnread);
    return () => {
      socket.off('notification:new', onNew);
      socket.off('notification:unread_count', onUnread);
    };
  }, [socket, user?.id, load]);

  async function handleMarkRead(notif, e) {
    e?.stopPropagation();
    if (notif.is_read) return;
    setItems(prev => prev.map(n => (n.id === notif.id ? { ...n, is_read: true } : n)));
    setUnreadCount(c => Math.max(0, c - 1));
    try {
      await apiCall(`/notifications/${notif.id}/read`, { method: 'PATCH' });
    } catch (err) {
      onNotify?.(err.message || 'Không thể cập nhật thông báo.', 'error');
      load();
    }
  }

  async function handleMarkAllRead() {
    try {
      await apiCall('/notifications/read-all', { method: 'PATCH' });
      onNotify?.('Đã đánh dấu tất cả thông báo là đã đọc.', 'success');
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể đánh dấu đã đọc.', 'error');
    }
  }

  async function handleDelete(notif, e) {
    e.stopPropagation();
    try {
      await apiCall(`/notifications/${notif.id}`, { method: 'DELETE' });
      onNotify?.('Đã xóa thông báo.', 'success');
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể xóa thông báo.', 'error');
    }
  }

  async function handleOpen(notif) {
    if (!notif.is_read) {
      await apiCall(`/notifications/${notif.id}/read`, { method: 'PATCH' }).catch(() => {});
    }
    onNavigate?.(resolveNotificationTarget(notif));
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <LogIn size={26} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-900">Trung tâm thông báo</h1>
          <p className="mt-2 text-sm text-slate-500">
            Đăng nhập để xem toàn bộ thông báo tin nhắn, lịch hẹn và tin đăng của bạn.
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
    <section className="mx-auto max-w-4xl py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand-600">
            Hoạt động của bạn
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-900">
            Trung tâm thông báo
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {unreadCount > 0
              ? `Bạn có ${unreadCount} thông báo chưa đọc.`
              : 'Tất cả thông báo đã được đọc.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-xs font-bold text-brand-700 hover:bg-brand-100"
            >
              <CheckCheck size={15} /> Đọc tất cả
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={14} /> Làm mới
          </button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
        {FILTER_TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setCategory(tab.id);
              setPage(1);
            }}
            className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              category === tab.id
                ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:text-brand-700'
            }`}
          >
            {tab.label}
            {tab.id === 'unread' && unreadCount > 0 && (
              <span
                className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                  category === 'unread' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
                }`}
              >
                {unreadCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="mt-5 space-y-2.5">
        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-3xl border border-rose-200 bg-rose-50 p-8 text-center">
            <AlertCircle className="mx-auto text-rose-500" size={28} />
            <p className="mt-2 text-sm font-bold text-rose-700">{error}</p>
            <button
              type="button"
              onClick={load}
              className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white"
            >
              Thử lại
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <Bell size={36} className="mx-auto text-slate-300" />
            <h3 className="mt-4 text-lg font-extrabold text-slate-900">
              Không có thông báo nào
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Khi có tin nhắn, lịch hẹn xem phòng hoặc cập nhật tin đăng mới, chúng sẽ hiển thị tại đây.
            </p>
          </div>
        ) : (
          items.map(notif => (
            <article
              key={notif.id}
              onClick={() => handleOpen(notif)}
              className={`flex cursor-pointer flex-col gap-3 rounded-2xl border p-4 transition sm:flex-row sm:items-start ${
                notif.is_read
                  ? 'border-slate-200 bg-white hover:border-slate-300'
                  : 'border-emerald-200 bg-emerald-50/40 hover:border-brand-300'
              }`}
            >
              <CategoryIcon refType={notif.reference_type} unread={!notif.is_read} />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    {getNotificationCategoryLabel(notif.reference_type)}
                  </span>
                  {!notif.is_read && (
                    <span className="h-2 w-2 rounded-full bg-brand-600" aria-label="Chưa đọc" />
                  )}
                  <span className="text-xs text-slate-400">
                    {formatVNDateTime(notif.created_at)}
                  </span>
                </div>

                <h3
                  className={`mt-1.5 text-sm ${
                    notif.is_read ? 'font-bold text-slate-800' : 'font-black text-slate-950'
                  }`}
                >
                  {notif.title}
                </h3>

                {(notif.content || notif.body) && (
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {notif.content || notif.body}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:shrink-0">
                {!notif.is_read && (
                  <button
                    type="button"
                    onClick={e => handleMarkRead(notif, e)}
                    title="Đánh dấu đã đọc"
                    className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                  >
                    <Check size={13} /> Đã đọc
                  </button>
                )}
                <button
                  type="button"
                  onClick={e => handleDelete(notif, e)}
                  title="Xóa thông báo"
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 size={13} /> Xóa
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <span className="text-xs text-slate-500">
            Trang <strong>{page}</strong> / {pages} ({total} thông báo)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Trước
            </button>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage(p => Math.min(pages, p + 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40"
            >
              Sau <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
