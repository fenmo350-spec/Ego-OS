/**
 * Local-first IndexedDB persistence layer for EgoOS.
 * Zero external dependencies; all personal data stays on the user's device.
 */

import { createCardState } from './fsrs.js';

const DB_NAME = 'EgoOS_DB';
const DB_VERSION = 1;

export const DEFAULT_SETTINGS = {
  id: 'user_settings',
  apiBase: 'https://api.deepseek.com/v1',
  apiKey: '',
  chatModel: 'deepseek-chat',
  visionModel: 'gpt-4o-mini',
  customPersons: [],
  customOrgs: [],
  negativeTags: ['娱乐圈八卦', '煽动性恐慌', '营销号带货', '情绪对立'],
};

const SEED_CARDS = [
  {
    id: 'seed-1',
    track: '分布式架构',
    question: '在微服务调用链路中，服务 A 扣款成功后调用服务 B 超时，为保障最终资金一致性且降低复杂度，哪种方案最优？',
    options: [
      'A. 立即使用强一致性 2PC 分布式锁，阻塞其余请求',
      'B. 基于本地事务消息表 + MQ 异步重试，下游做幂等校验',
      'C. 抛出异常并提示前端失败，不做补偿操作',
    ],
    correctIndex: 1,
    explanation: '2PC 锁表开销大、吞吐低且存在单点阻塞风险；本地事务消息表 + MQ 异步重试配合幂等消费，是工业界实现最终一致性的标准低成本解法。',
    createdAt: Date.now() - 86400000 * 2,
    fsrs: createCardState(Date.now() - 60000),
  },
  {
    id: 'seed-2',
    track: '二阶思维与决策',
    question: '评估一个新工具或新习惯能否长期坚持时，二阶思维最优先关注哪个指标？',
    options: [
      'A. 工具宣传的功能有多丰富、界面有多酷炫',
      'B. 连续使用 14 天后，每次录入的最低行为摩擦成本',
      'C. 别人是不是都在推荐这个工具',
    ],
    correctIndex: 1,
    explanation: '一阶思维只看功能多寡，二阶思维看系统阻力。决定留存的不是峰值意志力，而是低谷期（疲惫时）完成一次闭环的最小摩擦成本。',
    createdAt: Date.now() - 86400000,
    fsrs: createCardState(Date.now() - 30000),
  },
  {
    id: 'seed-3',
    track: '精力与生理节律',
    question: '为什么高升糖指数（高 GI）的纯精制碳水午餐容易导致下午 2 点“脑雾”？',
    options: [
      'A. 血糖快速飙升后引发胰岛素过量分泌，导致随后的反应性低血糖与困倦',
      'B. 碳水化合物会直接阻断大脑所有神经元信号',
      'C. 吃饱后胃部会消耗掉全身 90% 的氧气',
    ],
    correctIndex: 0,
    explanation: '精制碳水引起血糖过山车，胰岛素骤升后血糖快速回落，大脑供能波动并伴随色氨酸入脑增加，诱发典型的餐后困倦与专注力下降。',
    createdAt: Date.now() - 86400000,
    fsrs: createCardState(Date.now() - 10000),
  },
];

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      const stores = ['settings', 'journals', 'cards', 'meals', 'reviews', 'checkins', 'newsSaved'];
      for (const name of stores) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAll(storeName) {
  const items = await withStore(storeName, 'readonly', (s) => s.getAll());
  return (items || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function putItem(storeName, item) {
  return withStore(storeName, 'readwrite', (s) => s.put(item));
}

export async function deleteItem(storeName, id) {
  return withStore(storeName, 'readwrite', (s) => s.delete(id));
}

export async function getSettings() {
  const saved = await withStore('settings', 'readonly', (s) => s.get('user_settings'));
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial, id: 'user_settings' };
  await putItem('settings', next);
  return next;
}

export async function ensureSeedData() {
  const cards = await getAll('cards');
  if (cards.length === 0) {
    for (const c of SEED_CARDS) {
      await putItem('cards', c);
    }
  }
}

export async function exportAllData() {
  const stores = ['settings', 'journals', 'cards', 'meals', 'reviews', 'checkins', 'newsSaved'];
  const dump = { exportedAt: new Date().toISOString(), app: 'EgoOS', version: 1, data: {} };
  for (const s of stores) {
    dump.data[s] = await getAll(s);
  }
  return dump;
}

export async function importAllData(dump) {
  if (!dump?.data) throw new Error('无效的备份文件格式');
  const stores = ['settings', 'journals', 'cards', 'meals', 'reviews', 'checkins', 'newsSaved'];
  for (const s of stores) {
    if (Array.isArray(dump.data[s])) {
      for (const item of dump.data[s]) {
        if (item && item.id) {
          await putItem(s, item);
        }
      }
    }
  }
}

export async function clearAllUserData() {
  const db = await openDB();
  const stores = ['journals', 'cards', 'meals', 'reviews', 'checkins', 'newsSaved'];
  for (const name of stores) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(name, 'readwrite');
      const req = tx.objectStore(name).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }
  await ensureSeedData();
}

export async function seedSampleHistory() {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const sampleMeals = [
    {
      id: 'demo-meal-1',
      rawText: '一大碗红烧牛肉拌面 + 冰红茶',
      items: '红烧牛肉拌面、含糖冰红茶',
      carbsRange: '85-105g',
      proteinRange: '22-28g',
      giScore: 78,
      giLevel: '高 GI',
      brainFogRisk: '高脑雾风险',
      advice: '精制碳水与游离糖偏高，餐后 1.5 小时易犯困，建议散步 10 分钟。',
      createdAt: now - 3 * dayMs,
    },
    {
      id: 'demo-meal-2',
      rawText: '杂粮饭 + 清蒸鸡胸肉 + 西兰花',
      items: '杂粮饭、鸡胸肉、西兰花',
      carbsRange: '40-50g',
      proteinRange: '38-45g',
      giScore: 44,
      giLevel: '低 GI',
      brainFogRisk: '低脑雾风险',
      advice: '高蛋白低升糖搭配，下午 14:00-17:00 专注度稳定，适合深度思考。',
      createdAt: now - 2 * dayMs,
    },
    {
      id: 'demo-meal-3',
      rawText: '番茄鸡蛋盖浇饭',
      items: '白米饭、番茄炒蛋',
      carbsRange: '65-75g',
      proteinRange: '18-22g',
      giScore: 68,
      giLevel: '中高 GI',
      brainFogRisk: '中等脑雾风险',
      advice: '蛋白质略偏低，建议下午补充一杯无糖豆浆或坚果。',
      createdAt: now - 1 * dayMs,
    },
  ];

  const sampleCheckins = [
    { id: 'demo-chk-1', level: 1, createdAt: now - 3 * dayMs + 3600000 },
    { id: 'demo-chk-2', level: 3, createdAt: now - 2 * dayMs + 3600000 },
    { id: 'demo-chk-3', level: 2, createdAt: now - 1 * dayMs + 3600000 },
  ];

  const sampleJournals = [
    {
      id: 'demo-jrn-1',
      rawText: '今天在项目评审会上被质疑排期太乐观，其实我自己心里也有点虚。',
      maskedText: '今天在项目评审会上被质疑排期太乐观，其实我自己心里也有点虚。',
      entityCount: 0,
      feedback: '1. 【底层归因】：可能存在“规划谬误”（低估风险与缓冲时间）。\n2. 【苏格拉底追问】：对方质疑的是你的能力，还是缺少“风险兜底预案”？\n3. 【最小破局动作】：下次评审前，花 5 分钟列一张 Top-2 阻塞点与备选方案。',
      createdAt: now - 2 * dayMs,
    },
  ];

  for (const m of sampleMeals) await putItem('meals', m);
  for (const c of sampleCheckins) await putItem('checkins', c);
  for (const j of sampleJournals) await putItem('journals', j);
}
