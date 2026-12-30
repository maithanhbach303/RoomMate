import React, { useCallback, useEffect, useState } from 'react';
import { Check, Inbox, Loader2, X } from 'lucide-react';
import RoommateSubNav from '../components/roommate/RoommateSubNav';
import { apiCall } from '../lib/api';
import { formatVnd } from '../lib/constants';

const STATUS_LABEL = {
  pending: 'Đang chờ',
  accepted: 'Đã chấp nhận',
  rejected: 'Đã từ chối',
  cancelled: 'Đã hủy'
};

export default function RoommateRequestsPage({ user, onNavigate, onRequireAuth, onNotify }) {
  const [tab, setTab] = useState('received');
  const [received, setReceived] = useState([]);
  const [sent, setSent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [r, s] = await Promise.all([
        apiCall('/roommate/requests/received'),
        apiCall('/roommate/requests/sent')
      ]);
      setReceived(r.items || []);
      setSent(s.items || []);
    } catch (err) {
      onNotify?.(err.message || 'Không thể tải danh sách lời mời.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (id, action) => {
    setBusyId(id);
    try {
      await apiCall(`/roommate/requests/${id}/${action}`, { method: 'PATCH' });
      onNotify?.(
        action === 'accept'
          ? 'Đã chấp nhận kết nối! Giờ hai bạn có thể trò chuyện.'
          : action === 'reject'
            ? 'Đã từ chối lời mời.'
            : 'Đã hủy lời mời.'
      );
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể xử lý lời mời.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const list = tab === 'received' ? received : sent;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Lời mời kết nối</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">Quản lý lời mời bạn đã nhận và đã gửi.</p>

      <RoommateSubNav activePath="/roommate-finder/requests" onNavigate={onNavigate} />

      {!user ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Đăng nhập để xem lời mời
          </button>
        </div>
      ) : (
        <>
          <div className="mb-4 flex gap-2">
            {[
              ['received', `Đã nhận (${received.length})`],
              ['sent', `Đã gửi (${sent.length})`]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  tab === key
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-12 text-slate-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
              Đang tải...
            </div>
          ) : list.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <Inbox className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">
                {tab === 'received' ? 'Chưa có lời mời kết nối nào.' : 'Bạn chưa gửi lời mời nào.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {list.map(req => (
                <div
                  key={req.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => req.partner_profile_id && onNavigate(`/roommate-finder/profile/${req.partner_profile_id}`)}
                        className="text-base font-bold text-slate-900 hover:text-teal-700"
                      >
                        {req.partner_name}
                      </button>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                        {STATUS_LABEL[req.status] || req.status}
                      </span>
                    </div>
                    {req.partner_area && (
                      <p className="mt-1 text-xs text-slate-500">
                        {req.partner_area}
                        {req.partner_budget_max > 0
                          ? ` • ${formatVnd(req.partner_budget_min)} – ${formatVnd(req.partner_budget_max)}`
                          : ''}
                      </p>
                    )}
                    {req.message && <p className="mt-2 text-sm text-slate-700">“{req.message}”</p>}
                  </div>

                  {req.status === 'pending' && (
                    <div className="flex shrink-0 gap-2">
                      {tab === 'received' ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => act(req.id, 'accept')}
                            className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Chấp nhận
                          </button>
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => act(req.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          >
                            <X className="h-3.5 w-3.5" />
                            Từ chối
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => act(req.id, 'cancel')}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                        >
                          Hủy lời mời
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
