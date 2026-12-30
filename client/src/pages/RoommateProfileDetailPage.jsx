import React, { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, Home, Loader2, MapPin, Users, Wallet } from 'lucide-react';
import ConnectionRequestButton from '../components/roommate/ConnectionRequestButton';
import LifestyleTags from '../components/roommate/LifestyleTags';
import MatchingScore from '../components/roommate/MatchingScore';
import { apiCall } from '../lib/api';
import { formatVnd } from '../lib/constants';

export default function RoommateProfileDetailPage({ profileId, user, onNavigate, onRequireAuth, onNotify }) {
  const [profile, setProfile] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiCall(`/roommate/profiles/${profileId}`)
      .then(data => {
        setProfile(data.profile);
        setIsOwner(Boolean(data.is_owner));
      })
      .catch(err => setError(err.message || 'Không thể tải hồ sơ.'))
      .finally(() => setLoading(false));
  }, [profileId, user?.id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
        Đang tải hồ sơ...
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-rose-600">{error || 'Không tìm thấy hồ sơ.'}</p>
        <button
          type="button"
          onClick={() => onNavigate('/roommate-finder')}
          className="mt-4 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Quay lại danh sách
        </button>
      </div>
    );
  }

  const initial = (profile.display_name || 'R').trim().charAt(0).toUpperCase();
  const area = [profile.preferred_district, profile.preferred_city].filter(Boolean).join(', ') || 'Chưa cập nhật';
  const isHasRoom = profile.search_mode === 'has_room';

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <button
        type="button"
        onClick={() => onNavigate('/roommate-finder')}
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Quay lại tìm bạn ở cùng
      </button>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-600 text-2xl font-bold text-white">
                  {initial}
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">
                    {profile.display_name}
                    {profile.age ? <span className="ml-2 text-lg font-medium text-slate-500">{profile.age} tuổi</span> : null}
                  </h1>
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
                    <Home className="h-3.5 w-3.5" />
                    {isHasRoom ? 'Đã có phòng, tìm người ở ghép' : 'Đang tìm phòng & bạn ở cùng'}
                  </span>
                </div>
              </div>
              {isOwner ? (
                <button
                  type="button"
                  onClick={() => onNavigate('/roommate-finder/create-profile')}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Chỉnh sửa hồ sơ
                </button>
              ) : (
                <ConnectionRequestButton
                  profile={profile}
                  user={user}
                  onRequireAuth={onRequireAuth}
                  onNavigate={onNavigate}
                  onNotify={onNotify}
                  onStatusChange={(status, reqId, convId) =>
                    setProfile(prev => ({
                      ...prev,
                      connection_status: status,
                      request_id: reqId ?? prev.request_id,
                      conversation_id: convId ?? prev.conversation_id
                    }))
                  }
                />
              )}
            </div>

            {profile.title && <h2 className="mt-5 text-lg font-bold text-slate-800">{profile.title}</h2>}
            {profile.bio && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">{profile.bio}</p>}

            <div className="mt-6 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 text-sm sm:grid-cols-2">
              <div className="flex items-center gap-2 text-slate-700">
                <MapPin className="h-4 w-4 text-teal-600" />
                <span>{area}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <Wallet className="h-4 w-4 text-teal-600" />
                <span>
                  {formatVnd(profile.budget_min || 0)} – {formatVnd(profile.budget_max || 0)}/tháng
                </span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <Users className="h-4 w-4 text-teal-600" />
                <span>Muốn ở cùng {profile.preferred_roommates || 1} người</span>
              </div>
              {profile.move_in_date && (
                <div className="flex items-center gap-2 text-slate-700">
                  <Calendar className="h-4 w-4 text-teal-600" />
                  <span>Dự kiến chuyển vào: {profile.move_in_date}</span>
                </div>
              )}
            </div>

            <div className="mt-5 border-t border-slate-100 pt-5">
              <h3 className="mb-2.5 text-sm font-bold text-slate-800">Thói quen sinh hoạt</h3>
              <LifestyleTags preferences={profile.lifestyle_preferences} limit={10} />
              {profile.lifestyle_preferences?.hobbies && (
                <p className="mt-3 text-sm text-slate-600">
                  <span className="font-semibold">Sở thích / yêu cầu khác:</span>{' '}
                  {profile.lifestyle_preferences.hobbies}
                </p>
              )}
            </div>
          </div>

          {isHasRoom && profile.linked_listing && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5">
              <h3 className="text-sm font-bold text-indigo-900">Phòng đang cần người ở ghép</h3>
              <div
                onClick={() => onNavigate(`/listings/${profile.linked_listing.id}`)}
                className="mt-3 flex cursor-pointer items-center gap-4 rounded-xl bg-white p-3 shadow-sm hover:ring-1 hover:ring-indigo-300"
              >
                {profile.linked_listing.cover_image && (
                  <img
                    src={profile.linked_listing.cover_image}
                    alt={profile.linked_listing.title}
                    className="h-20 w-24 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-slate-900">{profile.linked_listing.title}</div>
                  <div className="mt-1 text-xs text-slate-500">
                    {[profile.linked_listing.district, profile.linked_listing.province].filter(Boolean).join(', ')}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-teal-700">
                    {formatVnd(profile.cost_per_person || profile.linked_listing.price || 0)}/tháng
                    {profile.spots_available ? ` • Còn ${profile.spots_available} chỗ` : ''}
                  </div>
                </div>
              </div>
              {profile.roommate_requirements && (
                <p className="mt-3 text-xs text-slate-700">
                  <span className="font-semibold">Yêu cầu thêm:</span> {profile.roommate_requirements}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {profile.match ? (
            <MatchingScore match={profile.match} />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
              {user
                ? 'Hãy tạo hồ sơ tìm bạn của riêng bạn để xem điểm tương thích với người này.'
                : 'Đăng nhập và tạo hồ sơ để hệ thống tính điểm tương thích tự động.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
