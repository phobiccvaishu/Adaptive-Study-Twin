/**
 * Topic mastery: which topics the student is weak at, from their quiz results.
 * Mastery is an exponentially weighted average of quiz scores (recent quizzes
 * count more), so a topic stops being "weak" once the student improves.
 */

export const WEAK_THRESHOLD = 0.7;
const RECENT_WEIGHT = 0.5;

export function topicKey(topic) {
  return String(topic || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
}

/** @returns new mastery in [0,1] after a quiz scoring `percent` (0-100). */
export function updateMastery(previous, percent) {
  const p = Math.min(100, Math.max(0, Number(percent) || 0)) / 100;
  if (previous === null || previous === undefined || !Number.isFinite(previous)) return p;
  return (1 - RECENT_WEIGHT) * previous + RECENT_WEIGHT * p;
}

/** Weakest topics first. `stats` rows: {topic, subject, mastery, attempts, lastPercent}. */
export function pickWeakTopics(stats, { limit = 5 } = {}) {
  return stats
    .filter((s) => s.attempts > 0 && s.mastery < WEAK_THRESHOLD)
    .sort((a, b) => a.mastery - b.mastery || b.updatedAt - a.updatedAt)
    .slice(0, limit);
}
