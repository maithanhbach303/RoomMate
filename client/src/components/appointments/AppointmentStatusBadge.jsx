import React from 'react';
import { CalendarCheck2, CalendarClock, CalendarX2, CheckCheck, Clock, RefreshCw } from 'lucide-react';

export const APPOINTMENT_STATUS_META = {
  pending: {
    label: 'Chờ xác nhận',
    icon: Clock,
    className: 'border-amber-200 bg-amber-50 text-amber-700'
  },
  confirmed: {
    label: 'Đã xác nhận',
    icon: CalendarCheck2,
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700'
  },
  rejected: {
    label: 'Đã từ chối',
    icon: CalendarX2,
    className: 'border-rose-200 bg-rose-50 text-rose-700'
  },
  reschedule_proposed: {
    label: 'Đề xuất đổi lịch',
    icon: RefreshCw,
    className: 'border-indigo-200 bg-indigo-50 text-indigo-700'
  },
  completed: {
    label: 'Đã hoàn thành',
    icon: CheckCheck,
    className: 'border-sky-200 bg-sky-50 text-sky-700'
  },
  cancelled: {
    label: 'Đã hủy',
    icon: CalendarClock,
    className: 'border-slate-200 bg-slate-100 text-slate-600'
  }
};

export default function AppointmentStatusBadge({ status, size = 'sm' }) {
  const meta = APPOINTMENT_STATUS_META[status] || {
    label: status || 'Không rõ',
    icon: Clock,
    className: 'border-slate-200 bg-slate-100 text-slate-600'
  };
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-bold whitespace-nowrap ${
        size === 'xs' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      } ${meta.className}`}
    >
      <Icon size={size === 'xs' ? 11 : 13} />
      {meta.label}
    </span>
  );
}
