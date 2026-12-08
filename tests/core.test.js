import test from 'node:test';
import assert from 'node:assert/strict';

import { maskPII, unmaskPII } from '../src/privacy.js';
import { computeRetrievability, scheduleCard, getDueCards, previewIntervals, Rating, createCardState } from '../src/fsrs.js';
import { computeFlexibleStreak, computeDailyLoop, computeCrossInsights } from '../src/insights.js';
import { filterArticlesLocally, BUILTIN_ARTICLES } from '../src/news.js';

test('maskPII masks phones, emails, orgs, honorifics, and custom entities, and unmaskPII restores them', () => {
  const input = '今天在字节跳动和李经理、张三开会，预算50万，联系 test@example.com 或 13812345678。';
  const { maskedText, entities } = maskPII(input, {
    customPersons: ['张三'],
    customOrgs: [],
  });

  assert.ok(!maskedText.includes('字节跳动'));
  assert.ok(!maskedText.includes('李经理'));
  assert.ok(!maskedText.includes('张三'));
  assert.ok(!maskedText.includes('test@example.com'));
  assert.ok(!maskedText.includes('13812345678'));
  assert.ok(entities.length >= 5);

  const restored = unmaskPII(maskedText, entities);
  assert.equal(restored, input);
});

test('FSRS retrievability and scheduling behave monotonically with ratings', () => {
  const r0 = computeRetrievability(0, 5);
  assert.equal(r0, 1);

  const rAtS = computeRetrievability(5, 5);
  assert.ok(Math.abs(rAtS - 0.9) < 1e-6);

  const now = 1_700_000_000_000;
  const s1 = scheduleCard(createCardState(now), Rating.GOOD, now);
  assert.equal(s1.reps, 1);
  assert.ok(s1.stability >= 3);
  assert.ok(s1.due > now);

  const dayMs = 24 * 60 * 60 * 1000;
  const s2 = scheduleCard(s1, Rating.EASY, now + 3 * dayMs);
  assert.ok(s2.stability > s1.stability);

  const sLapse = scheduleCard(s2, Rating.AGAIN, now + 10 * dayMs);
  assert.equal(sLapse.lapses, 1);
  assert.ok(sLapse.stability < s2.stability);

  const due = getDueCards(
    [
      { id: 'a', fsrs: { ...s2, due: now + 100 * dayMs } },
      { id: 'b', fsrs: { ...s1, due: now - 1000 } },
    ],
    now
  );
  assert.equal(due.length, 1);
  assert.equal(due[0].id, 'b');

  const intervals = previewIntervals(s1, now + 3 * dayMs);
  assert.ok(intervals[Rating.EASY] >= intervals[Rating.GOOD]);
  assert.ok(intervals[Rating.GOOD] >= intervals[Rating.HARD]);
});

test('computeFlexibleStreak allows 1 rest day per 7-day window', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const now = new Date('2026-11-25T12:00:00Z').getTime();
  // Active today, yesterday, skipped 2 days ago, active 3 and 4 days ago
  const timestamps = [now, now - dayMs, now - 3 * dayMs, now - 4 * dayMs];
  const streak = computeFlexibleStreak(timestamps, now);
  assert.equal(streak, 4);
});

test('computeDailyLoop and computeCrossInsights summarize user activity', () => {
  const now = Date.now();
  const loop = computeDailyLoop({
    journals: [{ createdAt: now }],
    meals: [{ createdAt: now, giScore: 45 }],
    reviews: [],
    newsSaved: [],
  }, now);
  assert.equal(loop.doneCount, 2);
  assert.equal(loop.percent, 50);

  const insight = computeCrossInsights({
    meals: [
      { createdAt: now - 86400000 * 2, giScore: 75 },
      { createdAt: now - 86400000, giScore: 45 },
      { createdAt: now, giScore: 48 },
    ],
    checkins: [
      { createdAt: now - 86400000 * 2, level: 1 },
      { createdAt: now - 86400000, level: 3 },
      { createdAt: now, level: 3 },
    ],
    reviews: [{ correct: true }],
    journals: [{ createdAt: now }],
  });
  assert.ok(insight.summary.includes('3.0'));
});

test('filterArticlesLocally blocks gossip and panic articles', () => {
  const { passed, blocked } = filterArticlesLocally(BUILTIN_ARTICLES, ['娱乐圈八卦', '煽动性恐慌']);
  assert.equal(passed.length, 2);
  assert.equal(blocked.length, 2);
});
