import React from 'react';

const SCHEDULE_LABELS = {
  day: 'Sinh hoạt ban ngày',
  night: 'Sinh hoạt ban đêm',
  flexible: 'Giờ giấc linh hoạt'
};

const SLEEP_LABELS = {
  early: 'Ngủ sớm',
  late: 'Ngủ muộn',
  flexible: 'Giờ ngủ linh hoạt'
};

const CLEAN_LABELS = {
  very_clean: 'Rất gọn gàng',
  moderate: 'Gọn gàng vừa phải',
  relaxed: 'Thoải mái'
};

const SMOKING_LABELS = {
  no: 'Không hút thuốc',
  yes: 'Có hút thuốc',
  outside: 'Hút ngoài trời'
};

const PETS_LABELS = {
  no: 'Không nuôi thú cưng',
  yes: 'Có nuôi thú cưng',
  ok: 'Thoải mái với thú cưng'
};

const COOKING_LABELS = {
  often: 'Thường nấu ăn',
  sometimes: 'Thỉnh thoảng nấu',
  rarely: 'Ít nấu ăn'
};

export default function LifestyleTags({ preferences = {}, limit = 6 }) {
  const tags = [];
  if (preferences.schedule && SCHEDULE_LABELS[preferences.schedule]) {
    tags.push(SCHEDULE_LABELS[preferences.schedule]);
  }
  if (preferences.sleep_habit && SLEEP_LABELS[preferences.sleep_habit]) {
    tags.push(SLEEP_LABELS[preferences.sleep_habit]);
  }
  if (preferences.cleanliness && CLEAN_LABELS[preferences.cleanliness]) {
    tags.push(CLEAN_LABELS[preferences.cleanliness]);
  }
  if (preferences.smoking && SMOKING_LABELS[preferences.smoking]) {
    tags.push(SMOKING_LABELS[preferences.smoking]);
  }
  if (preferences.pets && PETS_LABELS[preferences.pets]) {
    tags.push(PETS_LABELS[preferences.pets]);
  }
  if (preferences.cooking && COOKING_LABELS[preferences.cooking]) {
    tags.push(COOKING_LABELS[preferences.cooking]);
  }

  if (!tags.length) return null;
  const shown = tags.slice(0, limit);
  const rest = tags.length - shown.length;

  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map(label => (
        <span
          key={label}
          className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600"
        >
          {label}
        </span>
      ))}
      {rest > 0 && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
          +{rest}
        </span>
      )}
    </div>
  );
}
