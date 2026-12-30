import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  Home,
  Loader2,
  LogIn,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Send
} from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import ListingStatusBadge from '../components/ListingStatusBadge';
import { apiCall } from '../lib/api';
import { buildFullAddress, formatDate, money } from '../lib/constants';

const STATUS_TABS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'ACTIVE', label: 'Đang hiển thị' },
  { id: 'DRAFT', label: 'Bản nháp' },
  { id: 'PENDING', label: 'Chờ duyệt' },
  { id: 'HIDDEN', label: 'Đã ẩn' },
  { id: 'RENTED', label: 'Đã cho thuê' },
  { id: 'REJECTED', label: 'Bị từ chối' }
];

export default function LandlordListingsPage({
  user,
  onRequireLogin,
  onNavigate,
  onNotify
}) {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ ALL: 0, DRAFT: 0, PENDING: 0, ACTIVE: 0, REJECTED: 0, HIDDEN: 0, RENTED: 0 });
  const [totalViews, setTotalViews] = useState(0);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBusyId, setActionBusyId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadListings = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        q: searchQuery,
        sort,
        page: String(page),
        limit: '10'
      });
      const data = await apiCall(`/landlord/listings?${params.toString()}`);
      setItems(data.items || []);
      setCounts(data.counts || {});
      setTotalViews(data.total_views || 0);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách tin đăng.');
    } finally {
      setLoading(false);
    }
  }, [user, statusFilter, searchQuery, sort, page]);

  useEffect(() => {
    loadListings();
  }, [loadListings]);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  async function updateStatus(item, nextStatus, successMsg) {
    setActionBusyId(item.id);
    try {
      await apiCall(`/listings/${item.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      onNotify?.(successMsg, 'success');
      await loadListings();
    } catch (err) {
      onNotify?.(err.message || 'Không thể cập nhật trạng thái tin.', 'error');
    } finally {
      setActionBusyId('');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiCall(`/listings/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify?.('Đã xóa tin đăng.', 'success');
      setDeleteTarget(null);
      await loadListings();
    } catch (err) {
      onNotify?.(err.message || 'Không thể xóa tin đăng.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <LogIn size={26} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-900">
            Quản lý tin đăng của bạn
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Vui lòng đăng nhập để xem, chỉnh sửa và quản lý danh sách phòng cho thuê của bạn.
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
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand-600">
            Kênh chủ trọ
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-900">
            Quản lý tin đăng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi trạng thái, lượt xem và cập nhật thông tin các phòng cho thuê của bạn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/landlord/appointments')}
            className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm font-bold text-brand-700 hover:bg-brand-100"
          >
            Quản lý lịch xem phòng
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/landlord/create-listing')}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
          >
            <Plus size={18} /> Đăng tin mới
          </button>
        </div>
      </div>

      {/* Summary KPI cards */}
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Tổng số tin', value: counts.ALL || 0, color: 'text-slate-900' },
          { label: 'Đang hiển thị', value: counts.ACTIVE || 0, color: 'text-emerald-700' },
          {
            label: 'Nháp / Chờ duyệt',
            value: (counts.DRAFT || 0) + (counts.PENDING || 0),
            color: 'text-amber-700'
          },
          { label: 'Tổng lượt xem', value: totalViews, color: 'text-brand-700' }
        ].map(stat => (
          <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">{stat.label}</p>
            <p className={`mt-1 text-2xl font-black ${stat.color}`}>
              {new Intl.NumberFormat('vi-VN').format(stat.value)}
            </p>
          </div>
        ))}
      </div>

      {/* Status filter tabs */}
      <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
        {STATUS_TABS.map(tab => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setPage(1);
              }}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:text-brand-700'
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {counts[tab.id] || 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & sort toolbar */}
      <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
        <label className="flex flex-1 items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5">
          <Search size={17} className="shrink-0 text-slate-400" />
          <input
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            placeholder="Tìm theo tiêu đề, địa chỉ, quận/huyện..."
            className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </label>
        <div className="flex items-center gap-2">
          <select
            value={sort}
            onChange={e => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-brand-500"
          >
            <option value="newest">Cập nhật gần nhất</option>
            <option value="created">Ngày đăng mới nhất</option>
            <option value="views">Lượt xem cao nhất</option>
            <option value="price_asc">Giá thấp → cao</option>
            <option value="price_desc">Giá cao → thấp</option>
          </select>
          <button
            type="button"
            onClick={loadListings}
            title="Làm mới"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-brand-700"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="mt-5 space-y-3">
        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white py-20 text-slate-500">
            <Loader2 size={28} className="animate-spin text-brand-600" />
            <p className="mt-3 text-sm font-semibold">Đang tải danh sách tin đăng...</p>
          </div>
        ) : error ? (
          <div className="rounded-3xl border border-rose-200 bg-rose-50 p-8 text-center">
            <p className="text-sm font-bold text-rose-700">{error}</p>
            <button
              type="button"
              onClick={loadListings}
              className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              Thử lại
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <Home size={36} className="mx-auto text-slate-300" />
            <h3 className="mt-4 text-lg font-extrabold text-slate-900">
              {statusFilter === 'ALL' && !searchQuery
                ? 'Bạn chưa có tin đăng nào'
                : 'Không tìm thấy tin phù hợp'}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {statusFilter === 'ALL' && !searchQuery
                ? 'Hãy bắt đầu đăng phòng trọ đầu tiên để tiếp cận người tìm trọ trên RoomMate.'
                : 'Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm.'}
            </p>
            {statusFilter === 'ALL' && !searchQuery && (
              <button
                type="button"
                onClick={() => onNavigate('/landlord/create-listing')}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700"
              >
                <Plus size={17} /> Đăng tin đầu tiên
              </button>
            )}
          </div>
        ) : (
          items.map(item => {
            const busy = actionBusyId === item.id;
            const addr = buildFullAddress(item);
            return (
              <article
                key={item.id}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300 sm:flex-row"
              >
                {/* Thumbnail */}
                <button
                  type="button"
                  onClick={() => onNavigate(`/listings/${item.id}`)}
                  className="relative h-44 w-full shrink-0 overflow-hidden rounded-xl bg-[#dcece4] sm:h-32 sm:w-44"
                >
                  {item.cover_image ? (
                    <img
                      src={item.cover_image}
                      alt={item.title}
                      className="h-full w-full object-cover transition hover:scale-105"
                    />
                  ) : (
                    <div className="grid h-full place-items-center text-brand-700/50">
                      <Home size={34} strokeWidth={1.2} />
                    </div>
                  )}
                  <span className="absolute left-2 top-2 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    {item.property_type}
                  </span>
                </button>

                {/* Info */}
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <ListingStatusBadge status={item.status} />
                      <div className="flex items-center gap-3 text-xs font-medium text-slate-500">
                        <span>Đăng ngày: {formatDate(item.created_at)}</span>
                        <span className="inline-flex items-center gap-1">
                          <Eye size={13} /> {item.views_count || 0} lượt xem
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate(`/listings/${item.id}`)}
                      className="mt-2 block text-left"
                    >
                      <h3 className="line-clamp-1 text-lg font-extrabold text-slate-900 hover:text-brand-700">
                        {item.title}
                      </h3>
                    </button>

                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className="font-black text-brand-700">
                        {item.price > 0 ? `${money(item.price)}/tháng` : 'Chưa nhập giá'}
                      </span>
                      <span className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
                        <MapPin size={13} className="shrink-0 text-brand-600" />
                        <span className="truncate">{addr || 'Chưa cập nhật địa chỉ'}</span>
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/listings/${item.id}`)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye size={14} /> Xem chi tiết
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/landlord/listings/${item.id}/edit`)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-100"
                    >
                      <Edit3 size={14} /> Chỉnh sửa
                    </button>

                    {item.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateStatus(item, 'HIDDEN', 'Đã ẩn tin đăng.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <EyeOff size={14} /> Ẩn tin
                      </button>
                    )}

                    {(item.status === 'HIDDEN' || item.status === 'RENTED') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateStatus(item, 'ACTIVE', 'Tin đăng đã hiển thị trở lại!')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <Eye size={14} /> Hiển thị lại
                      </button>
                    )}

                    {item.status === 'DRAFT' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateStatus(item, 'ACTIVE', 'Đã đăng tin công khai!')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <Send size={14} /> Đăng tin
                      </button>
                    )}

                    {item.status === 'REJECTED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateStatus(item, 'PENDING', 'Đã gửi lại tin để chờ duyệt.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <Send size={14} /> Gửi duyệt lại
                      </button>
                    )}

                    {item.status !== 'RENTED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateStatus(item, 'RENTED', 'Đã đánh dấu phòng đã cho thuê.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                      >
                        <CheckCircle2 size={14} /> Đã cho thuê
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeleteTarget(item)}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 size={14} /> Xóa
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <span className="text-slate-500">
            Trang <strong>{page}</strong> / {pages} ({total} tin đăng)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft size={15} /> Trước
            </button>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage(p => Math.min(pages, p + 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Sau <ChevronRight size={15} />
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa tin đăng này?"
        description={
          deleteTarget
            ? `Tin "${deleteTarget.title}" và toàn bộ hình ảnh sẽ bị xóa vĩnh viễn. Bạn không thể hoàn tác hành động này.`
            : ''
        }
        confirmLabel="Xóa vĩnh viễn"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </section>
  );
}
