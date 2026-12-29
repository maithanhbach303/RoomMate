import React from 'react';
import { Clock, MailCheck, MailWarning } from 'lucide-react';

export default function EmailVerificationBadge({ status = 'unverified', size = 'sm' }) {
  const normalized =
    status === true || status === 'verified'
      ? 'verified'
      : status === 'pending'
        ? 'pending'
        : 'unverified';

  const config = {
    verified: {
      label: 'Đã xác minh email',
      icon: MailCheck,
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700'
    },
    pending: {
      label: 'Đang chờ xác minh',
      icon: Clock,
      className: 'border-amber-200 bg-amber-50 text-amber-700'
    },
    unverified: {
      label: 'Chưa xác minh email',
      icon: MailWarning,
      className: 'border-slate-200 bg-slate-100 text-slate-600'
    }
  }[normalized];

  const Icon = config.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-bold whitespace-nowrap ${
        size === 'xs' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      } ${config.className}`}
    >
      <Icon size={size === 'xs' ? 11 : 13} />
      {config.label}
    </span>
  );
}
