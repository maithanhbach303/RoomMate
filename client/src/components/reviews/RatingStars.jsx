import React, { useState } from 'react';
import { Star } from 'lucide-react';

export default function RatingStars({
  value = 0,
  onChange,
  size = 18,
  readOnly = false
}) {
  const [hovered, setHovered] = useState(0);
  const activeValue = !readOnly && hovered > 0 ? hovered : value;

  return (
    <div
      className="inline-flex items-center gap-0.5"
      onMouseLeave={() => !readOnly && setHovered(0)}
    >
      {[1, 2, 3, 4, 5].map(star => {
        const filled = star <= activeValue;
        return readOnly ? (
          <Star
            key={star}
            size={size}
            className={filled ? 'text-amber-400' : 'text-slate-200'}
            fill={filled ? 'currentColor' : 'none'}
          />
        ) : (
          <button
            key={star}
            type="button"
            onMouseEnter={() => setHovered(star)}
            onClick={() => onChange?.(star)}
            aria-label={`Chọn ${star} sao`}
            className="rounded p-0.5 transition hover:scale-110"
          >
            <Star
              size={size}
              className={filled ? 'text-amber-400' : 'text-slate-300'}
              fill={filled ? 'currentColor' : 'none'}
            />
          </button>
        );
      })}
    </div>
  );
}
