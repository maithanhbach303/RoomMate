import React from 'react';
import { ArrowRight, Heart, MapPin, Users, Wallet } from 'lucide-react';
import { formatVnd } from '../../lib/constants';

export default function RoommateGroupCard({ group, onNavigate }) {
  const area = [group.preferred_district, group.preferred_city].filter(Boolean).join(', ') || 'Chưa chọn khu vực';
  const isInvited = group.my_status === 'invited';

  return (
    <article
      onClick={() => onNavigate?.(`/roommate-groups/${group.id}`)}
      className="flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-200 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900">{group.name}</h3>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            isInvited
              ? 'bg-amber-50 text-amber-700'
              : group.status === 'closed'
                ? 'bg-slate-100 text-slate-600'
                : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {isInvited ? 'Đang chờ bạn xác nhận' : group.status === 'closed' ? 'Đã đóng' : 'Đang hoạt động'}
        </span>
      </div>

      <div className="mt-3 space-y-1.5 text-sm text-slate-600">
        <div className="flex items-center gap-1.5">
          <MapPin className="h-4 w-4 text-teal-600" />
          <span className="truncate">{area}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Wallet className="h-4 w-4 text-teal-600" />
          <span>Ngân sách nhóm: {formatVnd(group.total_budget || 0)}/tháng</span>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {group.member_count || 1}/{group.target_occupants || 2} thành viên
          </span>
          <span className="inline-flex items-center gap-1">
            <Heart className="h-3.5 w-3.5" />
            {group.favorites_count || 0} phòng đã lưu
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3 text-xs font-semibold text-teal-700">
        Mở nhóm <ArrowRight className="ml-1 h-3.5 w-3.5" />
      </div>
    </article>
  );
}
