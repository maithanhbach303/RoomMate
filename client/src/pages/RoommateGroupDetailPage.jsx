import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Loader2, MapPin, Trash2, UserPlus, Users, Wallet } from 'lucide-react';
import SharedListingCard from '../components/roommate/SharedListingCard';
import { apiCall } from '../lib/api';
import { formatVnd } from '../lib/constants';

export default function RoommateGroupDetailPage({
  groupId,
  user,
  onNavigate,
  onNotify,
  onBookViewing
}) {
  const [detail, setDetail] = useState(null);
  const [recommended, setRecommended] = useState([]);
  const [connections, setConnections] = useState([]);
  const [inviteUserId, setInviteUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyListingId, setBusyListingId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [gData, connData] = await Promise.all([
        apiCall(`/roommate/groups/${groupId}`),
        apiCall('/roommate/connections').catch(() => ({ items: [] }))
      ]);
      setDetail(gData);
      setConnections(connData.items || []);

      if (gData.my_status === 'accepted') {
        const rec = await apiCall(`/roommate/groups/${groupId}/listings`).catch(() => ({ items: [] }));
        setRecommended(rec.items || []);
      }
    } catch (err) {
      setError(err.message || 'Không thể tải thông tin nhóm.');
    } finally {
      setLoading(false);
    }
  }, [groupId, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAcceptInvite = async () => {
    try {
      await apiCall(`/roommate/groups/${groupId}/members/${user.id}/accept`, { method: 'PATCH' });
      onNotify?.('Bạn đã tham gia nhóm tìm phòng!');
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể chấp nhận lời mời.', 'error');
    }
  };

  const handleInvite = async () => {
    if (!inviteUserId) return;
    try {
      await apiCall(`/roommate/groups/${groupId}/invite`, {
        method: 'POST',
        body: JSON.stringify({ user_id: inviteUserId })
      });
      setInviteUserId('');
      onNotify?.('Đã gửi lời mời tham gia nhóm!');
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể gửi lời mời.', 'error');
    }
  };

  const handleRemoveMember = async targetId => {
    try {
      await apiCall(`/roommate/groups/${groupId}/members/${targetId}`, { method: 'DELETE' });
      onNotify?.(targetId === user.id ? 'Đã rời khỏi nhóm.' : 'Đã xóa thành viên khỏi nhóm.');
      if (targetId === user.id) {
        onNavigate('/roommate-groups');
      } else {
        await load();
      }
    } catch (err) {
      onNotify?.(err.message || 'Không thể cập nhật thành viên.', 'error');
    }
  };

  const handleToggleFavorite = async (listing, alreadySaved) => {
    setBusyListingId(listing.id);
    try {
      if (alreadySaved) {
        await apiCall(`/roommate/groups/${groupId}/favorites/${listing.id}`, { method: 'DELETE' });
        onNotify?.('Đã bỏ lưu phòng khỏi nhóm.');
      } else {
        await apiCall(`/roommate/groups/${groupId}/favorites`, {
          method: 'POST',
          body: JSON.stringify({ listing_id: listing.id })
        });
        onNotify?.('Đã lưu phòng vào danh sách chung!');
      }
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể cập nhật danh sách yêu thích.', 'error');
    } finally {
      setBusyListingId('');
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
        Đang tải nhóm...
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-rose-600">{error || 'Không tìm thấy nhóm.'}</p>
        <button
          type="button"
          onClick={() => onNavigate('/roommate-groups')}
          className="mt-4 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Quay lại danh sách nhóm
        </button>
      </div>
    );
  }

  const { group, members, favorites, my_role: myRole, my_status: myStatus } = detail;
  const savedIds = new Set((favorites || []).map(f => f.listing_id));
  const memberIds = new Set((members || []).map(m => m.user_id));
  const invitable = connections.filter(c => !memberIds.has(c.partner_id));
  const area = [group.preferred_district, group.preferred_city].filter(Boolean).join(', ') || 'Linh hoạt khu vực';

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <button
        type="button"
        onClick={() => onNavigate('/roommate-groups')}
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Quay lại danh sách nhóm
      </button>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{group.name}</h1>
            <div className="mt-2 flex flex-wrap gap-4 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-teal-600" />
                {area}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-teal-600" />
                Tổng ngân sách: {formatVnd(group.total_budget || 0)}/tháng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-4 w-4 text-teal-600" />
                Mục tiêu {group.target_occupants || 2} người
              </span>
            </div>
          </div>
          {myStatus === 'invited' && (
            <button
              type="button"
              onClick={handleAcceptInvite}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            >
              <Check className="h-4 w-4" />
              Chấp nhận tham gia
            </button>
          )}
        </div>

        {/* Members */}
        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-800">Thành viên ({members.length})</h2>
            {myStatus === 'accepted' && invitable.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={inviteUserId}
                  onChange={e => setInviteUserId(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <option value="">Chọn bạn đã kết nối...</option>
                  {invitable.map(c => (
                    <option key={c.partner_id} value={c.partner_id}>
                      {c.partner_name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!inviteUserId}
                  onClick={handleInvite}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Mời vào nhóm
                </button>
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {members.map(m => (
              <div
                key={m.id}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                <span>{m.display_name}</span>
                {m.role === 'owner' && (
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">
                    Trưởng nhóm
                  </span>
                )}
                {m.status === 'invited' && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                    Đang mời
                  </span>
                )}
                {(myRole === 'owner' && m.user_id !== user.id) || (m.user_id === user.id && m.role !== 'owner') ? (
                  <button
                    type="button"
                    onClick={() => handleRemoveMember(m.user_id)}
                    className="text-slate-400 hover:text-rose-600"
                    title="Xóa / Rời nhóm"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Shared Favorites */}
      {myStatus === 'accepted' && (
        <>
          <section className="mt-8">
            <h2 className="mb-3 text-lg font-bold text-slate-900">
              Phòng yêu thích chung ({favorites.length})
            </h2>
            {favorites.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                Chưa có phòng nào được lưu trong nhóm. Hãy chọn từ danh sách phòng gợi ý bên dưới.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {favorites.map(f => (
                  <SharedListingCard
                    key={f.id}
                    listing={f.listing}
                    isSaved
                    busy={busyListingId === f.listing_id}
                    onOpenDetail={id => onNavigate(`/listings/${id}`)}
                    onToggleFavorite={l => handleToggleFavorite(l, true)}
                    onBookViewing={onBookViewing}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="mt-10">
            <h2 className="mb-3 text-lg font-bold text-slate-900">
              Phòng gợi ý phù hợp với nhóm ({recommended.length})
            </h2>
            {recommended.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                Chưa có phòng trống phù hợp với tổng ngân sách và khu vực của nhóm.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {recommended.map(listing => (
                  <SharedListingCard
                    key={listing.id}
                    listing={listing}
                    isSaved={savedIds.has(listing.id)}
                    busy={busyListingId === listing.id}
                    onOpenDetail={id => onNavigate(`/listings/${id}`)}
                    onToggleFavorite={l => handleToggleFavorite(l, savedIds.has(l.id))}
                    onBookViewing={onBookViewing}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
