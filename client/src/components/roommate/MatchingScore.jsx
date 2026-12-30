import React from 'react';
import { Sparkles } from 'lucide-react';

export default function MatchingScore({ match, compact = false }) {
  if (!match || typeof match.score !== 'number') return null;

  const score = Math.round(match.score);
  const tone =
    score >= 80
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : score >= 60
        ? 'bg-teal-50 text-teal-700 border-teal-200'
        : score >= 40
          ? 'bg-amber-50 text-amber-700 border-amber-200'
          : 'bg-slate-50 text-slate-600 border-slate-200';

  const barTone =
    score >= 80
      ? 'bg-emerald-500'
      : score >= 60
        ? 'bg-teal-500'
        : score >= 40
          ? 'bg-amber-500'
          : 'bg-slate-400';

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tone}`}
      >
        <Sparkles className="h-3 w-3" />
        {score}% phù hợp
      </span>
    );
  }

  return (
    <div className={`rounded-xl border p-3.5 ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="h-4 w-4" />
          Độ tương thích
        </span>
        <span className="text-lg font-bold">{score}%</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/80">
        <div className={`h-full rounded-full transition-all ${barTone}`} style={{ width: `${score}%` }} />
      </div>
      {Array.isArray(match.reasons) && match.reasons.length > 0 && (
        <ul className="mt-2.5 space-y-1 text-xs opacity-90">
          {match.reasons.slice(0, 4).map((reason, idx) => (
            <li key={idx}>• {reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
