/**
 * Configurable Roommate Matching Algorithm (0–100%).
 * Weights sum to 100 and can be tuned centrally here without changing API/UI code.
 */
export const DEFAULT_MATCHING_WEIGHTS = {
  location: 25,
  budget: 25,
  moveIn: 15,
  lifestyle: 20,
  roommates: 10,
  other: 5
};

function normStr(val) {
  return String(val || '').trim().toLowerCase();
}

function scoreLocation(a, b) {
  const cityA = normStr(a.preferred_city);
  const cityB = normStr(b.preferred_city);
  const distA = normStr(a.preferred_district);
  const distB = normStr(b.preferred_district);

  if (!cityA || !cityB) return { ratio: 0.4, reason: null };
  if (cityA !== cityB) return { ratio: 0, reason: null };
  if (distA && distB && distA === distB) {
    return { ratio: 1, reason: `Cùng khu vực ${a.preferred_district}` };
  }
  return { ratio: 0.6, reason: `Cùng thành phố ${a.preferred_city}` };
}

function scoreBudget(a, b) {
  const minA = Number(a.budget_min || 0);
  const maxA = Number(a.budget_max || minA || 0);
  const minB = Number(b.budget_min || 0);
  const maxB = Number(b.budget_max || minB || 0);

  if (maxA <= 0 || maxB <= 0) return { ratio: 0.4, reason: null };

  const overlapStart = Math.max(minA, minB);
  const overlapEnd = Math.min(maxA, maxB);
  if (overlapEnd >= overlapStart) {
    const unionSpan = Math.max(1, Math.max(maxA, maxB) - Math.min(minA, minB));
    const overlapRatio = (overlapEnd - overlapStart) / unionSpan;
    const ratio = Math.min(1, 0.7 + overlapRatio * 0.3);
    return { ratio, reason: 'Ngân sách giao nhau phù hợp' };
  }

  // No direct overlap — partial score based on gap
  const gap = overlapStart - overlapEnd;
  const avgMax = (maxA + maxB) / 2;
  const ratio = Math.max(0, 1 - gap / Math.max(1, avgMax));
  return { ratio: ratio * 0.5, reason: null };
}

function scoreMoveIn(a, b) {
  if (!a.move_in_date || !b.move_in_date) return { ratio: 0.5, reason: null };
  const tA = new Date(a.move_in_date).getTime();
  const tB = new Date(b.move_in_date).getTime();
  if (Number.isNaN(tA) || Number.isNaN(tB)) return { ratio: 0.5, reason: null };

  const diffDays = Math.abs(tA - tB) / (1000 * 60 * 60 * 24);
  if (diffDays <= 7) return { ratio: 1, reason: 'Thời gian chuyển vào rất gần nhau' };
  if (diffDays <= 30) return { ratio: 0.75, reason: 'Thời gian chuyển vào tương đồng' };
  if (diffDays <= 60) return { ratio: 0.4, reason: null };
  return { ratio: 0.1, reason: null };
}

function scoreLifestyle(a, b) {
  const la = a.lifestyle_preferences || {};
  const lb = b.lifestyle_preferences || {};
  const fields = ['schedule', 'sleep_habit', 'cleanliness', 'smoking', 'pets', 'cooking'];

  let compared = 0;
  let matched = 0;
  const reasons = [];

  for (const field of fields) {
    if (la[field] === undefined || la[field] === '' || lb[field] === undefined || lb[field] === '') {
      continue;
    }
    compared += 1;
    if (String(la[field]) === String(lb[field])) {
      matched += 1;
      if (field === 'smoking' && la[field] === 'no') reasons.push('Cùng không hút thuốc');
      if (field === 'sleep_habit') reasons.push('Cùng thói quen ngủ');
      if (field === 'cleanliness') reasons.push('Cùng mức độ gọn gàng');
      if (field === 'schedule') reasons.push('Cùng giờ giấc sinh hoạt');
    }
  }

  if (compared === 0) return { ratio: 0.5, reason: null };
  return {
    ratio: matched / compared,
    reason: reasons[0] || (matched > 0 ? 'Thói quen sinh hoạt tương đồng' : null)
  };
}

function scoreRoommates(a, b) {
  const ra = Number(a.preferred_roommates || 1);
  const rb = Number(b.preferred_roommates || 1);
  const diff = Math.abs(ra - rb);
  if (diff === 0) return { ratio: 1, reason: 'Cùng số người muốn ở chung' };
  if (diff === 1) return { ratio: 0.65, reason: null };
  return { ratio: 0.25, reason: null };
}

function scoreOther(a, b) {
  const hobbyA = normStr(a.lifestyle_preferences?.hobbies);
  const hobbyB = normStr(b.lifestyle_preferences?.hobbies);
  if (!hobbyA || !hobbyB) return { ratio: 0.5, reason: null };

  const tokensA = new Set(hobbyA.split(/[,;\s]+/).filter(Boolean));
  const tokensB = hobbyB.split(/[,;\s]+/).filter(Boolean);
  const overlap = tokensB.filter(t => tokensA.has(t)).length;
  if (overlap > 0) return { ratio: 1, reason: 'Có sở thích chung' };
  return { ratio: 0.3, reason: null };
}

/**
 * Checks mandatory constraints marked by either profile in `matching_preferences`.
 * Never uses sensitive data or guessed attributes.
 */
export function passesMandatoryConstraints(profileA, profileB) {
  const reqA = profileA.matching_preferences || {};
  const reqB = profileB.matching_preferences || {};
  const la = profileA.lifestyle_preferences || {};
  const lb = profileB.lifestyle_preferences || {};

  if (reqA.require_no_smoking && lb.smoking === 'yes') return false;
  if (reqB.require_no_smoking && la.smoking === 'yes') return false;

  if (reqA.require_same_city && normStr(profileA.preferred_city) !== normStr(profileB.preferred_city)) {
    return false;
  }
  if (reqB.require_same_city && normStr(profileA.preferred_city) !== normStr(profileB.preferred_city)) {
    return false;
  }

  if (reqA.require_budget_overlap || reqB.require_budget_overlap) {
    const overlapStart = Math.max(Number(profileA.budget_min || 0), Number(profileB.budget_min || 0));
    const overlapEnd = Math.min(Number(profileA.budget_max || 0), Number(profileB.budget_max || 0));
    if (overlapEnd < overlapStart) return false;
  }

  if (reqA.require_no_pets && lb.pets === 'yes') return false;
  if (reqB.require_no_pets && la.pets === 'yes') return false;

  return true;
}

/**
 * Calculates compatibility score (0–100) and concise match reasons between two profiles.
 */
export function calculateMatchScore(profileA, profileB, weights = DEFAULT_MATCHING_WEIGHTS) {
  if (!profileA || !profileB) {
    return { score: 0, passedMandatory: false, reasons: [], breakdown: {} };
  }

  const passedMandatory = passesMandatoryConstraints(profileA, profileB);

  const loc = scoreLocation(profileA, profileB);
  const bud = scoreBudget(profileA, profileB);
  const mov = scoreMoveIn(profileA, profileB);
  const lif = scoreLifestyle(profileA, profileB);
  const roo = scoreRoommates(profileA, profileB);
  const oth = scoreOther(profileA, profileB);

  const breakdown = {
    location: Math.round(loc.ratio * weights.location),
    budget: Math.round(bud.ratio * weights.budget),
    moveIn: Math.round(mov.ratio * weights.moveIn),
    lifestyle: Math.round(lif.ratio * weights.lifestyle),
    roommates: Math.round(roo.ratio * weights.roommates),
    other: Math.round(oth.ratio * weights.other)
  };

  const totalScore = Math.min(
    100,
    Math.max(
      0,
      breakdown.location +
        breakdown.budget +
        breakdown.moveIn +
        breakdown.lifestyle +
        breakdown.roommates +
        breakdown.other
    )
  );

  const reasons = [loc.reason, bud.reason, mov.reason, lif.reason, roo.reason, oth.reason]
    .filter(Boolean)
    .slice(0, 4);

  return {
    score: passedMandatory ? totalScore : Math.min(totalScore, 40),
    passedMandatory,
    reasons,
    breakdown
  };
}
