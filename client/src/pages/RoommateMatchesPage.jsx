import React, { useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import RoommateProfileCard from '../components/roommate/RoommateProfileCard';
import RoommateSubNav from '../components/roommate/RoommateSubNav';
import { apiCall } from '../lib/api';

export default function RoommateMatchesPage({ user, onNavigate, onRequireAuth, onNotify }) {
  const [hasProfile, setHasProfile] = useState(true);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiCall('/roommate/matches')
      .then(data => {
        setHasProfile(Boolean(data.has_profile));
        setItems(data.items || []);
      })
      .catch(err => setError(err.message || 'Không thể tải gợi ý phù hợp.'))
      .finally(() => setLoading(false));
  }, [user?.id]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">Gợi ý bạn ở cùng phù hợp</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        Xếp hạng tự động theo khu vực (25%), ngân sách (25%), thói quen (20%), ngày chuyển vào (15%), số người (10%) và yếu tố khác (5%).
      </p>

      <RoommateSubNav activePath="/roommate-finder/matches" onNavigate={onNavigate} />

      {!user ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <p className="text-slate-700">Đăng nhập để xem danh sách người phù hợp với bạn.</p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-4 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Đăng nhập
          </button>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-14 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
          Đang tính điểm tương thích...
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>
      ) : !hasProfile ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Sparkles className="mx-auto h-10 w-10 text-teal-400" />
          <h3 className="mt-3 text-base font-bold text-slate-900">Bạn chưa có hồ sơ tìm bạn</h3>
          <p className="mt-1 text-sm text-slate-600">
            Hãy tạo hồ sơ để hệ thống gợi ý những người phù hợp nhất với bạn.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/roommate-finder/create-profile')}
            className="mt-4 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Tạo hồ sơ ngay
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-600">
          Chưa tìm thấy hồ sơ nào đáp ứng điều kiện bắt buộc của bạn. Thử nới lỏng điều kiện trong mục Hồ sơ của tôi.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map(profile => (
            <RoommateProfileCard
              key={profile.id}
              profile={profile}
              user={user}
              onNavigate={onNavigate}
              onRequireAuth={onRequireAuth}
              onNotify={onNotify}
              onStatusChange={(status, reqId, convId) =>
                setItems(prev =>
                  prev.map(p =>
                    p.id === profile.id
                      ? { ...p, connection_status: status, request_id: reqId ?? p.request_id, conversation_id: convId ?? p.conversation_id }
                      : p
                  )
                )
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
