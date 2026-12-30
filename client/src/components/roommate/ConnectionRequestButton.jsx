import React, { useState } from 'react';
import { Check, Clock, Loader2, MessageCircle, UserPlus } from 'lucide-react';
import { apiCall } from '../../lib/api';

export default function ConnectionRequestButton({
  profile,
  user,
  onRequireAuth,
  onNavigate,
  onNotify,
  onStatusChange
}) {
  const [busy, setBusy] = useState(false);

  if (!profile || (user && user.id === profile.user_id)) return null;

  const status = profile.connection_status || 'none';

  const handleSend = async e => {
    e?.stopPropagation?.();
    if (!user) {
      onRequireAuth?.();
      return;
    }
    setBusy(true);
    try {
      const data = await apiCall('/roommate/requests', {
        method: 'POST',
        body: JSON.stringify({ receiver_id: profile.user_id })
      });
      onNotify?.('Đã gửi lời mời kết nối!');
      onStatusChange?.('sent_pending', data.request?.id || null);
    } catch (err) {
      onNotify?.(err.message || 'Không thể gửi lời mời.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async e => {
    e?.stopPropagation?.();
    if (!profile.request_id) return;
    setBusy(true);
    try {
      const data = await apiCall(`/roommate/requests/${profile.request_id}/accept`, {
        method: 'PATCH'
      });
      onNotify?.('Đã chấp nhận kết nối! Giờ hai bạn có thể trò chuyện.');
      onStatusChange?.('connected', null, data.conversation_id || null);
    } catch (err) {
      onNotify?.(err.message || 'Không thể chấp nhận lời mời.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (status === 'connected') {
    return (
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          onNavigate?.(`/messages?partner=${profile.user_id}`);
        }}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        Nhắn tin
      </button>
    );
  }

  if (status === 'sent_pending') {
    return (
      <span className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-700">
        <Clock className="h-3.5 w-3.5" />
        Đã gửi lời mời
      </span>
    );
  }

  if (status === 'received_pending') {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={handleAccept}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
        Chấp nhận
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleSend}
      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
      Kết nối
    </button>
  );
}
