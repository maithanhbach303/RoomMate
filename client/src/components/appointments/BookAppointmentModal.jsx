import React, { useEffect, useState } from 'react';
import { AlertCircle, Calendar, Clock, Loader2, MapPin, X } from 'lucide-react';
import { apiCall } from '../../lib/api';
import { buildFullAddress, money } from '../../lib/constants';
import { getTomorrowVNDate, getVNDateParts, vnDateTimeToIso } from '../../lib/dateTime';

export default function BookAppointmentModal({
  open,
  listing,
  onClose,
  onBooked
}) {
  const [date, setDate] = useState(getTomorrowVNDate());
  const [time, setTime] = useState('09:00');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setDate(getTomorrowVNDate());
    setTime('09:00');
    setMessage('');
    setError('');
  }, [open, listing?.id]);

  if (!open || !listing) return null;

  const todayVN = getVNDateParts().dateStr;
  const fullAddr = buildFullAddress(listing);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const scheduledIso = vnDateTimeToIso(date, time);
    if (!scheduledIso) {
      setError('Vui lòng chọn ngày và giờ hợp lệ.');
      return;
    }
    if (new Date(scheduledIso).getTime() <= Date.now()) {
      setError('Thời gian xem phòng phải ở trong tương lai.');
      return;
    }

    setBusy(true);
    try {
      const data = await apiCall('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          listing_id: listing.id,
          scheduled_at: scheduledIso,
          message: message.trim()
        })
      });
      onBooked?.(data.appointment);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Không thể đặt lịch xem phòng.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={e => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-brand-600">
              Lịch xem phòng
            </p>
            <h2 className="mt-1 text-xl font-black text-slate-900">Đặt lịch xem phòng</h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X size={19} />
          </button>
        </div>

        {/* Listing summary */}
        <div className="mt-4 flex gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3">
          {listing.cover_image && (
            <img
              src={listing.cover_image}
              alt={listing.title}
              className="h-16 w-20 shrink-0 rounded-xl object-cover"
            />
          )}
          <div className="min-w-0">
            <p className="line-clamp-1 text-sm font-extrabold text-slate-900">{listing.title}</p>
            <p className="mt-0.5 text-sm font-black text-brand-700">
              {money(listing.price)}
              <span className="text-xs font-medium text-slate-400">/tháng</span>
            </p>
            {fullAddr && (
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500">
                <MapPin size={12} className="shrink-0 text-brand-600" />
                <span className="truncate">{fullAddr}</span>
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                <Calendar size={14} className="text-brand-600" /> Ngày xem phòng
              </span>
              <input
                type="date"
                required
                min={todayVN}
                value={date}
                disabled={busy}
                onChange={e => setDate(e.target.value)}
                className="input"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                <Clock size={14} className="text-brand-600" /> Giờ hẹn (GMT+7)
              </span>
              <input
                type="time"
                required
                value={time}
                disabled={busy}
                onChange={e => setTime(e.target.value)}
                className="input"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-slate-700">
              Lời nhắn cho chủ trọ <span className="font-normal text-slate-400">(tùy chọn)</span>
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              value={message}
              disabled={busy}
              onChange={e => setMessage(e.target.value)}
              placeholder="Ví dụ: Em muốn qua xem phòng và hỏi thêm về chỗ gửi xe..."
              className="input"
            />
          </label>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <p className="text-xs text-slate-500">
            Lịch hẹn sẽ ở trạng thái <strong>Chờ xác nhận</strong> cho đến khi chủ trọ phản hồi. Múi giờ: Asia/Ho_Chi_Minh (GMT+7).
          </p>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              Gửi yêu cầu đặt lịch
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
