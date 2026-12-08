/**
 * FSRS (Free Spaced Repetition Scheduler) core implementation.
 * Uses power-law forgetting curve: R(t, S) = (1 + f * t / S)^(-0.5)
 * where f = 0.9^(-2) - 1 = 19/81 ≈ 0.2345679
 */

export const FSRS_FACTOR = 19 / 81;
export const TARGET_RETENTION = 0.9;

export const Rating = {
  AGAIN: 1,
  HARD: 2,
  GOOD: 3,
  EASY: 4,
};

const INITIAL_STABILITY = {
  [Rating.AGAIN]: 0.5,
  [Rating.HARD]: 1.2,
  [Rating.GOOD]: 3.0,
  [Rating.EASY]: 7.0,
};

const INITIAL_DIFFICULTY = {
  [Rating.AGAIN]: 7.5,
  [Rating.HARD]: 6.0,
  [Rating.GOOD]: 5.0,
  [Rating.EASY]: 3.0,
};

/**
 * Compute retrievability R(t, S) in [0, 1].
 * @param {number} elapsedDays - Days since last review
 * @param {number} stability - Memory stability S in days
 */
export function computeRetrievability(elapsedDays, stability) {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1;
  return Math.pow(1 + FSRS_FACTOR * (elapsedDays / stability), -0.5);
}

/**
 * Compute optimal interval (days) for target retention.
 */
export function nextInterval(stability, targetRetention = TARGET_RETENTION) {
  const interval = (stability / FSRS_FACTOR) * (Math.pow(targetRetention, -2) - 1);
  return Math.max(1, Math.round(interval));
}

/**
 * Create a new FSRS card state.
 */
export function createCardState(now = Date.now()) {
  return {
    stability: 0,
    difficulty: 5.0,
    reps: 0,
    lapses: 0,
    lastReview: null,
    due: now,
  };
}

/**
 * Update card state after a review rating.
 * @param {object} cardState
 * @param {number} rating - Rating.AGAIN | HARD | GOOD | EASY
 * @param {number} now - Timestamp in ms
 */
export function scheduleCard(cardState, rating, now = Date.now()) {
  const prev = cardState || createCardState(now);
  const dayMs = 24 * 60 * 60 * 1000;

  // First review
  if (!prev.lastReview || prev.reps === 0) {
    const stability = INITIAL_STABILITY[rating] ?? 3.0;
    const difficulty = INITIAL_DIFFICULTY[rating] ?? 5.0;
    const intervalDays = rating === Rating.AGAIN ? 0.25 : nextInterval(stability);
    return {
      stability: Number(stability.toFixed(2)),
      difficulty: Number(difficulty.toFixed(2)),
      reps: 1,
      lapses: rating === Rating.AGAIN ? 1 : 0,
      lastReview: now,
      due: now + Math.round(intervalDays * dayMs),
      intervalDays: Math.max(1, Math.round(intervalDays)),
    };
  }

  const elapsedDays = Math.max(0, (now - prev.lastReview) / dayMs);
  const r = computeRetrievability(elapsedDays, prev.stability);

  // Update difficulty (clamped 1..10)
  const deltaD = (3 - rating) * 0.6;
  const difficulty = Math.min(10, Math.max(1, prev.difficulty + deltaD));

  let stability;
  let lapses = prev.lapses || 0;

  if (rating === Rating.AGAIN) {
    lapses += 1;
    // Stability drops on lapse, but retains a fraction of prior stability
    stability = Math.max(0.5, prev.stability * 0.35);
  } else {
    const hardPenalty = rating === Rating.HARD ? 0.8 : 1.0;
    const easyBonus = rating === Rating.EASY ? 1.35 : 1.0;
    // Desirable difficulty: lower retrievability at review yields larger stability gain
    const gain =
      1 +
      Math.exp(0.6) *
        (11 - difficulty) *
        Math.pow(prev.stability, -0.2) *
        (Math.exp((1 - r) * 0.8) - 1) *
        hardPenalty *
        easyBonus;
    stability = prev.stability * gain;
  }

  const intervalDays = rating === Rating.AGAIN ? 0.5 : nextInterval(stability);
  return {
    stability: Number(stability.toFixed(2)),
    difficulty: Number(difficulty.toFixed(2)),
    reps: (prev.reps || 0) + 1,
    lapses,
    lastReview: now,
    due: now + Math.round(intervalDays * dayMs),
    intervalDays: Math.max(1, Math.round(intervalDays)),
  };
}

/**
 * Preview next interval days for all 4 ratings (for UI button labels).
 */
export function previewIntervals(cardState, now = Date.now()) {
  return {
    [Rating.AGAIN]: scheduleCard(cardState, Rating.AGAIN, now).intervalDays,
    [Rating.HARD]: scheduleCard(cardState, Rating.HARD, now).intervalDays,
    [Rating.GOOD]: scheduleCard(cardState, Rating.GOOD, now).intervalDays,
    [Rating.EASY]: scheduleCard(cardState, Rating.EASY, now).intervalDays,
  };
}

/**
 * Get cards that are due for review, sorted by lowest retrievability / earliest due.
 */
export function getDueCards(cards, now = Date.now()) {
  const dayMs = 24 * 60 * 60 * 1000;
  return [...cards]
    .filter((c) => (c.fsrs?.due ?? 0) <= now)
    .sort((a, b) => {
      const ra = a.fsrs?.lastReview
        ? computeRetrievability((now - a.fsrs.lastReview) / dayMs, a.fsrs.stability)
        : 0;
      const rb = b.fsrs?.lastReview
        ? computeRetrievability((now - b.fsrs.lastReview) / dayMs, b.fsrs.stability)
        : 0;
      return ra - rb;
    });
}
