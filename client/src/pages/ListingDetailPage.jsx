import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bath,
  BedDouble,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Edit3,
  Eye,
  Heart,
  Home,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sofa,
  Users,
  Wifi,
  X,
  Zap
} from 'lucide-react';
import ListingStatusBadge from '../components/ListingStatusBadge';
import EmailVerificationBadge from '../components/auth/EmailVerificationBadge';
import ReviewSection from '../components/reviews/ReviewSection';
import { apiCall } from '../lib/api';
import { buildFullAddress, formatDate, money } from '../lib/constants';

export default function ListingDetailPage({
  listingId,
  user,
  isFavorite = false,
  onToggleFavorite,
  onOpenChat,
  onBookAppointment,
  onRequireLogin,
  onNotify,
  onNavigate
}) {
  const [item, setItem] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showPhone, setShowPhone] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setActiveIndex(0);
    setShowPhone(false);

    apiCall(`/listings/${listingId}`)
      .then(data => {
        if (!active) return;
        setItem(data.item);
        setIsOwner(Boolean(data.is_owner));
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'Không thể tải thông tin phòng.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [listingId, user?.id]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-28 text-slate-500">
        <Loader2 size={32} className="animate-spin text-brand-600" />
        <p className="mt-3 text-sm font-semibold">Đang tải thông tin phòng...</p>
      </div>
    );
  }

  if (error || !item) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <Home size={40} className="mx-auto text-slate-300" />
          <h1 className="mt-4 text-2xl font-black text-slate-900">
            Không tìm thấy tin đăng
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            {error || 'Tin đăng có thể đã bị xóa hoặc đang ở trạng thái ẩn.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
          >
            Quay về trang khám phá
          </button>
        </div>
      </section>
    );
  }

  const images = Array.isArray(item.images) ? item.images : [];
  const activeImage = images[activeIndex]?.url || '';
  const fullAddr = buildFullAddress(item);
  const canCall =
    Boolean(item.contact_phone) &&
    (item.contact_methods?.includes('phone') || item.contact_methods?.includes('zalo') || isOwner);

  return (
    <section className="py-7">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => (isOwner ? onNavigate('/landlord/listings') : onNavigate('/'))}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-brand-700"
        >
          <ArrowLeft size={16} />
          {isOwner ? 'Quay lại quản lý tin' : 'Quay lại danh sách phòng'}
        </button>

        {isOwner && (
          <div className="flex items-center gap-2">
            <ListingStatusBadge status={item.status} />
            <button
              type="button"
              onClick={() => onNavigate(`/landlord/listings/${item.id}/edit`)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              <Edit3 size={14} /> Chỉnh sửa tin
            </button>
          </div>
        )}
      </div>

      {isOwner && item.status !== 'ACTIVE' && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            <strong>Chế độ xem của chủ sở hữu:</strong> Tin đăng này hiện chưa hiển thị công khai cho người tìm trọ.
          </span>
          <ListingStatusBadge status={item.status} size="xs" />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* Left main column */}
        <div className="min-w-0 space-y-6">
          {/* Gallery */}
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="relative h-72 bg-[#dcece4] sm:h-[420px]">
              {activeImage ? (
                <img
                  src={activeImage}
                  alt={item.title}
                  onClick={() => setLightboxOpen(true)}
                  className="h-full w-full cursor-zoom-in object-cover"
                />
              ) : (
                <div className="grid h-full place-items-center text-brand-700/40">
                  <div className="text-center">
                    <Home size={64} strokeWidth={1.1} className="mx-auto" />
                    <p className="mt-2 text-sm font-semibold text-slate-500">
                      Chủ trọ chưa tải ảnh phòng
                    </p>
                  </div>
                </div>
              )}

              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveIndex(i => (i === 0 ? images.length - 1 : i - 1))
                    }
                    aria-label="Ảnh trước"
                    className="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-800 shadow hover:bg-white"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveIndex(i => (i === images.length - 1 ? 0 : i + 1))
                    }
                    aria-label="Ảnh tiếp theo"
                    className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-800 shadow hover:bg-white"
                  >
                    <ChevronRight size={20} />
                  </button>
                  <span className="absolute bottom-3 right-3 rounded-xl bg-slate-950/70 px-3 py-1 text-xs font-bold text-white">
                    {activeIndex + 1} / {images.length}
                  </span>
                </>
              )}

              <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-bold text-slate-800 shadow-sm">
                {item.property_type}
              </span>
            </div>

            {images.length > 1 && (
              <div className="flex gap-2 overflow-x-auto bg-slate-50 p-3">
                {images.map((img, i) => (
                  <button
                    key={img.id || i}
                    type="button"
                    onClick={() => setActiveIndex(i)}
                    className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                      i === activeIndex
                        ? 'border-brand-600 ring-2 ring-brand-500/20'
                        : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img src={img.url} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Core details */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
            <h1 className="text-2xl font-black leading-snug text-slate-900 sm:text-3xl">
              {item.title}
            </h1>

            <p className="mt-3 flex items-start gap-2 text-sm font-medium text-slate-600">
              <MapPin size={18} className="mt-0.5 shrink-0 text-brand-600" />
              <span>{fullAddr || `${item.district}, ${item.province || item.city}`}</span>
            </p>
            {item.location_note && (
              <p className="mt-1 pl-6 text-xs text-slate-500">Vị trí gần: {item.location_note}</p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Calendar size={14} /> Đăng ngày {formatDate(item.created_at)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Eye size={14} /> {item.views_count || 0} lượt xem
              </span>
            </div>

            {/* Key specs grid */}
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                { icon: Maximize2, label: 'Diện tích', value: item.area ? `${item.area} m²` : 'Đang cập nhật' },
                { icon: BedDouble, label: 'Phòng ngủ', value: `${item.bedrooms ?? 1} phòng` },
                { icon: Bath, label: 'Phòng vệ sinh', value: `${item.bathrooms ?? 1} phòng` },
                { icon: Users, label: 'Số người tối đa', value: `${item.max_occupants ?? 1} người` },
                { icon: Sofa, label: 'Nội thất', value: item.furnished || 'Nội thất cơ bản' },
                { icon: Calendar, label: 'Thời gian vào ở', value: item.move_in || 'Có thể vào ngay' }
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="rounded-2xl bg-slate-50 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Icon size={14} className="text-brand-600" />
                    {label}
                  </div>
                  <p className="mt-1 text-sm font-extrabold text-slate-900">{value}</p>
                </div>
              ))}
            </div>

            {/* Description */}
            <div className="mt-7 border-t border-slate-100 pt-6">
              <h2 className="text-lg font-extrabold text-slate-900">Mô tả chi tiết</h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-700">
                {item.description}
              </p>
            </div>

            {/* Amenities */}
            {Array.isArray(item.amenities) && item.amenities.length > 0 && (
              <div className="mt-7 border-t border-slate-100 pt-6">
                <h2 className="text-lg font-extrabold text-slate-900">Tiện ích phòng</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {item.amenities.map(amenity => (
                    <span
                      key={amenity}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-brand-700"
                    >
                      <CheckCircle2 size={14} /> {amenity}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Utility fees */}
            <div className="mt-7 border-t border-slate-100 pt-6">
              <h2 className="text-lg font-extrabold text-slate-900">Chi phí phát sinh</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5 text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Zap size={16} className="text-amber-500" /> Tiền điện
                  </span>
                  <span className="font-bold text-slate-900">
                    {item.electricity_price > 0 ? `${money(item.electricity_price)}/kWh` : 'Theo giá nhà nước'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5 text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Droplets size={16} className="text-sky-500" /> Tiền nước
                  </span>
                  <span className="font-bold text-slate-900">
                    {item.water_price > 0 ? money(item.water_price) : 'Miễn phí / Thực tế'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5 text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Wifi size={16} className="text-indigo-500" /> Internet / Wi-Fi
                  </span>
                  <span className="font-bold text-slate-900">
                    {item.internet_fee > 0 ? `${money(item.internet_fee)}/tháng` : 'Miễn phí'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5 text-sm">
                  <span className="text-slate-600">Vệ sinh / Dịch vụ</span>
                  <span className="font-bold text-slate-900">
                    {item.service_fee > 0 ? `${money(item.service_fee)}/tháng` : 'Miễn phí'}
                  </span>
                </div>
              </div>
              {item.other_fees && (
                <p className="mt-3 rounded-xl bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                  <strong>Chi phí khác:</strong> {item.other_fees}
                </p>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Hình thức thanh toán: <strong>{item.payment_cycle || 'Hàng tháng'}</strong>
              </p>
            </div>
          </div>

          {/* Reviews & Ratings */}
          <ReviewSection
            listingId={item.id}
            user={user}
            isLandlordOwner={isOwner}
            onRequireLogin={onRequireLogin}
            onNotify={onNotify}
          />
        </div>

        {/* Right sticky sidebar */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Giá thuê hàng tháng
            </p>
            <p className="mt-1 text-3xl font-black text-brand-700">
              {item.price > 0 ? money(item.price) : 'Thỏa thuận'}
              {item.price > 0 && (
                <span className="text-sm font-medium text-slate-400">/tháng</span>
              )}
            </p>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm">
              <span className="text-slate-500">Tiền đặt cọc</span>
              <span className="font-bold text-slate-800">
                {item.deposit > 0 ? money(item.deposit) : 'Thỏa thuận'}
              </span>
            </div>

            {/* Landlord card */}
            <div className="mt-5 flex items-center gap-3 border-t border-slate-100 pt-5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-600 text-base font-black text-white">
                {(item.contact_name || item.owner_name || 'C').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-base font-extrabold text-slate-900">
                  {item.contact_name || item.owner_name}
                </p>
                <p className="text-xs text-slate-500">
                  Chủ trọ{item.owner_joined_at ? ` · Tham gia ${formatDate(item.owner_joined_at)}` : ''}
                </p>
                {item.owner_email_verified && (
                  <div className="mt-1">
                    <EmailVerificationBadge status="verified" size="xs" />
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 space-y-2.5">
              {!isOwner && item.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => onBookAppointment?.(item)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
                >
                  <Calendar size={18} /> Đặt lịch xem phòng
                </button>
              )}

              {!isOwner && (
                <button
                  type="button"
                  onClick={() => onOpenChat?.(item)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand-600 bg-brand-50 px-4 py-3 text-sm font-bold text-brand-700 hover:bg-brand-100"
                >
                  <MessageCircle size={18} /> Nhắn tin trong RoomMate
                </button>
              )}

              {canCall && (
                showPhone ? (
                  <a
                    href={`tel:${item.contact_phone}`}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand-600 bg-brand-50 px-4 py-3 text-sm font-bold text-brand-700 hover:bg-brand-100"
                  >
                    <Phone size={18} /> {item.contact_phone}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowPhone(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <Phone size={18} /> Hiện số điện thoại
                  </button>
                )
              )}

              {!isOwner && item.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => onToggleFavorite?.(item)}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
                    isFavorite
                      ? 'border-rose-200 bg-rose-50 text-rose-600'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} />
                  {isFavorite ? 'Đã lưu yêu thích' : 'Lưu tin yêu thích'}
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-start gap-2.5">
              <ShieldCheck size={18} className="mt-0.5 shrink-0 text-brand-700" />
              <div className="text-xs leading-5 text-slate-700">
                <p className="font-bold text-brand-800">Lưu ý an toàn từ RoomMate</p>
                <p className="mt-1">
                  Hãy đến xem phòng trực tiếp và xác minh hợp đồng trước khi đặt cọc. Không chuyển khoản cho người chưa xác minh.
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Lightbox modal */}
      {lightboxOpen && activeImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="Đóng ảnh"
          >
            <X size={24} />
          </button>
          <img
            src={activeImage}
            alt={item.title}
            className="max-h-[90vh] max-w-full rounded-2xl object-contain"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}
