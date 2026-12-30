import React from 'react';
import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { DISTRICTS_BY_PROVINCE, PROVINCES } from '../../lib/constants';

export default function RoommateFilter({ filters, onChange, onApply, onReset }) {
  const districts = filters.city ? DISTRICTS_BY_PROVINCE[filters.city] || [] : [];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <SlidersHorizontal className="h-4 w-4 text-teal-600" />
          Bộ lọc tìm bạn ở cùng
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-teal-700"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Đặt lại
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={filters.q || ''}
            onChange={e => onChange({ q: e.target.value })}
            placeholder="Tìm theo tên, tiêu đề, khu vực..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={filters.city || ''}
          onChange={e => onChange({ city: e.target.value, district: '' })}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        >
          <option value="">Tất cả tỉnh/thành</option>
          {PROVINCES.map(p => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          value={filters.district || ''}
          onChange={e => onChange({ district: e.target.value })}
          disabled={!districts.length}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none disabled:opacity-50"
        >
          <option value="">Tất cả quận/huyện</option>
          {districts.map(d => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          value={filters.search_mode || ''}
          onChange={e => onChange({ search_mode: e.target.value })}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        >
          <option value="">Tất cả chế độ</option>
          <option value="seeking_room">Đang tìm phòng & bạn ở cùng</option>
          <option value="has_room">Đã có phòng, tìm người ở ghép</option>
        </select>

        <select
          value={filters.gender || 'all'}
          onChange={e => onChange({ gender: e.target.value })}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        >
          <option value="all">Giới tính: Bất kỳ</option>
          <option value="male">Nam</option>
          <option value="female">Nữ</option>
        </select>

        <input
          type="number"
          min="0"
          step="500000"
          value={filters.minBudget || ''}
          onChange={e => onChange({ minBudget: e.target.value })}
          placeholder="Ngân sách từ (đ)"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        />

        <input
          type="number"
          min="0"
          step="500000"
          value={filters.maxBudget || ''}
          onChange={e => onChange({ maxBudget: e.target.value })}
          placeholder="Ngân sách đến (đ)"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        />

        <select
          value={filters.smoking || ''}
          onChange={e => onChange({ smoking: e.target.value })}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        >
          <option value="">Hút thuốc: Bất kỳ</option>
          <option value="no">Không hút thuốc</option>
          <option value="outside">Hút ngoài trời</option>
          <option value="yes">Có hút thuốc</option>
        </select>

        <select
          value={filters.pets || ''}
          onChange={e => onChange({ pets: e.target.value })}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        >
          <option value="">Thú cưng: Bất kỳ</option>
          <option value="no">Không nuôi thú cưng</option>
          <option value="ok">Thoải mái với thú cưng</option>
          <option value="yes">Có nuôi thú cưng</option>
        </select>

        <select
          value={filters.schedule || ''}
          onChange={e => onChange({ schedule: e.target.value })}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
        >
          <option value="">Sinh hoạt: Bất kỳ</option>
          <option value="day">Ban ngày</option>
          <option value="night">Ban đêm</option>
          <option value="flexible">Linh hoạt</option>
        </select>

        <button
          type="button"
          onClick={onApply}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
        >
          <Search className="h-4 w-4" />
          Áp dụng
        </button>
      </div>
    </div>
  );
}
