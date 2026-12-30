import React from 'react';

export default function OnlineStatus({ online = false, showLabel = false, size = 'sm' }) {
  const dotSize = size === 'xs' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`${dotSize} shrink-0 rounded-full ring-2 ring-white ${
          online ? 'bg-emerald-500' : 'bg-slate-300'
        }`}
        aria-label={online ? 'Đang hoạt động' : 'Ngoại tuyến'}
      />
      {showLabel && (
        <span
          className={`text-[11px] font-semibold ${
            online ? 'text-emerald-600' : 'text-slate-400'
          }`}
        >
          {online ? 'Đang hoạt động' : 'Ngoại tuyến'}
        </span>
      )}
    </span>
  );
}
