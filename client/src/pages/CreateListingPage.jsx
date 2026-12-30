import React, { useEffect, useState } from 'react';
import { ArrowLeft, Loader2, LogIn } from 'lucide-react';
import ListingForm from '../components/ListingForm';
import { apiCall } from '../lib/api';

const EMPTY_FORM = {
  title: '',
  property_type: 'Phòng trọ',
  description: '',
  bedrooms: 1,
  bathrooms: 1,
  area: '',
  max_occupants: 2,
  furnished: 'Nội thất cơ bản',
  gender_preference: 'Không yêu cầu',
  move_in: 'Có thể vào ngay',
  amenities: [],
  price: '',
  deposit: '',
  electricity_price: '',
  water_price: '',
  internet_fee: '',
  service_fee: '',
  other_fees: '',
  payment_cycle: 'Hàng tháng',
  province: 'TP. Hồ Chí Minh',
  district: '',
  ward: '',
  address: '',
  location_note: '',
  images: [],
  contact_name: '',
  contact_phone: '',
  contact_methods: ['roommate', 'phone']
};

export default function CreateListingPage({
  listingId = null,
  user,
  onRequireLogin,
  onRequireEmailVerification,
  onNavigate,
  onNotify
}) {
  const isEdit = Boolean(listingId);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState('');

  // Pre-fill contact info from user profile when creating a new listing
  useEffect(() => {
    if (!user || isEdit) return;
    apiCall('/profile/me')
      .then(data => {
        const p = data.profile || {};
        setForm(prev => ({
          ...prev,
          contact_name: prev.contact_name || p.name || user.name || '',
          contact_phone: prev.contact_phone || p.phone || ''
        }));
      })
      .catch(() => {
        setForm(prev => ({
          ...prev,
          contact_name: prev.contact_name || user.name || ''
        }));
      });
  }, [user, isEdit]);

  // Load existing listing when editing
  useEffect(() => {
    if (!isEdit || !user) return;
    let active = true;
    setLoading(true);
    setLoadError('');

    apiCall(`/listings/${listingId}?track=0`)
      .then(data => {
        if (!active) return;
        if (!data.is_owner) {
          setLoadError('Bạn không có quyền chỉnh sửa tin đăng này.');
          return;
        }
        const item = data.item;
        setForm({
          title: item.title || '',
          property_type: item.property_type || 'Phòng trọ',
          description: item.description || '',
          bedrooms: item.bedrooms ?? 1,
          bathrooms: item.bathrooms ?? 1,
          area: item.area ?? '',
          max_occupants: item.max_occupants ?? 1,
          furnished: item.furnished || 'Nội thất cơ bản',
          gender_preference: item.gender_preference || 'Không yêu cầu',
          move_in: item.move_in || '',
          amenities: Array.isArray(item.amenities) ? item.amenities : [],
          price: item.price > 0 ? String(item.price) : '',
          deposit: item.deposit > 0 ? String(item.deposit) : '',
          electricity_price: item.electricity_price > 0 ? String(item.electricity_price) : '',
          water_price: item.water_price > 0 ? String(item.water_price) : '',
          internet_fee: item.internet_fee > 0 ? String(item.internet_fee) : '',
          service_fee: item.service_fee > 0 ? String(item.service_fee) : '',
          other_fees: item.other_fees || '',
          payment_cycle: item.payment_cycle || 'Hàng tháng',
          province: item.province || item.city || 'TP. Hồ Chí Minh',
          district: item.district || '',
          ward: item.ward || '',
          address: item.address || '',
          location_note: item.location_note || '',
          images: Array.isArray(item.images) ? item.images : [],
          contact_name: item.contact_name || user.name || '',
          contact_phone: item.contact_phone || '',
          contact_methods:
            Array.isArray(item.contact_methods) && item.contact_methods.length
              ? item.contact_methods
              : ['roommate', 'phone']
        });
      })
      .catch(err => {
        if (active) setLoadError(err.message || 'Không thể tải thông tin tin đăng.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isEdit, listingId, user]);

  async function handleUseProfileContact() {
    try {
      const data = await apiCall('/profile/me');
      const p = data.profile || {};
      setForm(prev => ({
        ...prev,
        contact_name: p.name || user?.name || prev.contact_name,
        contact_phone: p.phone || prev.contact_phone
      }));
      onNotify?.('Đã lấy thông tin liên hệ từ hồ sơ của bạn.', 'success');
    } catch (err) {
      onNotify?.(err.message || 'Không thể tải hồ sơ.', 'error');
    }
  }

  async function submit(targetStatus) {
    if (!user) {
      onRequireLogin?.();
      return;
    }

    setBusy(true);
    setBusyAction(targetStatus === 'DRAFT' ? 'draft' : 'publish');

    try {
      const payload = {
        ...form,
        status: targetStatus,
        price: form.price === '' ? 0 : Number(form.price),
        deposit: form.deposit === '' ? 0 : Number(form.deposit),
        area: form.area === '' ? null : Number(form.area),
        bedrooms: Number(form.bedrooms || 0),
        bathrooms: Number(form.bathrooms || 0),
        max_occupants: Number(form.max_occupants || 1),
        electricity_price: form.electricity_price === '' ? 0 : Number(form.electricity_price),
        water_price: form.water_price === '' ? 0 : Number(form.water_price),
        internet_fee: form.internet_fee === '' ? 0 : Number(form.internet_fee),
        service_fee: form.service_fee === '' ? 0 : Number(form.service_fee),
        images: (Array.isArray(form.images) ? form.images : []).map(img => ({
          id: img.id,
          url: img.url,
          is_cover: Boolean(img.is_cover),
          name: img.name || '',
          ...(img.public_id ? { public_id: img.public_id } : {})
        }))
      };

      const res = isEdit
        ? await apiCall(`/listings/${listingId}`, {
            method: 'PUT',
            body: JSON.stringify(payload)
          })
        : await apiCall('/listings', {
            method: 'POST',
            body: JSON.stringify(payload)
          });

      const saved = res.item;
      if (targetStatus === 'DRAFT') {
        onNotify?.('Đã lưu bản nháp tin đăng.', 'success');
      } else if (saved?.status === 'PENDING') {
        onNotify?.('Đã gửi tin đăng và đang chờ duyệt!', 'success');
      } else {
        onNotify?.(
          isEdit ? 'Đã cập nhật tin đăng thành công!' : 'Đăng tin cho thuê thành công!',
          'success'
        );
      }

      onNavigate('/landlord/listings');
    } catch (err) {
      if (err.code === 'EMAIL_VERIFICATION_REQUIRED' && onRequireEmailVerification) {
        onRequireEmailVerification(err.message);
      } else {
        onNotify?.(err.message || 'Không thể lưu tin đăng.', 'error');
      }
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <LogIn size={26} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-900">
            Đăng nhập để đăng tin cho thuê
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Tài khoản RoomMate của bạn có thể vừa tìm trọ vừa đăng tin và quản lý phòng cho thuê.
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-6 rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
          >
            Đăng nhập ngay
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-4xl py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => onNavigate('/landlord/listings')}
            className="mb-2 inline-flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-brand-700"
          >
            <ArrowLeft size={16} /> Quản lý tin đăng
          </button>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            {isEdit ? 'Chỉnh sửa tin cho thuê' : 'Đăng tin cho thuê phòng trọ'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Hoàn thành 6 bước bên dưới để tạo tin đăng chuyên nghiệp trên RoomMate.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white py-20 text-slate-500">
          <Loader2 size={30} className="animate-spin text-brand-600" />
          <p className="mt-3 text-sm font-semibold">Đang tải thông tin tin đăng...</p>
        </div>
      ) : loadError ? (
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-8 text-center">
          <p className="text-base font-bold text-rose-700">{loadError}</p>
          <button
            type="button"
            onClick={() => onNavigate('/landlord/listings')}
            className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white"
          >
            Quay lại danh sách tin
          </button>
        </div>
      ) : (
        <ListingForm
          mode={isEdit ? 'edit' : 'create'}
          form={form}
          onChange={setForm}
          onUseProfileContact={handleUseProfileContact}
          onSaveDraft={() => submit('DRAFT')}
          onPublish={() => submit('ACTIVE')}
          busy={busy}
          busyAction={busyAction}
        />
      )}
    </section>
  );
}
