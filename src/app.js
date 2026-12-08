import {
  getAll,
  putItem,
  getSettings,
  saveSettings,
  ensureSeedData,
  exportAllData,
  importAllData,
  clearAllUserData,
  seedSampleHistory,
} from './db.js';
import { maskPII } from './privacy.js';
import { scheduleCard, getDueCards, previewIntervals, Rating, createCardState } from './fsrs.js';
import {
  hasConfiguredLLM,
  testLLMConnection,
  analyzeJournalSocratic,
  analyzeMealVLM,
  generateSkillCardFromText,
  compressImage,
} from './llm.js';
import {
  computeFlexibleStreak,
  computeDailyLoop,
  computeCrossInsights,
} from './insights.js';
import {
  BUILTIN_ARTICLES,
  filterArticlesLocally,
  processCustomArticle,
} from './news.js';

let state = {
  settings: null,
  journals: [],
  cards: [],
  meals: [],
  reviews: [],
  checkins: [],
  newsSaved: [],
  customArticles: [],
  lastJournalFeedback: '',
  activeCard: null,
  quizAnswered: false,
};

const $ = (id) => document.getElementById(id);

const PROVIDER_PRESETS = {
  deepseek: { apiBase: 'https://api.deepseek.com/v1', chatModel: 'deepseek-chat', visionModel: 'gpt-4o-mini' },
  openai: { apiBase: 'https://api.openai.com/v1', chatModel: 'gpt-4o-mini', visionModel: 'gpt-4o-mini' },
  siliconflow: { apiBase: 'https://api.siliconflow.cn/v1', chatModel: 'Qwen/Qwen2.5-7B-Instruct', visionModel: 'Qwen/Qwen2-VL-72B-Instruct' },
  ollama: { apiBase: 'http://localhost:11434/v1', chatModel: 'qwen2.5:7b', visionModel: 'llava' },
};

function showToast(message, type = 'info') {
  const container = $('toastContainer');
  if (!container) return;
  const bg = type === 'error' ? 'bg-[#FFE4E6] text-rose-950' : type === 'success' ? 'bg-[#00F5A0] text-slate-950' : 'bg-[#FFE600] text-slate-950';
  const el = document.createElement('div');
  el.className = `pointer-events-auto p-3 rounded-2xl border-2 border-slate-900 shadow-[3px_3px_0px_#0F172A] text-xs font-black ${bg}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function escapeHTML(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function switchTab(tabId) {
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `tab-${tabId}`);
  });
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('tab-btn-active', btn.dataset.tab === tabId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function reloadState() {
  await ensureSeedData();
  const [settings, journals, cards, meals, reviews, checkins, newsSaved] = await Promise.all([
    getSettings(),
    getAll('journals'),
    getAll('cards'),
    getAll('meals'),
    getAll('reviews'),
    getAll('checkins'),
    getAll('newsSaved'),
  ]);
  state = { ...state, settings, journals, cards, meals, reviews, checkins, newsSaved };
  renderAll();
}

function renderAll() {
  renderHeader();
  renderDashboard();
  renderJournals();
  renderSkills();
  renderHealth();
  renderNews();
}

function renderHeader() {
  const configured = hasConfiguredLLM(state.settings);
  const badge = $('modeBadge');
  badge.textContent = configured ? `AI 已连接 (${state.settings.chatModel})` : '演示模式 · 未配置Key';
  badge.className = configured
    ? 'bg-[#00F5A0] text-slate-900 text-[11px] font-black px-2 py-0.5 rounded-full border border-slate-900'
    : 'bg-[#FF2E93] text-white text-[11px] font-black px-2 py-0.5 rounded-full border border-slate-900';

  const allTimestamps = [
    ...state.journals.map((x) => x.createdAt),
    ...state.meals.map((x) => x.createdAt),
    ...state.reviews.map((x) => x.createdAt),
    ...state.checkins.map((x) => x.createdAt),
  ];
  $('streakCount').textContent = computeFlexibleStreak(allTimestamps);

  const due = getDueCards(state.cards);
  $('dueBadge').textContent = due.length;
}

function renderDashboard() {
  const loop = computeDailyLoop(state);
  $('loopPercentBadge').textContent = `${loop.percent}%`;
  $('loopProgressBar').style.width = `${loop.percent}%`;
  $('dailyLoopList').innerHTML = loop.items
    .map(
      (item) => `
      <div class="flex items-center justify-between cursor-pointer hover:underline" data-jump="${item.tab}">
        <span>${item.done ? '✅' : '⭕'} ${escapeHTML(item.label)}</span>
        <span class="text-slate-400">${item.done ? '已完成' : '去完成'}</span>
      </div>`
    )
    .join('');

  const insight = computeCrossInsights(state);
  $('insightTitle').textContent = insight.title;
  $('insightSummary').textContent = insight.summary;
  $('insightTip').textContent = insight.tip;

  const { blocked } = filterArticlesLocally(
    [...state.customArticles, ...BUILTIN_ARTICLES],
    state.settings.negativeTags
  );
  $('blockedCount').textContent = blocked.length;
}

function renderJournals() {
  const container = $('journalHistory');
  if (state.journals.length === 0) {
    container.innerHTML = '<div class="text-slate-400 font-medium">暂无反思记录，写下今天的第一条复盘吧！</div>';
    return;
  }
  container.innerHTML = state.journals
    .slice(0, 10)
    .map(
      (j) => `
      <div class="p-3.5 rounded-2xl border-2 border-slate-900 bg-[#FAFAFB] space-y-1.5">
        <div class="flex justify-between text-[11px] text-slate-500 font-bold">
          <span>${new Date(j.createdAt).toLocaleString()}</span>
          <span>已脱敏 ${j.entityCount || 0} 处实体</span>
        </div>
        <div class="font-bold text-slate-800">${escapeHTML(j.rawText)}</div>
        <div class="text-slate-600 bg-white p-2.5 rounded-xl border border-slate-300 whitespace-pre-wrap">${escapeHTML(j.feedback)}</div>
      </div>`
    )
    .join('');
}

function renderSkills() {
  $('totalCardsCount').textContent = `${state.cards.length} 张`;
  const due = getDueCards(state.cards);
  const trackMap = new Map();
  for (const c of state.cards) {
    trackMap.set(c.track || '通用', (trackMap.get(c.track || '通用') || 0) + 1);
  }
  $('trackStats').innerHTML = Array.from(trackMap.entries())
    .map(
      ([track, count]) => `
      <div class="p-2.5 bg-[#FFF9E6] border-2 border-slate-900 rounded-xl flex justify-between font-bold">
        <span>${escapeHTML(track)}</span>
        <span>${count} 张</span>
      </div>`
    )
    .join('');

  const container = $('quizContainer');
  if (due.length === 0) {
    container.innerHTML = `
      <div class="text-center py-10 space-y-3">
        <div class="text-4xl">🎉</div>
        <h4 class="text-lg font-black">今日 FSRS 到期卡片已全部通关！</h4>
        <p class="text-xs text-slate-600">你可以去「降噪资讯网」或左侧粘贴新笔记，随时生成新的 3 分钟实战卡。</p>
      </div>`;
    return;
  }

  const card = due[0];
  state.activeCard = card;
  state.quizAnswered = false;

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <span class="bg-[#00F5A0] border border-slate-900 text-slate-950 font-black text-xs px-2.5 py-1 rounded-xl">
        ⚡ ${escapeHTML(card.track)} · 待复习 ${due.length} 张
      </span>
      <span class="text-xs font-bold text-slate-500">稳定性 S=${card.fsrs?.stability ?? 0} 天</span>
    </div>
    <h4 class="text-base font-black text-slate-900 leading-snug">${escapeHTML(card.question)}</h4>
    <div class="space-y-2.5" id="quizOptions">
      ${card.options
        .map(
          (opt, idx) => `
          <label class="flex items-center p-3 rounded-2xl border-2 border-slate-900 bg-white hover:bg-yellow-50 cursor-pointer text-xs font-bold">
            <input type="radio" name="quiz" value="${idx}" class="mr-3 accent-[#FF2E93]">
            <span>${escapeHTML(opt)}</span>
          </label>`
        )
        .join('')}
    </div>
    <div id="quizActionArea" class="pt-2">
      <button id="submitQuizBtn" class="neo-btn w-full py-3 bg-[#0F172A] text-white font-black text-xs sm:text-sm rounded-2xl">
        🎯 提交答案
      </button>
    </div>
    <div id="quizResultBox" class="hidden space-y-3"></div>
  `;

  $('submitQuizBtn').onclick = () => handleSubmitQuiz(card);
}

async function handleSubmitQuiz(card) {
  const selected = document.querySelector('input[name="quiz"]:checked');
  if (!selected) return showToast('请先选择一个选项！', 'error');
  const chosen = Number(selected.value);
  const isCorrect = chosen === card.correctIndex;
  const intervals = previewIntervals(card.fsrs);

  $('quizActionArea').classList.add('hidden');
  const box = $('quizResultBox');
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="p-3.5 rounded-2xl border-2 border-slate-900 text-xs font-bold ${isCorrect ? 'bg-[#DCFCE7] text-emerald-950' : 'bg-[#FFE4E6] text-rose-950'}">
      <div>${isCorrect ? '🎉 回答正确！' : '⚠️ 选解非最优解'}</div>
      <div class="font-medium mt-1">${escapeHTML(card.explanation)}</div>
    </div>
    <div class="text-xs font-black text-slate-700">请选择记忆掌握度（FSRS 将自动安排下次复习时间）：</div>
    <div class="grid grid-cols-4 gap-2 text-xs font-black">
      <button data-rate="${Rating.AGAIN}" class="rate-btn neo-btn py-2 rounded-xl bg-rose-200">重来<br><span class="text-[10px] font-bold">(&lt;1天)</span></button>
      <button data-rate="${Rating.HARD}" class="rate-btn neo-btn py-2 rounded-xl bg-amber-200">困难<br><span class="text-[10px] font-bold">(${intervals[Rating.HARD]}天)</span></button>
      <button data-rate="${Rating.GOOD}" class="rate-btn neo-btn py-2 rounded-xl bg-[#00F5A0]">良好<br><span class="text-[10px] font-bold">(${intervals[Rating.GOOD]}天)</span></button>
      <button data-rate="${Rating.EASY}" class="rate-btn neo-btn py-2 rounded-xl bg-[#00D2FF]">秒杀<br><span class="text-[10px] font-bold">(${intervals[Rating.EASY]}天)</span></button>
    </div>
  `;

  box.querySelectorAll('.rate-btn').forEach((btn) => {
    btn.onclick = async () => {
      const rating = Number(btn.dataset.rate);
      const nextFsrs = scheduleCard(card.fsrs, rating);
      await putItem('cards', { ...card, fsrs: nextFsrs });
      await putItem('reviews', {
        id: `rev-${Date.now()}`,
        cardId: card.id,
        correct: isCorrect,
        rating,
        createdAt: Date.now(),
      });
      await reloadState();
    };
  });
}

function renderHealth() {
  const latest = state.meals[0];
  if (latest) {
    $('carbVal').textContent = latest.carbsRange || '--';
    $('proteinVal').textContent = latest.proteinRange || '--';
    $('giVal').textContent = `${latest.giScore ?? '--'} (${latest.giLevel || ''})`;
    $('foodStatusTag').textContent = latest.brainFogRisk || '已记录';
    $('healthAdvice').textContent = latest.advice || '';
  }

  const list = $('mealHistory');
  if (state.meals.length === 0) {
    list.innerHTML = '<div class="text-slate-400">暂无饮食记录。</div>';
    return;
  }
  list.innerHTML = state.meals
    .slice(0, 8)
    .map(
      (m) => `
      <div class="p-2.5 rounded-xl border border-slate-300 bg-[#FAFAFB] flex justify-between items-center">
        <div>
          <div class="font-bold">${escapeHTML(m.items || m.rawText)}</div>
          <div class="text-[11px] text-slate-500">${new Date(m.createdAt).toLocaleString()} · GI ${m.giScore}</div>
        </div>
        <span class="text-[11px] font-black px-2 py-0.5 rounded-lg bg-[#FFF066] border border-slate-900">${escapeHTML(m.brainFogRisk)}</span>
      </div>`
    )
    .join('');
}

function renderNews() {
  const tags = state.settings.negativeTags || [];
  $('filterTags').innerHTML = tags
    .map(
      (tag) => `
      <span class="bg-[#FFE4E6] text-[#BE123C] border-2 border-slate-900 px-2.5 py-1 rounded-xl text-xs font-black flex items-center gap-1.5">
        ${escapeHTML(tag)} <i class="fa-solid fa-xmark cursor-pointer remove-tag" data-tag="${escapeHTML(tag)}"></i>
      </span>`
    )
    .join('');

  document.querySelectorAll('.remove-tag').forEach((icon) => {
    icon.onclick = async () => {
      const nextTags = tags.filter((t) => t !== icon.dataset.tag);
      state.settings = await saveSettings({ negativeTags: nextTags });
      renderAll();
    };
  });

  const all = [...state.customArticles, ...BUILTIN_ARTICLES];
  const { passed, blocked } = filterArticlesLocally(all, tags);
  $('blockedSummaryBadge').textContent = `已拦截 ${blocked.length} 条噪音 · 保留 ${passed.length} 篇精读`;

  $('blockedNewsList').innerHTML = blocked.length
    ? blocked
        .map(
          (b) => `
          <div class="p-2.5 bg-white rounded-xl border border-slate-300 flex justify-between items-center gap-2">
            <span class="font-bold text-slate-700 truncate">${escapeHTML(b.title)}</span>
            <span class="shrink-0 bg-rose-100 text-rose-800 px-2 py-0.5 rounded-md font-black text-[10px]">${escapeHTML(b.blockedReason)}</span>
          </div>`
        )
        .join('')
    : '<div class="text-slate-500">当前没有被拦截的内容。</div>';

  $('newsFeedList').innerHTML = passed
    .map(
      (art) => `
      <div class="bg-white p-5 rounded-3xl neo-box space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="bg-[#E6F9FF] text-sky-800 border border-slate-900 text-[10px] font-black px-2 py-0.5 rounded-lg">${escapeHTML(art.topic)}</span>
          <span class="text-xs text-slate-400 font-bold">阅读用时：${escapeHTML(art.readTime || '30 秒')}</span>
        </div>
        <h5 class="text-base font-black text-slate-900 leading-snug">${escapeHTML(art.title)}</h5>
        <div class="bg-[#FFF9E6] p-3 rounded-2xl border-2 border-slate-900 text-xs space-y-1 font-medium">
          <div class="font-black text-slate-900">💡 30 秒核心提炼：</div>
          <p class="text-slate-700 leading-relaxed">${escapeHTML(art.summary)}</p>
        </div>
        <div class="flex items-center justify-between pt-1 text-xs gap-2">
          <span class="font-bold text-[#7C3AED]">反向思考：${escapeHTML(art.counterView)}</span>
          <button class="save-news-card neo-btn bg-[#FFE600] px-2.5 py-1 rounded-lg font-black text-slate-900 shrink-0" data-text="${escapeHTML(art.title + '：' + art.summary)}">
            ✨ 转为微技能卡
          </button>
        </div>
      </div>`
    )
    .join('');

  document.querySelectorAll('.save-news-card').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = '生成中...';
      try {
        const cardData = await generateSkillCardFromText(btn.dataset.text, state.settings);
        await putItem('cards', {
          id: `card-${Date.now()}`,
          ...cardData,
          createdAt: Date.now(),
          fsrs: createCardState(Date.now()),
        });
        await putItem('newsSaved', { id: `ns-${Date.now()}`, createdAt: Date.now() });
        btn.textContent = '✅ 已入记忆队列';
        await reloadState();
      } catch (err) {
        alert(err.message);
        btn.disabled = false;
        btn.textContent = '✨ 转为微技能卡';
      }
    };
  });
}

function bindEvents() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  document.body.addEventListener('click', (e) => {
    const jump = e.target.closest('[data-jump]');
    if (jump) switchTab(jump.dataset.jump);
  });

  document.querySelectorAll('.energy-btn').forEach((btn) => {
    btn.onclick = async () => {
      await putItem('checkins', {
        id: `chk-${Date.now()}`,
        level: Number(btn.dataset.energy),
        createdAt: Date.now(),
      });
      await reloadState();
      showToast('已记录此刻精力状态，将用于关联你的饮食与专注度！', 'success');
    };
  });

  $('loadSampleBtn').onclick = async () => {
    await seedSampleHistory();
    await reloadState();
    showToast('已加载 7 天示例数据，跨维关联与历史档案已点亮！', 'success');
  };

  // Live PII mask preview
  $('journalInput').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    if (!val) {
      $('liveMaskBox').classList.add('hidden');
      return;
    }
    const { maskedText } = maskPII(val, state.settings);
    $('liveMaskPreview').textContent = maskedText;
    $('liveMaskBox').classList.remove('hidden');
  });

  document.querySelectorAll('.prompt-btn').forEach((btn) => {
    btn.onclick = () => {
      $('journalInput').value = btn.dataset.prompt + '\n';
      $('journalInput').dispatchEvent(new Event('input'));
      $('journalInput').focus();
    };
  });

  $('submitJournalBtn').onclick = async () => {
    const rawText = $('journalInput').value.trim();
    if (!rawText) return showToast('请先写下一点复盘想法！', 'error');
    const btn = $('submitJournalBtn');
    btn.disabled = true;
    btn.textContent = '⏳ 本地脱敏并思考中...';
    try {
      const { maskedText, entities } = maskPII(rawText, state.settings);
      const { feedback } = await analyzeJournalSocratic(maskedText, state.settings);
      state.lastJournalFeedback = `${maskedText}\n${feedback}`;
      $('socraticFeedback').textContent = feedback;
      $('journalFeedbackBox').classList.remove('hidden');

      await putItem('journals', {
        id: `jrn-${Date.now()}`,
        rawText,
        maskedText,
        entityCount: entities.length,
        feedback,
        createdAt: Date.now(),
      });
      $('journalInput').value = '';
      $('liveMaskBox').classList.add('hidden');
      await reloadState();
      showToast('反思已保存至本地，苏格拉底追问已生成！', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🚀 本地脱敏并激发苏格拉底追问';
    }
  };

  $('journalToCardBtn').onclick = async () => {
    if (!state.lastJournalFeedback) return;
    const btn = $('journalToCardBtn');
    btn.disabled = true;
    btn.textContent = '生成中...';
    try {
      const cardData = await generateSkillCardFromText(state.lastJournalFeedback, state.settings);
      await putItem('cards', {
        id: `card-${Date.now()}`,
        ...cardData,
        createdAt: Date.now(),
        fsrs: createCardState(Date.now()),
      });
      await reloadState();
      showToast('已转化为微技能卡片并加入 FSRS 复习队列！', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ 转存为微技能卡片';
    }
  };

  $('generateCardBtn').onclick = async () => {
    const src = $('newCardSource').value.trim();
    if (!src) return showToast('请先输入一段笔记或知识点！', 'error');
    const btn = $('generateCardBtn');
    btn.disabled = true;
    btn.textContent = '生成中...';
    try {
      const cardData = await generateSkillCardFromText(src, state.settings);
      await putItem('cards', {
        id: `card-${Date.now()}`,
        ...cardData,
        createdAt: Date.now(),
        fsrs: createCardState(Date.now()),
      });
      $('newCardSource').value = '';
      await reloadState();
      showToast('新微技能卡片已加入 FSRS 队列！', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI 生成 3 分钟情境卡';
    }
  };

  $('mealImage').addEventListener('change', (e) => {
    const file = e.target.files[0];
    const preview = $('mealPreviewImg');
    if (!file) {
      preview.classList.add('hidden');
      return;
    }
    preview.src = URL.createObjectURL(file);
    preview.classList.remove('hidden');
  });

  $('analyzeMealBtn').onclick = async () => {
    const text = $('dietInput').value.trim();
    const file = $('mealImage').files[0];
    if (!text && !file) return showToast('请输入餐食描述或上传食物照片！', 'error');
    const btn = $('analyzeMealBtn');
    btn.disabled = true;
    btn.textContent = '⏳ 正在分析营养与脑雾风险...';
    try {
      const imageBase64 = file ? await compressImage(file) : null;
      const res = await analyzeMealVLM({ text, imageBase64 }, state.settings);
      await putItem('meals', {
        id: `meal-${Date.now()}`,
        rawText: text,
        ...res,
        createdAt: Date.now(),
      });
      $('dietInput').value = '';
      $('mealImage').value = '';
      $('mealPreviewImg').classList.add('hidden');
      await reloadState();
      showToast('餐食分析已保存，午后精力预测已更新！', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🥗 测算脑雾负荷与营养区间';
    }
  };

  $('addTagBtn').onclick = async () => {
    const val = $('newTagInput').value.trim();
    if (!val) return;
    const next = [...new Set([...(state.settings.negativeTags || []), val])];
    state.settings = await saveSettings({ negativeTags: next });
    $('newTagInput').value = '';
    renderAll();
  };

  $('filterArticleBtn').onclick = async () => {
    const raw = $('customArticleInput').value.trim();
    if (!raw) return alert('请粘贴要提炼的文章文本！');
    const msgEl = $('articleFilterMsg');
    msgEl.classList.remove('hidden');
    msgEl.textContent = '⏳ 正在执行语义降噪与干货提炼...';
    try {
      const res = await processCustomArticle(raw, state.settings.negativeTags, state.settings);
      if (res.isBlocked) {
        msgEl.className = 'text-xs font-bold p-2.5 rounded-xl border-2 border-slate-900 bg-[#FFE4E6] text-rose-950';
        msgEl.textContent = `🛑 已拦截噪音：${res.reason}`;
      } else {
        state.customArticles.unshift(res.article);
        $('customArticleInput').value = '';
        msgEl.className = 'text-xs font-bold p-2.5 rounded-xl border-2 border-slate-900 bg-[#DCFCE7] text-emerald-950';
        msgEl.textContent = '✅ 提炼完成，已加入右侧今日简报！';
        renderAll();
      }
    } catch (err) {
      msgEl.className = 'text-xs font-bold p-2.5 rounded-xl border-2 border-slate-900 bg-[#FFE4E6] text-rose-950';
      msgEl.textContent = err.message;
    }
  };

  // Settings Modal
  $('openSettingsBtn').onclick = () => {
    $('cfgApiBase').value = state.settings.apiBase || '';
    $('cfgApiKey').value = state.settings.apiKey || '';
    $('cfgChatModel').value = state.settings.chatModel || '';
    $('cfgVisionModel').value = state.settings.visionModel || '';
    $('cfgPersons').value = (state.settings.customPersons || []).join(', ');
    $('cfgOrgs').value = (state.settings.customOrgs || []).join(', ');
    $('settingsModal').classList.remove('hidden');
  };

  $('closeSettingsBtn').onclick = () => $('settingsModal').classList.add('hidden');

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.onclick = () => {
      const p = PROVIDER_PRESETS[btn.dataset.preset];
      if (!p) return;
      $('cfgApiBase').value = p.apiBase;
      $('cfgChatModel').value = p.chatModel;
      $('cfgVisionModel').value = p.visionModel;
      showToast(`已填入 ${btn.textContent} 预设，请补充 API Key（Ollama 无需 Key）`);
    };
  });

  $('testConnBtn').onclick = async () => {
    const btn = $('testConnBtn');
    btn.disabled = true;
    btn.textContent = '测试中...';
    try {
      const tempSettings = {
        apiBase: $('cfgApiBase').value.trim(),
        apiKey: $('cfgApiKey').value.trim(),
        chatModel: $('cfgChatModel').value.trim(),
      };
      const reply = await testLLMConnection(tempSettings);
      showToast(`连接成功！模型响应：${reply.slice(0, 20)}`, 'success');
    } catch (err) {
      showToast(`连接失败：${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🔌 测试连接';
    }
  };

  $('saveSettingsBtn').onclick = async () => {
    const splitCSV = (s) =>
      s
        .split(/[,，]/)
        .map((x) => x.trim())
        .filter(Boolean);
    state.settings = await saveSettings({
      apiBase: $('cfgApiBase').value.trim(),
      apiKey: $('cfgApiKey').value.trim(),
      chatModel: $('cfgChatModel').value.trim(),
      visionModel: $('cfgVisionModel').value.trim(),
      customPersons: splitCSV($('cfgPersons').value),
      customOrgs: splitCSV($('cfgOrgs').value),
    });
    $('settingsModal').classList.add('hidden');
    renderAll();
    showToast('设置已保存至本地！', 'success');
  };

  $('exportDataBtn').onclick = async () => {
    const dump = await exportAllData();
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `egoos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('已导出完整本地数据备份！', 'success');
  };

  $('importDataInput').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importAllData(JSON.parse(text));
      await reloadState();
      showToast('数据已成功恢复！', 'success');
    } catch (err) {
      showToast('导入失败：' + err.message, 'error');
    }
  };

  $('resetDataBtn').onclick = async () => {
    if (!confirm('确定清空所有本地日记、饮食和学习记录并恢复初始状态吗？（API 设置会保留）')) return;
    await clearAllUserData();
    await reloadState();
    $('settingsModal').classList.add('hidden');
    showToast('已清空记录并重置为初始状态。');
  };
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

bindEvents();
reloadState();
