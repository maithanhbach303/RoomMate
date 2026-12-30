import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Calendar, CheckCheck, Loader2 } from 'lucide-react';
import { apiCall } from '../../lib/api';
import { formatVNShort } from '../../lib/dateTime';

export default function NotificationBell({ user, socket, onNavigate, onNotify }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);

  const loadNotifications = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const data = await apiCall('/notifications?limit=25');
      setItems(data.notifications || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    loadNotifications();
  }, [user?.id, loadNotifications]);

  // Listen for realtime notifications via existing Socket.IO connection
  useEffect(() => {
    if (!socket || !user?.id) return undefined;

    const onNotificationNew = ({ notification } = {}) => {
      if (!notification) return;
      setItems(prev => (prev.some(n => n.id === notification.id) ? prev : [notification, ...prev]));
      setUnreadCount(c => c + 1);
      onNotify?.(notification.title, 'success');
    };

    socket.on('notification:new', onNotificationNew);
    return () => socket.off('notification:new', onNotificationNew);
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
    if (notif.data?.role === 'landlord') {
      onNavigate?.('/landlord/appointments');
    } else if (notif.data?.role === 'tenant') {
      onNavigate?.('/appointments');
    }
  }

  async function handleMarkAllRead() {
    setItems(prev => prev.map(n => ({ ...n, is_read: true })));
    setUnreadCount(0);
    try {
      await apiCall('/notifications/read-all', { method: 'PATCH' });
    } catch {
      loadNotifications();
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen(o => !o);
          if (!open) loadNotifications();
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
        <div className="absolute right-0 top-12 z-40 w-[330px] max-w-[90vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-sm font-extrabold text-slate-900">Thông báo</span>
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
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => handleSelect(notif)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 ${
                    notif.is_read ? 'bg-white' : 'bg-emerald-50/50'
                  }`}
                >
                  <span
                    className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                      notif.is_read
                        ? 'bg-slate-100 text-slate-400'
                        : 'bg-brand-100 text-brand-700'
                    }`}
                  >
                    <Calendar size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs leading-4 ${
                        notif.is_read ? 'font-semibold text-slate-700' : 'font-extrabold text-slate-900'
                      }`}
                    >
                      {notif.title}
                    </p>
                    {notif.body && (
                      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                        {notif.body}
                      </p>
                    )}
                    <p className="mt-1 text-[10px] text-slate-400">
                      {formatVNShort(notif.created_at)}
                    </p>
                  </div>
                  {!notif.is_read && (
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
