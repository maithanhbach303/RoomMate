import React from 'react';
import { Compass, Handshake, Inbox, Sparkles, UserCog, Users } from 'lucide-react';

const TABS = [
  { path: '/roommate-finder', label: 'Khám phá', icon: Compass },
  { path: '/roommate-finder/matches', label: 'Gợi ý phù hợp', icon: Sparkles },
  { path: '/roommate-finder/requests', label: 'Lời mời', icon: Inbox },
  { path: '/roommate-finder/connections', label: 'Đã kết nối', icon: Handshake },
  { path: '/roommate-groups', label: 'Nhóm tìm phòng', icon: Users },
  { path: '/roommate-finder/create-profile', label: 'Hồ sơ của tôi', icon: UserCog }
];

export default function RoommateSubNav({ activePath, onNavigate }) {
  return (
    <nav className="mb-6 flex gap-2 overflow-x-auto pb-1">
      {TABS.map(({ path, label, icon: Icon }) => {
        const active =
          activePath === path || (path === '/roommate-groups' && activePath?.startsWith('/roommate-groups/'));
        return (
          <button
            key={path}
            type="button"
            onClick={() => onNavigate?.(path)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition ${
              active
                ? 'bg-teal-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        );
      })}
    </nav>
  );
}
