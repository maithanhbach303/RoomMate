import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  Home,
  Loader2,
  LogIn,
  MapPin,
  RefreshCw,
  X
} from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import AppointmentStatusBadge from '../components/appointments/AppointmentStatusBadge';
import { apiCall } from '../lib/api';
import { money } from '../lib/constants';
import { formatVNDateTime } from '../lib/dateTime';

const STATUS_TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'pending', label: 'Chờ xác nhận' },
  { id: 'confirmed', label: 'Đã xác nhận' },
  { id: 'reschedule_proposed', label: 'Đề xuất đổi lịch' },
  { id: 'completed', label: 'Đã hoàn thành' },
  { id: 'rejected', label: 'Đã từ chối' },
  { id: 'cancelled', label: 'Đã hủy' }
];

export default function TenantAppointmentsPage({
  user,
  socket,
  onRequireLogin,
  onNavigate,
  onNotify
}) {
  const [items, setItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const qs = statusFilter === 'all' ? '' : `?status=${statusFilter}`;
      const data = await apiCall(`/appointments/my${qs}`);
      setItems(data.appointments || []);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách lịch hẹn.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  // Refresh automatically when receiving realtime appointment notification
  useEffect(() => {
    if (!socket || !user?.id) return undefined;
    const onNotif = ({ notification } = {}) => {
      if (notification?.type?.startsWith('appointment_')) {
        load();
      }
    };
    socket.on('notification:new', onNotif);
    return () => socket.off('notification:new', onNotif);
  }, [socket, user?.id, load]);

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiCall(`/appointments/${cancelTarget.id}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ cancellation_reason: 'Người thuê chủ động hủy lịch.' })
      });
      onNotify?.('Đã hủy lịch xem phòng.', 'success');
      setCancelTarget(null);
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể hủy lịch hẹn.', 'error');
    } finally {
      setCancelling(false);
    }
  }

  async function handleAcceptReschedule(appt) {
    setBusyId(appt.id);
    try {
      await apiCall(`/appointments/${appt.id}/accept-reschedule`, { method: 'PATCH' });
      onNotify?.('Đã đồng ý với lịch xem phòng mới!', 'success');
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể chấp nhận đề xuất đổi lịch.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function handleRejectReschedule(appt) {
    setBusyId(appt.id);
    try {
      await apiCall(`/appointments/${appt.id}/reject-reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({ cancellation_reason: 'Không phù hợp thời gian đề xuất mới.' })
      });
      onNotify?.('Đã từ chối đề xuất đổi lịch và hủy lịch hẹn.', 'success');
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể từ chối đề xuất đổi lịch.', 'error');
    } finally {
      setBusyId('');
    }
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <LogIn size={26} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-900">Lịch xem phòng của bạn</h1>
          <p className="mt-2 text-sm text-slate-500">
            Đăng nhập để xem và quản lý các lịch hẹn xem phòng trọ.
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
    <section className="py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand-600">
            Người tìm trọ
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-900">
            Lịch xem phòng của tôi
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi trạng thái các buổi xem phòng (múi giờ Asia/Ho_Chi_Minh).
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </div>

      {/* Status filter tabs */}
      <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
        {STATUS_TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              statusFilter === tab.id
                ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:text-brand-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="mt-5 space-y-3">
        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map(i => (
              <div key={i} className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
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
            <Calendar size={36} className="mx-auto text-slate-300" />
            <h3 className="mt-4 text-lg font-extrabold text-slate-900">
              Chưa có lịch hẹn xem phòng nào
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Hãy khám phá phòng phù hợp và nhấn &ldquo;Đặt lịch xem phòng&rdquo; trên trang chi tiết.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-5 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700"
            >
              Khám phá phòng trọ
            </button>
          </div>
        ) : (
          items.map(appt => {
            const busy = busyId === appt.id;
            const canCancel = ['pending', 'confirmed', 'reschedule_proposed'].includes(appt.status);
            return (
              <article
                key={appt.id}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row"
              >
                <button
                  type="button"
                  onClick={() => appt.listing?.id && onNavigate(`/listings/${appt.listing.id}`)}
                  className="h-36 w-full shrink-0 overflow-hidden rounded-xl bg-[#dcece4] sm:h-28 sm:w-40"
                >
                  {appt.listing?.cover_image ? (
                    <img
                      src={appt.listing.cover_image}
                      alt={appt.listing.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full place-items-center text-brand-700/40">
                      <Home size={30} />
                    </div>
                  )}
                </button>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AppointmentStatusBadge status={appt.status} />
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <Calendar size={13} className="text-brand-600" />
                      {formatVNDateTime(appt.scheduled_at)}
                    </span>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => appt.listing?.id && onNavigate(`/listings/${appt.listing.id}`)}
                      className="text-left"
                    >
                      <h3 className="line-clamp-1 text-base font-extrabold text-slate-900 hover:text-brand-700">
                        {appt.listing?.title || 'Tin đăng không còn tồn tại'}
                      </h3>
                    </button>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                      {appt.listing?.price > 0 && (
                        <strong className="text-brand-700">{money(appt.listing.price)}/tháng</strong>
                      )}
                      <span>Chủ trọ: {appt.landlord_name}</span>
                      {appt.listing?.address && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin size={12} className="shrink-0 text-brand-600" />
                          <span className="truncate">{appt.listing.address}</span>
                        </span>
                      )}
                    </p>
                  </div>

                  {appt.message && (
                    <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      <strong>Lời nhắn của bạn:</strong> {appt.message}
                    </p>
                  )}

                  {appt.status === 'reschedule_proposed' && appt.proposed_at && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900">
                      <p className="font-bold">
                        Chủ trọ đề xuất thời gian mới: {formatVNDateTime(appt.proposed_at)}
                      </p>
                      {appt.landlord_note && <p className="mt-1">Ghi chú: {appt.landlord_note}</p>}
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAcceptReschedule(appt)}
                          className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                        >
                          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                          Đồng ý đổi lịch
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRejectReschedule(appt)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <X size={13} /> Từ chối đề xuất
                        </button>
                      </div>
                    </div>
                  )}

                  {appt.status === 'confirmed' && appt.landlord_note && (
                    <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      <strong>Ghi chú từ chủ trọ:</strong> {appt.landlord_note}
                    </p>
                  )}

                  {appt.status === 'rejected' && appt.rejection_reason && (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      <strong>Lý do từ chối:</strong> {appt.rejection_reason}
                    </p>
                  )}

                  {appt.status === 'cancelled' && appt.cancellation_reason && (
                    <p className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600">
                      <strong>Lý do hủy:</strong> {appt.cancellation_reason}
                    </p>
                  )}

                  {canCancel && (
                    <div className="flex justify-end border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setCancelTarget(appt)}
                        className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                      >
                        Hủy lịch hẹn
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Hủy lịch xem phòng?"
        description={
          cancelTarget
            ? `Bạn có chắc chắn muốn hủy lịch xem "${cancelTarget.listing?.title || ''}" lúc ${formatVNDateTime(cancelTarget.scheduled_at)}?`
            : ''
        }
        confirmLabel="Xác nhận hủy lịch"
        busy={cancelling}
        onConfirm={handleConfirmCancel}
        onCancel={() => !cancelling && setCancelTarget(null)}
      />
    </section>
  );
}
