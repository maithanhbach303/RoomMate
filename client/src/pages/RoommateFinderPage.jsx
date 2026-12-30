import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Plus, Users } from 'lucide-react';
import RoommateFilter from '../components/roommate/RoommateFilter';
import RoommateProfileCard from '../components/roommate/RoommateProfileCard';
import RoommateSubNav from '../components/roommate/RoommateSubNav';
import { apiCall } from '../lib/api';

const EMPTY_FILTERS = {
  q: '',
  city: '',
  district: '',
  search_mode: '',
  gender: 'all',
  minBudget: '',
  maxBudget: '',
  smoking: '',
  pets: '',
  schedule: ''
};

export default function RoommateFinderPage({ user, onNavigate, onRequireAuth, onNotify }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (activeFilters, targetPage) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(targetPage));
      qs.set('limit', '12');
      Object.entries(activeFilters).forEach(([k, v]) => {
        if (v && v !== 'all') qs.set(k, String(v));
      });
      const data = await apiCall(`/roommate/discover?${qs.toString()}`);
      setItems(data.items || []);
      setTotal(data.total || 0);
      setPage(data.page || 1);
      setPages(data.pages || 1);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách bạn ở cùng.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(applied, page);
  }, [applied, page, load, user?.id]);

  const handleStatusChange = (profileId, status, requestId = null, conversationId = null) => {
    setItems(prev =>
      prev.map(p =>
        p.id === profileId
          ? {
              ...p,
              connection_status: status,
              request_id: requestId ?? p.request_id,
              conversation_id: conversationId ?? p.conversation_id
            }
          : p
      )
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tìm bạn ở cùng</h1>
          <p className="mt-1 text-sm text-slate-600">
            Kết nối với người có cùng ngân sách, khu vực và thói quen sinh hoạt.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (user ? onNavigate('/roommate-finder/create-profile') : onRequireAuth?.())}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" />
          Tạo / sửa hồ sơ tìm bạn
        </button>
      </div>

      <RoommateSubNav activePath="/roommate-finder" onNavigate={onNavigate} />

      <RoommateFilter
        filters={filters}
        onChange={patch => setFilters(prev => ({ ...prev, ...patch }))}
        onApply={() => {
          setPage(1);
          setApplied(filters);
        }}
        onReset={() => {
          setFilters(EMPTY_FILTERS);
          setPage(1);
          setApplied(EMPTY_FILTERS);
        }}
      />

      <div className="mt-4 text-xs font-medium text-slate-500">
        {loading ? 'Đang tìm kiếm...' : `Tìm thấy ${total} hồ sơ đang hoạt động`}
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-8 flex items-center justify-center py-12 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
          Đang tải hồ sơ...
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-base font-semibold text-slate-800">Chưa có hồ sơ phù hợp</h3>
          <p className="mt-1 text-sm text-slate-500">
            Thử mở rộng khu vực hoặc ngân sách, hoặc tạo hồ sơ để người khác dễ tìm thấy bạn.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map(profile => (
              <RoommateProfileCard
                key={profile.id}
                profile={profile}
                user={user}
                onNavigate={onNavigate}
                onRequireAuth={onRequireAuth}
                onNotify={onNotify}
                onStatusChange={(status, reqId, convId) =>
                  handleStatusChange(profile.id, status, reqId, convId)
                }
              />
            ))}
          </div>

          {pages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                Trước
              </button>
              <span className="px-3 text-sm font-medium text-slate-600">
                Trang {page}/{pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => setPage(p => Math.min(pages, p + 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Sau
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
