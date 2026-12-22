import React from 'react';
import { ArrowRight, Eye, Heart, Home, MapPin, Maximize2 } from 'lucide-react';
import { money } from '../lib/constants';

export default function ListingCard({
  item,
  index = 0,
  isFavorite = false,
  onToggleFavorite,
  onViewDetail
}) {
  const coverUrl =
    item.cover_image ||
    (Array.isArray(item.images) && (item.images.find(img => img.is_cover)?.url || item.images[0]?.url)) ||
    '';

  const placeholderBg = ['bg-[#dcece4]', 'bg-[#e7e7df]', 'bg-[#e2e8f0]'][index % 3];
  const typeLabel = item.property_type || item.room_type || 'Phòng trọ';
  const province = item.province || item.city || '';

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/5">
      <div className={`relative h-52 overflow-hidden ${placeholderBg}`}>
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={item.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <div className="flex h-28 w-40 items-center justify-center rounded-2xl border border-white/70 bg-white/35 shadow-inner">
              <Home size={46} strokeWidth={1.1} className="text-brand-700/50" />
            </div>
          </div>
        )}

        <div className="absolute left-3.5 top-3.5 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-700 shadow-sm backdrop-blur">
            {typeLabel}
          </span>
          {item.furnished === 'Có nội thất' && (
            <span className="rounded-full bg-emerald-600/90 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm backdrop-blur">
              Full nội thất
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onToggleFavorite?.(item);
          }}
          aria-label={isFavorite ? 'Bỏ lưu tin' : 'Lưu tin yêu thích'}
          className={`absolute right-3.5 top-3.5 grid h-9 w-9 place-items-center rounded-full bg-white/95 shadow-sm backdrop-blur transition ${
            isFavorite ? 'text-rose-500' : 'text-slate-500 hover:text-rose-500'
          }`}
        >
          <Heart size={17} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>

        {Array.isArray(item.images) && item.images.length > 1 && (
          <span className="absolute bottom-3 right-3 rounded-lg bg-slate-950/65 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            {item.images.length} ảnh
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
          <span className="flex min-w-0 items-center gap-1 truncate">
            <MapPin size={14} className="shrink-0 text-brand-600" />
            <span className="truncate">
              {item.district}
              {province ? `, ${province}` : ''}
            </span>
          </span>
          {item.area ? (
            <span className="flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">
              <Maximize2 size={11} />
              {item.area}m²
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onViewDetail?.(item)}
          className="mt-2.5 text-left"
        >
          <h3 className="line-clamp-2 min-h-[48px] text-[17px] font-extrabold leading-6 text-slate-900 transition group-hover:text-brand-700">
            {item.title}
          </h3>
        </button>

        <div className="mt-3 flex items-baseline justify-between gap-2">
          <p className="text-xl font-black text-brand-700">
            {money(item.price)}
            <span className="text-xs font-medium text-slate-400">/tháng</span>
          </p>
          <span className="flex items-center gap-1 text-xs font-medium text-slate-400">
            <Eye size={13} />
            {item.views_count || 0}
          </span>
        </div>

        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between border-t border-slate-100 pt-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-50 text-xs font-bold text-brand-700">
                {(item.owner_name || item.contact_name || 'R').slice(0, 1).toUpperCase()}
              </div>
              <span className="truncate text-sm font-semibold text-slate-600">
                {item.owner_name || item.contact_name || 'Chủ trọ RoomMate'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onViewDetail?.(item)}
              className="flex shrink-0 items-center gap-1 text-sm font-bold text-brand-700 hover:text-brand-600"
            >
              Chi tiết <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
