import React, { useCallback, useEffect, useState } from 'react';
import { Handshake, Loader2, MessageCircle, Trash2, Users } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import RoommateSubNav from '../components/roommate/RoommateSubNav';
import { apiCall } from '../lib/api';
import { formatVnd } from '../lib/constants';

export default function RoommateConnectionsPage({ user, onNavigate, onRequireAuth, onNotify }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [removeTarget, setRemoveTarget] = useState(null);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiCall('/roommate/connections');
      setItems(data.items || []);
    } catch (err) {
      onNotify?.(err.message || 'Không thể tải danh sách kết nối.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDisconnect = async () => {
    if (!removeTarget) return;
    const id = removeTarget.id;
    setRemoveTarget(null);
    try {
      await apiCall(`/roommate/connections/${id}`, { method: 'DELETE' });
      setItems(prev => prev.filter(c => c.id !== id));
      onNotify?.('Đã hủy kết nối.');
    } catch (err) {
      onNotify?.(err.message || 'Không thể hủy kết nối.', 'error');
    }
  };

  const handleQuickGroup = async conn => {
    try {
      const data = await apiCall('/roommate/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: `Nhóm tìm phòng cùng ${conn.partner_name}`,
          total_budget: Math.max(4000000, (conn.partner_budget_max || 3000000) * 2),
          target_occupants: 2,
          member_ids: [conn.partner_id]
        })
      });
      onNotify?.('Đã tạo nhóm tìm phòng và gửi lời mời!');
      onNavigate(`/roommate-groups/${data.group.id}`);
    } catch (err) {
      onNotify?.(err.message || 'Không thể tạo nhóm.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Bạn ở cùng đã kết nối</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        Nhắn tin trực tiếp hoặc tạo nhóm tìm phòng chung với những người bạn đã kết nối.
      </p>

      <RoommateSubNav activePath="/roommate-finder/connections" onNavigate={onNavigate} />

      {!user ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Đăng nhập để xem kết nối
          </button>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-12 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
          Đang tải...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Handshake className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-600">Bạn chưa kết nối với ai.</p>
          <button
            type="button"
            onClick={() => onNavigate('/roommate-finder/matches')}
            className="mt-4 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Xem gợi ý phù hợp
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map(conn => (
            <div key={conn.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{conn.partner_name}</h3>
                  {conn.partner_area && <p className="mt-0.5 text-xs text-slate-500">{conn.partner_area}</p>}
                  {conn.partner_budget_max > 0 && (
                    <p className="mt-1 text-xs font-medium text-teal-700">
                      Ngân sách: {formatVnd(conn.partner_budget_min)} – {formatVnd(conn.partner_budget_max)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setRemoveTarget(conn)}
                  title="Hủy kết nối"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate(`/messages?partner=${conn.partner_id}`)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Nhắn tin
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickGroup(conn)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                >
                  <Users className="h-3.5 w-3.5" />
                  Tạo nhóm tìm phòng
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Hủy kết nối?"
        message={`Bạn muốn hủy kết nối với ${removeTarget?.partner_name || 'người này'}?`}
        confirmLabel="Hủy kết nối"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={handleDisconnect}
      />
    </div>
  );
}
