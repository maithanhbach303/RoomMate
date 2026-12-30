import React from 'react';
import { LISTING_STATUS_META } from '../lib/constants';

export default function ListingStatusBadge({ status, size = 'sm' }) {
  const meta = LISTING_STATUS_META[status] || {
    label: status || 'Không rõ',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
    dot: 'bg-slate-400'
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-bold whitespace-nowrap ${
        size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${meta.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}
