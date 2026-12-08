/**
 * Signal-over-Noise News Filtering & Summarization module.
 * Filters out clickbait, gossip, panic, and marketing fluff using negative tags + optional LLM semantic check.
 */

import { chatCompletion, hasConfiguredLLM } from './llm.js';

export const BUILTIN_ARTICLES = [
  {
    id: 'art-1',
    topic: 'AI & 端侧架构',
    title: '端侧小模型与本地 RAG 成熟：个人隐私数据可以真正留在自己设备中',
    content: '随着 WebGPU 和 ONNX Runtime Web 的普及，1.5B-3B 参数的量化模型和轻量嵌入模型已可在普通笔记本和浏览器中运行。个人日记、反思与知识检索不再必须全部上传至公有云，端侧脱敏配合云端强推理正在成为个人 AI 工具的主流安全范式。',
    readTime: '40 秒',
    summary: '轻量端侧模型已能胜任实体脱敏与本地向量检索，敏感原文可 100% 留在本地。',
    counterView: '移动端浏览器内存受限，超长上下文推理仍需依赖脱敏后的云端协同。',
  },
  {
    id: 'art-2',
    topic: '认知科学',
    title: '为什么“打勾清单”会让你越打卡越焦虑？情境化微反馈才有效',
    content: '心理学研究表明，单纯勾选 Todo 清单容易制造“虚假进度感”，当某天漏掉打卡时，全有或全无效应会导致习惯彻底崩盘。相比之下，将任务转化为 3 分钟可完成的情境思考题，并允许每周弹性休息，长期留存率明显更高。',
    readTime: '30 秒',
    summary: '机械打卡易引发挫败感，用“3分钟情境微挑战 + 弹性连胜”替代更能保护内驱力。',
    counterView: '对于纯粹的肌肉记忆型习惯（如喝水、吃药），简单打勾依然比复杂交互更省力。',
  },
  {
    id: 'art-3',
    topic: '娱乐圈八卦',
    title: '某顶流深夜发文回应恋情风波，评论区彻底吵翻，网友直呼太离谱！',
    content: '昨晚某明星工作室发布声明，引发粉丝与路人激烈对立，营销号纷纷转发带节奏并附带同款链接带货……',
    readTime: '10 秒',
    summary: '',
    counterView: '',
  },
  {
    id: 'art-4',
    topic: '煽动性恐慌',
    title: '紧急预警！35岁不掌握这10个技巧马上被淘汰，看完浑身冷汗！',
    content: '还在死工资吗？如果不赶紧买课学习，今年年底前你的岗位就会被彻底取代，赶紧点击下方链接抢购……',
    readTime: '10 秒',
    summary: '',
    counterView: '',
  },
];

const CLICKBAIT_PATTERNS = [
  /震惊|细思极恐|浑身冷汗|马上被淘汰|彻底吵翻|顶流|恋情|带货|点击下方|限时抢购|不转不是/,
];

/**
 * Filter articles locally against user's negative tags & clickbait patterns.
 */
export function filterArticlesLocally(articles, negativeTags = []) {
  const passed = [];
  const blocked = [];

  for (const art of articles) {
    const haystack = `${art.topic || ''} ${art.title || ''} ${art.content || ''}`;
    const matchedTag = negativeTags.find((tag) => tag && haystack.includes(tag));
    const matchedClickbait = CLICKBAIT_PATTERNS.some((re) => re.test(haystack));

    if (matchedTag || matchedClickbait) {
      blocked.push({
        ...art,
        blockedReason: matchedTag ? `命中负向屏蔽词：${matchedTag}` : '命中情绪煽动/营销话术特征',
      });
    } else {
      passed.push(art);
    }
  }

  return { passed, blocked };
}

/**
 * Summarize & semantically filter a user-pasted article or text snippet.
 */
export async function processCustomArticle(rawText, negativeTags, settings) {
  const { blocked } = filterArticlesLocally([{ title: '', content: rawText }], negativeTags);
  if (blocked.length > 0) {
    return {
      isBlocked: true,
      reason: blocked[0].blockedReason,
    };
  }

  if (!hasConfiguredLLM(settings)) {
    return {
      isBlocked: false,
      isDemo: true,
      article: {
        id: `art-${Date.now()}`,
        topic: '自定义精读',
        title: rawText.slice(0, 36).replace(/\n/g, ' ') + (rawText.length > 36 ? '...' : ''),
        readTime: '30 秒',
        summary: `【演示提炼】${rawText.slice(0, 120)}...`,
        counterView: '配置 API Key 后，系统可自动进行语义级广告/情绪过滤，并生成批判性反方思考。',
      },
    };
  }

  const raw = await chatCompletion({
    apiBase: settings.apiBase,
    apiKey: settings.apiKey,
    model: settings.chatModel,
    temperature: 0.3,
    messages: [
      {
        role: 'system',
        content: [
          `你是一个信息降噪过滤引擎。用户的负向屏蔽概念池为：[${negativeTags.join('、')}]。`,
          '如果文章本质属于娱乐八卦、情绪煽动、制造焦虑或软文带货，请返回：{"isBlocked": true, "reason": "简述拦截原因"}。',
          '如果是高价值信息，请提炼为 30 秒极简卡片，严格返回 JSON：',
          '{"isBlocked": false, "topic": "2-6字分类", "title": "提炼后的客观标题", "readTime": "30 秒", "summary": "60字以内核心事实", "counterView": "40字以内批判性反方思考"}',
        ].join('\n'),
      },
      { role: 'user', content: rawText.slice(0, 4000) },
    ],
  });

  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('未能解析资讯处理结果');
  const parsed = JSON.parse(match[0]);

  if (parsed.isBlocked) {
    return { isBlocked: true, reason: parsed.reason || '语义判定为低信噪比内容' };
  }

  return {
    isBlocked: false,
    isDemo: false,
    article: {
      id: `art-${Date.now()}`,
      ...parsed,
    },
  };
}
