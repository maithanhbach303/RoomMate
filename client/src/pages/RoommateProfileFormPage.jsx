import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, Save, Trash2 } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import RoommateSubNav from '../components/roommate/RoommateSubNav';
import { apiCall } from '../lib/api';
import { DISTRICTS_BY_PROVINCE, PROVINCES } from '../lib/constants';

const INITIAL_FORM = {
  title: '',
  bio: '',
  age: '',
  show_age: false,
  preferred_city: 'TP. Hồ Chí Minh',
  preferred_district: '',
  budget_min: 2000000,
  budget_max: 4500000,
  move_in_date: '',
  preferred_roommates: 1,
  preferred_gender: 'any',
  search_mode: 'seeking_room',
  listing_id: '',
  cost_per_person: '',
  spots_available: 1,
  roommate_requirements: '',
  lifestyle_preferences: {
    schedule: 'day',
    sleep_habit: 'early',
    cleanliness: 'very_clean',
    smoking: 'no',
    pets: 'no',
    cooking: 'sometimes',
    hobbies: ''
  },
  matching_preferences: {
    require_no_smoking: false,
    require_same_city: false,
    require_budget_overlap: false,
    require_no_pets: false
  }
};

export default function RoommateProfileFormPage({ user, onNavigate, onRequireAuth, onNotify }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [existing, setExisting] = useState(null);
  const [myListings, setMyListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    Promise.all([
      apiCall('/roommate/profile/me').catch(() => ({ profile: null })),
      apiCall('/landlord/listings?limit=50').catch(() => ({ items: [] }))
    ])
      .then(([profData, listData]) => {
        if (!active) return;
        setMyListings(listData.items || []);
        const p = profData.profile;
        if (p) {
          setExisting(p);
          setForm({
            title: p.title || '',
            bio: p.bio || '',
            age: p.age ?? '',
            show_age: Boolean(p.show_age),
            preferred_city: p.preferred_city || 'TP. Hồ Chí Minh',
            preferred_district: p.preferred_district || '',
            budget_min: p.budget_min ?? 0,
            budget_max: p.budget_max ?? 0,
            move_in_date: p.move_in_date || '',
            preferred_roommates: p.preferred_roommates ?? 1,
            preferred_gender: p.preferred_gender || 'any',
            search_mode: p.search_mode || 'seeking_room',
            listing_id: p.listing_id || '',
            cost_per_person: p.cost_per_person ?? '',
            spots_available: p.spots_available ?? 1,
            roommate_requirements: p.roommate_requirements || '',
            lifestyle_preferences: {
              ...INITIAL_FORM.lifestyle_preferences,
              ...(p.lifestyle_preferences || {})
            },
            matching_preferences: {
              ...INITIAL_FORM.matching_preferences,
              ...(p.matching_preferences || {})
            }
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h2 className="text-xl font-bold text-slate-900">Đăng nhập để tạo hồ sơ tìm bạn ở cùng</h2>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-4 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
        >
          Đăng nhập ngay
        </button>
      </div>
    );
  }

  const districts = DISTRICTS_BY_PROVINCE[form.preferred_city] || [];

  const handleSubmit = async e => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        age: form.age === '' ? null : Number(form.age),
        budget_min: Number(form.budget_min || 0),
        budget_max: Number(form.budget_max || 0),
        preferred_roommates: Number(form.preferred_roommates || 1),
        listing_id: form.search_mode === 'has_room' ? form.listing_id || null : null,
        cost_per_person:
          form.search_mode === 'has_room' && form.cost_per_person !== ''
            ? Number(form.cost_per_person)
            : null,
        spots_available:
          form.search_mode === 'has_room' && form.spots_available !== ''
            ? Number(form.spots_available)
            : null
      };
      const method = existing ? 'PATCH' : 'POST';
      const data = await apiCall('/roommate/profile', {
        method,
        body: JSON.stringify(payload)
      });
      setExisting(data.profile);
      onNotify?.(existing ? 'Đã cập nhật hồ sơ tìm bạn ở cùng!' : 'Đã tạo hồ sơ tìm bạn ở cùng!');
    } catch (err) {
      onNotify?.(err.message || 'Không thể lưu hồ sơ.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVisibility = async () => {
    if (!existing) return;
    setSaving(true);
    try {
      const nextHidden = !existing.is_hidden;
      const data = await apiCall('/roommate/profile/status', {
        method: 'PATCH',
        body: JSON.stringify({ is_hidden: nextHidden, is_active: !nextHidden })
      });
      setExisting(data.profile);
      onNotify?.(nextHidden ? 'Đã tạm ẩn hồ sơ.' : 'Đã bật lại hiển thị hồ sơ.');
    } catch (err) {
      onNotify?.(err.message || 'Không thể thay đổi trạng thái.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setConfirmDelete(false);
    setSaving(true);
    try {
      await apiCall('/roommate/profile', { method: 'DELETE' });
      setExisting(null);
      setForm(INITIAL_FORM);
      onNotify?.('Đã xóa hồ sơ tìm bạn ở cùng.');
    } catch (err) {
      onNotify?.(err.message || 'Không thể xóa hồ sơ.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hồ sơ tìm bạn ở cùng</h1>
          <p className="mt-1 text-sm text-slate-600">
            Email và số điện thoại của bạn luôn được giữ kín. Tuổi chỉ hiển thị nếu bạn cho phép.
          </p>
        </div>
        {existing && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleToggleVisibility}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {existing.is_hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              {existing.is_hidden ? 'Hiện hồ sơ' : 'Tạm ẩn'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              Xóa
            </button>
          </div>
        )}
      </div>

      <RoommateSubNav activePath="/roommate-finder/create-profile" onNavigate={onNavigate} />

      {loading ? (
        <div className="flex justify-center py-12 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
          Đang tải hồ sơ...
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {/* Mode selector */}
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Bạn đang ở chế độ nào?</label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                {
                  value: 'seeking_room',
                  title: 'Đang tìm phòng & bạn ở cùng',
                  desc: 'Chưa có phòng, muốn tìm người phù hợp để cùng thuê.'
                },
                {
                  value: 'has_room',
                  title: 'Đã có phòng, tìm người ở ghép',
                  desc: 'Liên kết tin đăng phòng hiện có của bạn để chia sẻ chi phí.'
                }
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, search_mode: opt.value }))}
                  className={`rounded-xl border p-4 text-left transition ${
                    form.search_mode === opt.value
                      ? 'border-teal-500 bg-teal-50 ring-1 ring-teal-500'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-bold text-slate-900">{opt.title}</div>
                  <div className="mt-1 text-xs text-slate-600">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Tiêu đề hồ sơ</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                placeholder="VD: Tìm bạn nữ ở ghép khu vực Bình Thạnh, sạch sẽ yên tĩnh"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Giới thiệu bản thân</label>
              <textarea
                rows={4}
                value={form.bio}
                onChange={e => setForm(f => ({ ...f, bio: e.target.value }))}
                placeholder="Chia sẻ ngắn gọn về công việc, thói quen sinh hoạt và mong muốn ở cùng..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Tuổi (không bắt buộc)</label>
              <input
                type="number"
                min="18"
                max="99"
                value={form.age}
                onChange={e => setForm(f => ({ ...f, age: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
              <label className="mt-1.5 inline-flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={form.show_age}
                  onChange={e => setForm(f => ({ ...f, show_age: e.target.checked }))}
                  className="rounded border-slate-300 text-teal-600"
                />
                Cho phép hiển thị tuổi công khai
              </label>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Giới tính mong muốn</label>
              <select
                value={form.preferred_gender}
                onChange={e => setForm(f => ({ ...f, preferred_gender: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              >
                <option value="any">Không yêu cầu</option>
                <option value="male">Nam</option>
                <option value="female">Nữ</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Tỉnh / Thành phố</label>
              <select
                value={form.preferred_city}
                onChange={e => setForm(f => ({ ...f, preferred_city: e.target.value, preferred_district: '' }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              >
                {PROVINCES.map(p => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Quận / Huyện</label>
              <select
                value={form.preferred_district}
                onChange={e => setForm(f => ({ ...f, preferred_district: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              >
                <option value="">Tất cả quận/huyện</option>
                {districts.map(d => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Ngân sách tối thiểu (đ/tháng)</label>
              <input
                type="number"
                min="0"
                step="100000"
                value={form.budget_min}
                onChange={e => setForm(f => ({ ...f, budget_min: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Ngân sách tối đa (đ/tháng)</label>
              <input
                type="number"
                min="0"
                step="100000"
                value={form.budget_max}
                onChange={e => setForm(f => ({ ...f, budget_max: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Ngày dự kiến chuyển vào</label>
              <input
                type="date"
                value={form.move_in_date}
                onChange={e => setForm(f => ({ ...f, move_in_date: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Số người muốn ở chung</label>
              <input
                type="number"
                min="1"
                max="10"
                value={form.preferred_roommates}
                onChange={e => setForm(f => ({ ...f, preferred_roommates: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Mode B: Has room */}
          {form.search_mode === 'has_room' && (
            <div className="space-y-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
              <h3 className="text-sm font-bold text-indigo-900">Thông tin phòng hiện có của bạn</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700">Liên kết tin đăng phòng của bạn</label>
                  <select
                    value={form.listing_id}
                    onChange={e => setForm(f => ({ ...f, listing_id: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
                  >
                    <option value="">-- Không chọn tin đăng --</option>
                    {myListings.map(l => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({l.district || l.province || ''})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Chi phí dự kiến mỗi người (đ/tháng)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.cost_per_person}
                    onChange={e => setForm(f => ({ ...f, cost_per_person: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Số chỗ còn trống</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={form.spots_available}
                    onChange={e => setForm(f => ({ ...f, spots_available: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700">Yêu cầu đối với người ở ghép</label>
                  <textarea
                    rows={2}
                    value={form.roommate_requirements}
                    onChange={e => setForm(f => ({ ...f, roommate_requirements: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Lifestyle */}
          <div>
            <h3 className="mb-3 text-sm font-bold text-slate-800">Thói quen sinh hoạt</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={form.lifestyle_preferences.schedule}
                onChange={e =>
                  setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, schedule: e.target.value } }))
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="day">Sinh hoạt ban ngày</option>
                <option value="night">Sinh hoạt ban đêm</option>
                <option value="flexible">Linh hoạt</option>
              </select>
              <select
                value={form.lifestyle_preferences.sleep_habit}
                onChange={e =>
                  setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, sleep_habit: e.target.value } }))
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="early">Ngủ sớm</option>
                <option value="late">Ngủ muộn</option>
                <option value="flexible">Linh hoạt</option>
              </select>
              <select
                value={form.lifestyle_preferences.cleanliness}
                onChange={e =>
                  setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, cleanliness: e.target.value } }))
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="very_clean">Rất gọn gàng</option>
                <option value="moderate">Gọn gàng vừa phải</option>
                <option value="relaxed">Thoải mái</option>
              </select>
              <select
                value={form.lifestyle_preferences.smoking}
                onChange={e =>
                  setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, smoking: e.target.value } }))
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="no">Không hút thuốc</option>
                <option value="outside">Hút ngoài trời</option>
                <option value="yes">Có hút thuốc</option>
              </select>
              <select
                value={form.lifestyle_preferences.pets}
                onChange={e =>
                  setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, pets: e.target.value } }))
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="no">Không nuôi thú cưng</option>
                <option value="ok">Thoải mái với thú cưng</option>
                <option value="yes">Có nuôi thú cưng</option>
              </select>
              <select
                value={form.lifestyle_preferences.cooking}
                onChange={e =>
                  setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, cooking: e.target.value } }))
                }
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="often">Thường nấu ăn</option>
                <option value="sometimes">Thỉnh thoảng nấu</option>
                <option value="rarely">Ít nấu ăn</option>
              </select>
            </div>
            <input
              type="text"
              value={form.lifestyle_preferences.hobbies}
              onChange={e =>
                setForm(f => ({ ...f, lifestyle_preferences: { ...f.lifestyle_preferences, hobbies: e.target.value } }))
              }
              placeholder="Sở thích / yêu cầu khác (VD: đọc sách, tập gym, ít dẫn bạn về phòng...)"
              className="mt-3 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
          </div>

          {/* Mandatory matching constraints */}
          <div>
            <h3 className="mb-2 text-sm font-bold text-slate-800">Điều kiện bắt buộc khi gợi ý</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[
                ['require_same_city', 'Phải cùng tỉnh/thành phố'],
                ['require_budget_overlap', 'Phải có khoảng ngân sách giao nhau'],
                ['require_no_smoking', 'Không hút thuốc'],
                ['require_no_pets', 'Không nuôi thú cưng']
              ].map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.matching_preferences[key])}
                    onChange={e =>
                      setForm(f => ({
                        ...f,
                        matching_preferences: { ...f.matching_preferences, [key]: e.target.checked }
                      }))
                    }
                    className="rounded border-slate-300 text-teal-600"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('/roommate-finder')}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Quay lại
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {existing ? 'Cập nhật hồ sơ' : 'Đăng hồ sơ'}
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Xóa hồ sơ tìm bạn ở cùng?"
        message="Hồ sơ của bạn sẽ bị xóa khỏi trang tìm bạn. Bạn có thể tạo lại bất cứ lúc nào."
        confirmLabel="Xóa hồ sơ"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
