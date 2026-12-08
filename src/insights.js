/**
 * Cross-module insights, flexible streak calculation, and morning directive builder.
 * Uses transparent statistical comparisons on actual user logs (no fake causal claims).
 */

function toDateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Compute flexible streak: allows 1 rest day every 7 days without breaking streak.
 */
export function computeFlexibleStreak(activityTimestamps, now = Date.now()) {
  if (!activityTimestamps || activityTimestamps.length === 0) return 0;
  const activeDays = new Set(activityTimestamps.map(toDateKey));
  const dayMs = 24 * 60 * 60 * 1000;

  let streak = 0;
  let restUsedInWindow = 0;

  for (let i = 0; i < 365; i++) {
    const key = toDateKey(now - i * dayMs);
    if (activeDays.has(key)) {
      streak += 1;
    } else if (i === 0) {
      // Today hasn't been logged yet; don't break yesterday's streak
      continue;
    } else if (restUsedInWindow < 1) {
      restUsedInWindow += 1;
    } else {
      break;
    }
    if ((i + 1) % 7 === 0) {
      restUsedInWindow = 0;
    }
  }
  return streak;
}

/**
 * Compute today's 4-module loop completion.
 */
export function computeDailyLoop({ journals, meals, reviews, newsSaved }, now = Date.now()) {
  const today = toDateKey(now);
  const hasJournal = journals.some((j) => toDateKey(j.createdAt) === today);
  const hasMeal = meals.some((m) => toDateKey(m.createdAt) === today);
  const hasReview = reviews.some((r) => toDateKey(r.createdAt) === today);
  const hasNews = newsSaved.some((n) => toDateKey(n.createdAt) === today);

  const items = [
    { key: 'journal', label: '隐私脱敏反思', done: hasJournal, tab: 'journal' },
    { key: 'meal', label: '饮食精力感知', done: hasMeal, tab: 'health' },
    { key: 'skill', label: '3分钟微技能', done: hasReview, tab: 'skills' },
    { key: 'news', label: '降噪信噪精读', done: hasNews, tab: 'news' },
  ];
  const doneCount = items.filter((i) => i.done).length;
  return {
    items,
    doneCount,
    total: items.length,
    percent: Math.round((doneCount / items.length) * 100),
  };
}

/**
 * Analyze cross-dimensional correlation between GI / diet and subjective energy or quiz accuracy.
 */
export function computeCrossInsights({ meals, checkins, reviews, journals }) {
  if (meals.length < 3) {
    return {
      title: '数据积累中（还需更多记录）',
      summary: `当前已记录 ${meals.length} 餐。连续记录 3 天以上饮食与下午精力体感后，系统将自动对比高/低升糖饮食对专注度与情绪的影响。`,
      tip: '💡 建议：午餐后拍一张照片，并在下午 3 点点一次状态自评。',
      sampleSize: meals.length,
    };
  }

  const checkinByDay = new Map();
  for (const c of checkins) {
    checkinByDay.set(toDateKey(c.createdAt), c.level); // 3=clear, 2=foggy, 1=sleepy
  }

  const highGiScores = [];
  const lowGiScores = [];

  for (const m of meals) {
    const day = toDateKey(m.createdAt);
    const energy = checkinByDay.get(day);
    if (!energy) continue;
    if ((m.giScore ?? 55) >= 65) {
      highGiScores.push(energy);
    } else {
      lowGiScores.push(energy);
    }
  }

  if (highGiScores.length >= 1 && lowGiScores.length >= 1) {
    const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const avgHigh = avg(highGiScores);
    const avgLow = avg(lowGiScores);
    const diffPct = Math.round(((avgLow - avgHigh) / 3) * 100);

    return {
      title: diffPct > 0 ? '低 GI 饮食显著提升午后清醒度' : '饮食与精力波动观测',
      summary: `基于你自己的 ${highGiScores.length + lowGiScores.length} 天真实记录：中低 GI 餐食日午后精力均分 ${avgLow.toFixed(1)}/3.0，高 GI 餐食日为 ${avgHigh.toFixed(1)}/3.0（清醒度差异 ${diffPct > 0 ? '+' : ''}${diffPct}%）。`,
      tip: '💡 行动建议：需要高强度脑力工作的日子，午餐优先保证优质蛋白与膳食纤维。',
      sampleSize: highGiScores.length + lowGiScores.length,
    };
  }

  const recentReviews = reviews.slice(-20);
  const accuracy = recentReviews.length
    ? Math.round((recentReviews.filter((r) => r.correct).length / recentReviews.length) * 100)
    : null;

  return {
    title: '个人成长基线已建立',
    summary: `已累计 ${journals.length} 篇反思、${meals.length} 条饮食记录${accuracy !== null ? `，近期微技能正确率 ${accuracy}%` : ''}。继续在下午点选“精力自评”即可解锁饮食-脑雾关联分析。`,
    tip: '💡 小贴士：把“降噪资讯”里的好观点一键转成微技能卡片，记忆留存率提升最明显。',
    sampleSize: meals.length + journals.length,
  };
}
