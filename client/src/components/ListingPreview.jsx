import React from 'react';
import {
  Bath,
  BedDouble,
  CheckCircle2,
  Droplets,
  Home,
  MapPin,
  Maximize2,
  MessageCircle,
  Phone,
  Sofa,
  Users,
  Wifi,
  Zap,
  Sparkles
} from 'lucide-react';
import { buildFullAddress, money } from '../lib/constants';

export default function ListingPreview({ form, previewImages = [] }) {
  const sortedImages = [...previewImages].sort(
    (a, b) => Number(Boolean(b.is_cover)) - Number(Boolean(a.is_cover))
  );
  const cover = sortedImages[0]?.url;
  const fullAddr = buildFullAddress(form);

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      {/* Gallery header */}
      <div className="relative h-64 bg-slate-100 sm:h-80">
        {cover ? (
          <img src={cover} alt={form.title || 'Xem trước phòng'} className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full place-items-center bg-[#e8f2ec] text-brand-700/50">
            <div className="text-center">
              <Home size={48} strokeWidth={1.1} className="mx-auto" />
              <p className="mt-2 text-xs font-semibold text-slate-500">Chưa có hình ảnh</p>
            </div>
          </div>
        )}
        <div className="absolute left-4 top-4 flex flex-wrap gap-2">
          <span className="rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-800 shadow-sm">
            {form.property_type || 'Phòng trọ'}
          </span>
          <span className="rounded-full bg-slate-900/75 px-3 py-1 text-xs font-bold text-white">
            Bản xem trước
          </span>
        </div>
        {sortedImages.length > 1 && (
          <div className="absolute bottom-3 right-3 rounded-xl bg-slate-950/70 px-3 py-1 text-xs font-semibold text-white">
            {sortedImages.length} ảnh
          </div>
        )}
      </div>

      {sortedImages.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-b border-slate-100 bg-slate-50 p-3">
          {sortedImages.map((img, i) => (
            <div
              key={img.key || i}
              className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 ${
                i === 0 ? 'border-brand-600' : 'border-transparent'
              }`}
            >
              <img src={img.url} alt="" className="h-full w-full object-cover" />
            </div>
          ))}
        </div>
      )}

      <div className="space-y-6 p-6">
        <div>
          <h3 className="text-2xl font-black text-slate-900">
            {form.title || 'Tiêu đề tin đăng'}
          </h3>
          <p className="mt-2 flex items-start gap-1.5 text-sm font-medium text-slate-600">
            <MapPin size={16} className="mt-0.5 shrink-0 text-brand-600" />
            <span>{fullAddr || 'Chưa cập nhật địa chỉ'}</span>
          </p>
          {form.location_note && (
            <p className="mt-1 pl-5 text-xs text-slate-500">Gần: {form.location_note}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-brand-50/70 p-4">
          <div>
            <p className="text-xs font-semibold text-slate-500">Giá thuê hàng tháng</p>
            <p className="text-2xl font-black text-brand-700">
              {Number(form.price) > 0 ? money(form.price) : 'Chưa nhập'}
              <span className="text-sm font-medium text-slate-500">/tháng</span>
            </p>
          </div>
          <div className="flex gap-5 text-sm">
            <div>
              <p className="text-xs text-slate-500">Đặt cọc</p>
              <p className="font-bold text-slate-800">
                {Number(form.deposit) > 0 ? money(form.deposit) : 'Thỏa thuận'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Thanh toán</p>
              <p className="font-bold text-slate-800">{form.payment_cycle || 'Hàng tháng'}</p>
            </div>
          </div>
        </div>

        {/* Specs */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { icon: Maximize2, label: 'Diện tích', value: form.area ? `${form.area} m²` : 'Chưa nhập' },
            { icon: BedDouble, label: 'Phòng ngủ', value: `${form.bedrooms ?? 1} phòng` },
            { icon: Bath, label: 'Phòng vệ sinh', value: `${form.bathrooms ?? 1} phòng` },
            { icon: Users, label: 'Số người tối đa', value: `${form.max_occupants ?? 1} người` },
            { icon: Sofa, label: 'Nội thất', value: form.furnished || 'Nội thất cơ bản' },
            { icon: Sparkles, label: 'Vào ở', value: form.move_in || 'Có thể vào ngay' }
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Icon size={14} className="text-brand-600" />
                {label}
              </div>
              <p className="mt-1 text-sm font-bold text-slate-800">{value}</p>
            </div>
          ))}
        </div>

        {/* Fees */}
        <div>
          <h4 className="text-sm font-extrabold text-slate-900">Chi phí dịch vụ dự kiến</h4>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 text-sm sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="flex items-center gap-1 text-xs text-slate-500"><Zap size={13} className="text-amber-500" /> Điện</p>
              <p className="mt-1 font-bold text-slate-800">{Number(form.electricity_price) > 0 ? `${money(form.electricity_price)}/kWh` : 'Theo giá nhà nước'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="flex items-center gap-1 text-xs text-slate-500"><Droplets size={13} className="text-sky-500" /> Nước</p>
              <p className="mt-1 font-bold text-slate-800">{Number(form.water_price) > 0 ? money(form.water_price) : 'Miễn phí / Thực tế'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="flex items-center gap-1 text-xs text-slate-500"><Wifi size={13} className="text-indigo-500" /> Internet</p>
              <p className="mt-1 font-bold text-slate-800">{Number(form.internet_fee) > 0 ? `${money(form.internet_fee)}/tháng` : 'Miễn phí'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Vệ sinh / DV</p>
              <p className="mt-1 font-bold text-slate-800">{Number(form.service_fee) > 0 ? `${money(form.service_fee)}/tháng` : 'Miễn phí'}</p>
            </div>
          </div>
          {form.other_fees && (
            <p className="mt-2 text-xs text-slate-600">Chi phí khác: {form.other_fees}</p>
          )}
        </div>

        {/* Description */}
        <div>
          <h4 className="text-sm font-extrabold text-slate-900">Mô tả chi tiết</h4>
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">
            {form.description || 'Chưa có mô tả chi tiết.'}
          </p>
        </div>

        {/* Amenities */}
        {Array.isArray(form.amenities) && form.amenities.length > 0 && (
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">Tiện ích phòng</h4>
            <div className="mt-2 flex flex-wrap gap-2">
              {form.amenities.map(item => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-brand-700"
                >
                  <CheckCircle2 size={13} /> {item}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Contact */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-full bg-brand-600 text-sm font-black text-white">
              {(form.contact_name || 'C').slice(0, 1).toUpperCase()}
            </div>
            <div>
              <p className="text-sm font-extrabold text-slate-900">
                {form.contact_name || 'Chưa nhập tên liên hệ'}
              </p>
              <p className="text-xs text-slate-500">
                {form.contact_methods?.includes('phone') && form.contact_phone
                  ? form.contact_phone
                  : 'Liên hệ qua tin nhắn RoomMate'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {form.contact_methods?.includes('roommate') && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
                <MessageCircle size={14} /> Tin nhắn RoomMate
              </span>
            )}
            {form.contact_methods?.includes('phone') && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">
                <Phone size={14} /> Gọi điện
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
