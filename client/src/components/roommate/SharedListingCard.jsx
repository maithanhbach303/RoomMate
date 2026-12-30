import React from 'react';
import { Calendar, Heart, MapPin, Trash2, Users } from 'lucide-react';
import { formatVnd } from '../../lib/constants';

export default function SharedListingCard({
  listing,
  isSaved = false,
  onToggleFavorite,
  onOpenDetail,
  onBookViewing,
  busy = false
}) {
  if (!listing) return null;
  const cover =
    listing.cover_image ||
    listing.images?.find(i => i?.is_cover)?.url ||
    listing.images?.[0]?.url ||
    '';
  const area = [listing.district, listing.province || listing.city].filter(Boolean).join(', ');

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-teal-200 hover:shadow-md">
      <button
        type="button"
        onClick={() => onOpenDetail?.(listing.id)}
        className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 text-left"
      >
        {cover ? (
          <img src={cover} alt={listing.title} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
            Chưa có ảnh
          </div>
        )}
        <span className="absolute bottom-2 left-2 rounded-lg bg-slate-900/80 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">
          {formatVnd(listing.price || 0)}/tháng
        </span>
      </button>

      <div className="flex flex-1 flex-col p-4">
        <button
          type="button"
          onClick={() => onOpenDetail?.(listing.id)}
          className="line-clamp-2 text-left text-sm font-bold text-slate-900 hover:text-teal-700"
        >
          {listing.title}
        </button>

        <div className="mt-2 space-y-1 text-xs text-slate-500">
          {area && (
            <div className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-teal-600" />
              <span className="truncate">{area}</span>
            </div>
          )}
          <div className="flex items-center gap-3">
            {listing.area ? <span>{listing.area} m²</span> : null}
            {listing.max_occupants ? (
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                Tối đa {listing.max_occupants} người
              </span>
            ) : null}
          </div>
        </div>

        <div className="mt-auto flex items-center gap-2 pt-3">
          {onToggleFavorite && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onToggleFavorite(listing)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                isSaved
                  ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'bg-teal-600 text-white hover:bg-teal-700'
              }`}
            >
              {isSaved ? <Trash2 className="h-3.5 w-3.5" /> : <Heart className="h-3.5 w-3.5" />}
              {isSaved ? 'Bỏ lưu nhóm' : 'Lưu vào nhóm'}
            </button>
          )}
          {onBookViewing && (
            <button
              type="button"
              onClick={() => onBookViewing(listing)}
              title="Đặt lịch xem phòng"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:border-teal-300 hover:text-teal-700"
            >
              <Calendar className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
