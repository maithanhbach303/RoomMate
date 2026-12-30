import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  Loader2,
  LogIn,
  RefreshCw,
  X
} from 'lucide-react';
import AppointmentStatusBadge from '../components/appointments/AppointmentStatusBadge';
import { apiCall } from '../lib/api';
import { formatVNDateTime, getTomorrowVNDate, getVNDateParts, vnDateTimeToIso } from '../lib/dateTime';

const STATUS_TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'pending', label: 'Chờ xác nhận' },
  { id: 'confirmed', label: 'Đã xác nhận' },
  { id: 'reschedule_proposed', label: 'Đề xuất đổi lịch' },
  { id: 'completed', label: 'Đã hoàn thành' },
  { id: 'rejected', label: 'Đã từ chối' },
  { id: 'cancelled', label: 'Đã hủy' }
];

export default function LandlordAppointmentsPage({
  user,
  socket,
  onRequireLogin,
  onNavigate,
  onNotify
}) {
  const [appointments, setAppointments] = useState([]);
  const [listings, setListings] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [listingFilter, setListingFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [proposedDate, setProposedDate] = useState(getTomorrowVNDate());
  const [proposedTime, setProposedTime] = useState('10:00');
  const [rescheduleNote, setRescheduleNote] = useState('');

  const loadListings = useCallback(async () => {
    if (!user?.id) return;
    try {
      const data = await apiCall('/landlord/listings?limit=50');
      setListings(data.items || []);
    } catch {
      // ignore filter list error
    }
  }, [user?.id]);

  const loadAppointments = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (listingFilter !== 'all') params.set('listing_id', listingFilter);
      if (dateFilter) params.set('date', dateFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiCall(`/landlord/appointments${qs}`);
      setAppointments(data.appointments || []);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách lịch xem phòng.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, statusFilter, listingFilter, dateFilter]);

  useEffect(() => {
    loadListings();
  }, [loadListings]);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  // Realtime refresh when new booking/response arrives
  useEffect(() => {
    if (!socket || !user?.id) return undefined;
    const onNotif = ({ notification } = {}) => {
      if (notification?.type?.startsWith('appointment_')) {
        loadAppointments();
      }
    };
    socket.on('notification:new', onNotif);
    return () => socket.off('notification:new', onNotif);
  }, [socket, user?.id, loadAppointments]);

  async function handleConfirm(appt) {
    setBusyId(appt.id);
    try {
      await apiCall(`/landlord/appointments/${appt.id}/confirm`, {
        method: 'PATCH',
        body: JSON.stringify({})
      });
      onNotify?.('Đã xác nhận lịch xem phòng!', 'success');
      await loadAppointments();
    } catch (err) {
      onNotify?.(err.message || 'Không thể xác nhận lịch hẹn.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function handleComplete(appt) {
    setBusyId(appt.id);
    try {
      await apiCall(`/landlord/appointments/${appt.id}/complete`, { method: 'PATCH' });
      onNotify?.('Đã đánh dấu buổi xem phòng hoàn thành!', 'success');
      await loadAppointments();
    } catch (err) {
      onNotify?.(err.message || 'Không thể cập nhật trạng thái.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function submitReject(e) {
    e.preventDefault();
    if (!rejectTarget || !rejectReason.trim()) return;
    setBusyId(rejectTarget.id);
    try {
      await apiCall(`/landlord/appointments/${rejectTarget.id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ rejection_reason: rejectReason.trim() })
      });
      onNotify?.('Đã từ chối lịch xem phòng.', 'success');
      setRejectTarget(null);
      setRejectReason('');
      await loadAppointments();
    } catch (err) {
      onNotify?.(err.message || 'Không thể từ chối lịch hẹn.', 'error');
    } finally {
      setBusyId('');
    }
  }

  async function submitReschedule(e) {
    e.preventDefault();
    if (!rescheduleTarget) return;
    const proposedIso = vnDateTimeToIso(proposedDate, proposedTime);
    if (!proposedIso || new Date(proposedIso).getTime() <= Date.now()) {
      onNotify?.('Thời gian đề xuất mới phải ở trong tương lai.', 'error');
      return;
    }

    setBusyId(rescheduleTarget.id);
    try {
      await apiCall(`/landlord/appointments/${rescheduleTarget.id}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({
          proposed_at: proposedIso,
          landlord_note: rescheduleNote.trim()
        })
      });
      onNotify?.('Đã gửi đề xuất đổi lịch cho người thuê.', 'success');
      setRescheduleTarget(null);
      setRescheduleNote('');
      await loadAppointments();
    } catch (err) {
      onNotify?.(err.message || 'Không thể đề xuất đổi lịch.', 'error');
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
          <h1 className="mt-5 text-2xl font-black text-slate-900">Quản lý lịch xem phòng</h1>
          <p className="mt-2 text-sm text-slate-500">
            Vui lòng đăng nhập để quản lý các yêu cầu xem phòng của bạn.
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

  const pendingCount = appointments.filter(a => a.status === 'pending').length;
  const confirmedCount = appointments.filter(a => a.status === 'confirmed').length;
  const todayVN = getVNDateParts().dateStr;

  return (
    <section className="py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => onNavigate('/landlord/listings')}
            className="mb-2 inline-flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-brand-700"
          >
            <ArrowLeft size={16} /> Quản lý tin đăng
          </button>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Quản lý lịch xem phòng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Xác nhận, từ chối, đề xuất đổi lịch và hoàn thành các buổi xem phòng (Asia/Ho_Chi_Minh).
          </p>
        </div>
        <button
          type="button"
          onClick={loadAppointments}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </div>

      {/* KPIs */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Lịch đang hiển thị</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{appointments.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Chờ xác nhận</p>
          <p className="mt-1 text-2xl font-black text-amber-600">{pendingCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm col-span-2 sm:col-span-1">
          <p className="text-xs font-semibold text-slate-500">Đã xác nhận</p>
          <p className="mt-1 text-2xl font-black text-emerald-700">{confirmedCount}</p>
        </div>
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

      {/* Room & Date filters */}
      <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
        <select
          value={listingFilter}
          onChange={e => setListingFilter(e.target.value)}
          className="input flex-1"
        >
          <option value="all">Tất cả phòng trọ</option>
          {listings.map(l => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFilter}
            onChange={e => setDateFilter(e.target.value)}
            className="input"
            aria-label="Lọc theo ngày"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="rounded-xl border border-slate-200 p-2.5 text-slate-500 hover:bg-slate-50"
              title="Xóa lọc ngày"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Appointment list */}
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
              onClick={loadAppointments}
              className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white"
            >
              Thử lại
            </button>
          </div>
        ) : appointments.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <Calendar size={36} className="mx-auto text-slate-300" />
            <h3 className="mt-4 text-lg font-extrabold text-slate-900">
              Chưa có yêu cầu xem phòng phù hợp
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Các yêu cầu đặt lịch từ người thuê sẽ hiển thị tại đây.
            </p>
          </div>
        ) : (
          appointments.map(appt => {
            const busy = busyId === appt.id;
            return (
              <article
                key={appt.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AppointmentStatusBadge status={appt.status} />
                    <span className="text-sm font-extrabold text-slate-900">
                      {appt.tenant_name}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Calendar size={14} className="text-brand-600" />
                    {formatVNDateTime(appt.scheduled_at)}
                  </span>
                </div>

                <p className="mt-2 text-sm font-bold text-brand-700">
                  Phòng: {appt.listing?.title || 'Tin đăng đã bị xóa'}
                </p>

                {appt.message && (
                  <p className="mt-2 rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                    <strong>Lời nhắn người thuê:</strong> {appt.message}
                  </p>
                )}

                {appt.status === 'reschedule_proposed' && appt.proposed_at && (
                  <p className="mt-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800">
                    Đã đề xuất đổi sang: {formatVNDateTime(appt.proposed_at)}
                    {appt.landlord_note ? ` — Ghi chú: ${appt.landlord_note}` : ''}
                  </p>
                )}

                {appt.status === 'rejected' && appt.rejection_reason && (
                  <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
                    <strong>Lý do từ chối:</strong> {appt.rejection_reason}
                  </p>
                )}

                {appt.status === 'cancelled' && appt.cancellation_reason && (
                  <p className="mt-2 rounded-xl bg-slate-100 px-3.5 py-2 text-xs text-slate-600">
                    <strong>Lý do hủy:</strong> {appt.cancellation_reason}
                  </p>
                )}

                {/* Landlord actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  {appt.status === 'pending' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleConfirm(appt)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Xác nhận lịch
                    </button>
                  )}

                  {['pending', 'confirmed', 'reschedule_proposed'].includes(appt.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRescheduleTarget(appt);
                        setProposedDate(getTomorrowVNDate());
                        setProposedTime('10:00');
                        setRescheduleNote(appt.landlord_note || '');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <Clock size={14} /> Đề xuất đổi lịch
                    </button>
                  )}

                  {appt.status === 'confirmed' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleComplete(appt)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                    >
                      <CheckCheck size={14} /> Đánh dấu hoàn thành
                    </button>
                  )}

                  {['pending', 'confirmed', 'reschedule_proposed'].includes(appt.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRejectTarget(appt);
                        setRejectReason('');
                      }}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <X size={14} /> Từ chối
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setRejectTarget(null);
          }}
        >
          <form
            onSubmit={submitReject}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-lg font-black text-slate-900">Từ chối lịch xem phòng</h3>
            <p className="mt-1 text-xs text-slate-500">
              Vui lòng nhập lý do để người thuê {rejectTarget.tenant_name} nắm được thông tin.
            </p>
            <textarea
              required
              rows={3}
              maxLength={1000}
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
              placeholder="Ví dụ: Khung giờ này mình có việc bận, bạn vui lòng đặt lại buổi chiều nhé."
              className="input mt-4"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id || !rejectReason.trim()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Xác nhận từ chối
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setRescheduleTarget(null);
          }}
        >
          <form
            onSubmit={submitReschedule}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-lg font-black text-slate-900">Đề xuất đổi lịch xem phòng</h3>
            <p className="mt-1 text-xs text-slate-500">
              Chọn ngày giờ mới (GMT+7) gửi tới {rescheduleTarget.tenant_name}.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">Ngày mới</span>
                <input
                  type="date"
                  required
                  min={todayVN}
                  value={proposedDate}
                  onChange={e => setProposedDate(e.target.value)}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">Giờ mới</span>
                <input
                  type="time"
                  required
                  value={proposedTime}
                  onChange={e => setProposedTime(e.target.value)}
                  className="input"
                />
              </label>
            </div>
            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-bold text-slate-600">Ghi chú (tùy chọn)</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={rescheduleNote}
                onChange={e => setRescheduleNote(e.target.value)}
                placeholder="Ghi chú thêm cho người thuê..."
                className="input"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busyId === rescheduleTarget.id}
                className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                Gửi đề xuất
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
