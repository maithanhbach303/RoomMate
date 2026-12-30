import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CheckCheck,
  Loader2,
  MessageCircle,
  Trash2
} from 'lucide-react';
import { apiCall } from '../../lib/api';
import { formatVNShort } from '../../lib/dateTime';
import { resolveNotificationTarget } from '../../lib/notifications';

function NotificationIcon({ refType, unread }) {
  const Icon =
    refType === 'conversation'
      ? MessageCircle
      : refType === 'appointment'
        ? Calendar
        : refType === 'listing'
          ? Building2
          : Bell;

  return (
    <span
      className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
        unread ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-400'
      }`}
    >
      <Icon size={15} />
    </span>
  );
}

export default function NotificationBell({ user, socket, onNavigate, onNotify }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);

  const loadUnreadCount = useCallback(async () => {
    if (!user?.id) return;
    try {
      const data = await apiCall('/notifications/unread-count');
      setUnreadCount(data.unread_count || 0);
    } catch {
      // silent
    }
  }, [user?.id]);

  const loadLatest = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const data = await apiCall('/notifications?limit=8&page=1');
      setItems(data.notifications || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  // Fetch lightweight unread count on login / mount
  useEffect(() => {
    if (!user?.id) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    loadUnreadCount();
  }, [user?.id, loadUnreadCount]);

  // Listen for realtime notifications & unread count sync via existing Socket.IO
  useEffect(() => {
    if (!socket || !user?.id) return undefined;

    const onNotificationNew = ({ notification } = {}) => {
      if (!notification) return;
      setItems(prev => {
        if (prev.some(n => n.id === notification.id)) return prev;
        return [notification, ...prev].slice(0, 8);
      });
      onNotify?.(notification.title, 'success');
    };

    const onUnreadCount = ({ unread_count } = {}) => {
      if (typeof unread_count === 'number') {
        setUnreadCount(Math.max(0, unread_count));
      }
    };

    socket.on('notification:new', onNotificationNew);
    socket.on('notification:unread_count', onUnreadCount);
    return () => {
      socket.off('notification:new', onNotificationNew);
      socket.off('notification:unread_count', onUnreadCount);
    };
  }, [socket, user?.id, onNotify]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return undefined;
    const onClick = e => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  if (!user) return null;

  async function handleSelect(notif) {
    setOpen(false);
    if (!notif.is_read) {
      setItems(prev => prev.map(n => (n.id === notif.id ? { ...n, is_read: true } : n)));
      setUnreadCount(c => Math.max(0, c - 1));
      apiCall(`/notifications/${notif.id}/read`, { method: 'PATCH' }).catch(() => {});
    }
    onNavigate?.(resolveNotificationTarget(notif));
  }

  async function handleDelete(e, notif) {
    e.stopPropagation();
    setItems(prev => prev.filter(n => n.id !== notif.id));
    if (!notif.is_read) setUnreadCount(c => Math.max(0, c - 1));
    try {
      await apiCall(`/notifications/${notif.id}`, { method: 'DELETE' });
    } catch {
      loadLatest();
    }
  }

  async function handleMarkAllRead() {
    setItems(prev => prev.map(n => ({ ...n, is_read: true })));
    setUnreadCount(0);
    try {
      await apiCall('/notifications/read-all', { method: 'PATCH' });
    } catch {
      loadLatest();
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) loadLatest();
        }}
        className="relative rounded-xl p-2 text-slate-600 hover:bg-slate-100"
        title="Thông báo"
        aria-label="Thông báo"
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-40 w-[340px] max-w-[92vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-sm font-extrabold text-slate-900">
              Thông báo {unreadCount > 0 ? `(${unreadCount})` : ''}
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline"
              >
                <CheckCheck size={13} /> Đọc tất cả
              </button>
            )}
          </div>

          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="grid place-items-center py-10 text-slate-400">
                <Loader2 className="animate-spin text-brand-600" size={20} />
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                <Bell className="mx-auto mb-2 text-slate-300" size={24} />
                Chưa có thông báo nào.
              </div>
            ) : (
              items.map(notif => (
                <div
                  key={notif.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelect(notif)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleSelect(notif);
                  }}
                  className={`group flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 ${
                    notif.is_read ? 'bg-white' : 'bg-emerald-50/50'
                  }`}
                >
                  <NotificationIcon refType={notif.reference_type} unread={!notif.is_read} />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs leading-4 ${
                        notif.is_read
                          ? 'font-semibold text-slate-700'
                          : 'font-extrabold text-slate-900'
                      }`}
                    >
                      {notif.title}
                    </p>
                    {(notif.content || notif.body) && (
                      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                        {notif.content || notif.body}
                      </p>
                    )}
                    <p className="mt-1 text-[10px] text-slate-400">
                      {formatVNShort(notif.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {!notif.is_read && (
                      <span className="h-2 w-2 rounded-full bg-brand-600" />
                    )}
                    <button
                      type="button"
                      onClick={e => handleDelete(e, notif)}
                      aria-label="Xóa thông báo"
                      className="rounded-md p-1 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onNavigate?.('/notifications');
            }}
            className="flex w-full items-center justify-center gap-1.5 border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-bold text-brand-700 hover:bg-slate-100"
          >
            Xem tất cả thông báo <ArrowRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
