import React from 'react';
import { Calendar, Home, MapPin, Users, Wallet } from 'lucide-react';
import { formatVnd } from '../../lib/constants';
import ConnectionRequestButton from './ConnectionRequestButton';
import LifestyleTags from './LifestyleTags';
import MatchingScore from './MatchingScore';

export default function RoommateProfileCard({
  profile,
  user,
  onNavigate,
  onRequireAuth,
  onNotify,
  onStatusChange
}) {
  const initial = (profile.display_name || 'R').trim().charAt(0).toUpperCase();
  const area = [profile.preferred_district, profile.preferred_city].filter(Boolean).join(', ') || 'Chưa cập nhật';
  const isHasRoom = profile.search_mode === 'has_room';

  return (
    <article
      onClick={() => onNavigate?.(`/roommate-finder/profile/${profile.id}`)}
      className="group flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-200 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-600 text-lg font-bold text-white shadow-sm">
            {initial}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-slate-900 group-hover:text-teal-700">
              {profile.display_name}
              {profile.age ? <span className="ml-1.5 text-sm font-medium text-slate-500">{profile.age}t</span> : null}
            </h3>
            <span
              className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                isHasRoom ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'
              }`}
            >
              <Home className="h-3 w-3" />
              {isHasRoom ? 'Đã có phòng, tìm người ghép' : 'Đang tìm phòng chung'}
            </span>
          </div>
        </div>
        {profile.match && <MatchingScore match={profile.match} compact />}
      </div>

      {profile.title && (
        <p className="mt-3 line-clamp-1 text-sm font-semibold text-slate-800">{profile.title}</p>
      )}
      {profile.bio && (
        <p className="mt-1 line-clamp-2 text-sm text-slate-600">{profile.bio}</p>
      )}

      <div className="mt-3 space-y-1.5 text-xs text-slate-600">
        <div className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-teal-600" />
          <span className="truncate">{area}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Wallet className="h-3.5 w-3.5 shrink-0 text-teal-600" />
          <span>
            {isHasRoom && profile.cost_per_person
              ? `${formatVnd(profile.cost_per_person)}/người/tháng`
              : `${formatVnd(profile.budget_min || 0)} – ${formatVnd(profile.budget_max || 0)}/tháng`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-teal-600" />
            {isHasRoom && profile.spots_available
              ? `Còn ${profile.spots_available} chỗ`
              : `Tìm ${profile.preferred_roommates || 1} người ở cùng`}
          </span>
          {profile.move_in_date && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-teal-600" />
              Vào ở: {profile.move_in_date}
            </span>
          )}
        </div>
      </div>

      <div className="mt-3">
        <LifestyleTags preferences={profile.lifestyle_preferences} limit={4} />
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onNavigate?.(`/roommate-finder/profile/${profile.id}`);
          }}
          className="text-xs font-semibold text-teal-700 hover:underline"
        >
          Xem chi tiết
        </button>
        <ConnectionRequestButton
          profile={profile}
          user={user}
          onRequireAuth={onRequireAuth}
          onNavigate={onNavigate}
          onNotify={onNotify}
          onStatusChange={onStatusChange}
        />
      </div>
    </article>
  );
}
