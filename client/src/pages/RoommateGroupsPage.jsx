import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Users, X } from 'lucide-react';
import RoommateGroupCard from '../components/roommate/RoommateGroupCard';
import RoommateSubNav from '../components/roommate/RoommateSubNav';
import { apiCall } from '../lib/api';
import { DISTRICTS_BY_PROVINCE, PROVINCES } from '../lib/constants';

export default function RoommateGroupsPage({ user, onNavigate, onRequireAuth, onNotify }) {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: '',
    preferred_city: 'TP. Hồ Chí Minh',
    preferred_district: '',
    total_budget: 7000000,
    target_occupants: 2
  });

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiCall('/roommate/groups');
      setGroups(data.items || []);
    } catch (err) {
      onNotify?.(err.message || 'Không thể tải danh sách nhóm.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async e => {
    e.preventDefault();
    setCreating(true);
    try {
      const data = await apiCall('/roommate/groups', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          total_budget: Number(form.total_budget || 0),
          target_occupants: Number(form.target_occupants || 2)
        })
      });
      setShowCreate(false);
      onNotify?.('Đã tạo nhóm tìm phòng!');
      onNavigate(`/roommate-groups/${data.group.id}`);
    } catch (err) {
      onNotify?.(err.message || 'Không thể tạo nhóm.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const districts = DISTRICTS_BY_PROVINCE[form.preferred_city] || [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Nhóm tìm phòng chung</h1>
          <p className="mt-1 text-sm text-slate-600">
            Cùng nhau chốt ngân sách, khu vực, lọc phòng gợi ý và lưu danh sách phòng yêu thích chung.
          </p>
        </div>
        {user && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" />
            Tạo nhóm mới
          </button>
        )}
      </div>

      <RoommateSubNav activePath="/roommate-groups" onNavigate={onNavigate} />

      {!user ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Đăng nhập để quản lý nhóm
          </button>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-12 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
          Đang tải nhóm...
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-600">Bạn chưa tham gia nhóm tìm phòng nào.</p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-4 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Tạo nhóm đầu tiên
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {groups.map(group => (
            <RoommateGroupCard key={group.id} group={group} onNavigate={onNavigate} />
          ))}
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Tạo nhóm tìm phòng</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                type="text"
                required
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="Tên nhóm (VD: Team tìm trọ Bình Thạnh)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <select
                value={form.preferred_city}
                onChange={e => setForm(f => ({ ...f, preferred_city: e.target.value, preferred_district: '' }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              >
                {PROVINCES.map(p => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select
                value={form.preferred_district}
                onChange={e => setForm(f => ({ ...f, preferred_district: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              >
                <option value="">Tất cả quận/huyện</option>
                {districts.map(d => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min="0"
                  step="500000"
                  value={form.total_budget}
                  onChange={e => setForm(f => ({ ...f, total_budget: e.target.value }))}
                  placeholder="Tổng ngân sách"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
                <input
                  type="number"
                  min="2"
                  max="12"
                  value={form.target_occupants}
                  onChange={e => setForm(f => ({ ...f, target_occupants: e.target.value }))}
                  placeholder="Số người"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                Tạo nhóm
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
