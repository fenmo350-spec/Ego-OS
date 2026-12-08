/**
 * OpenAI-compatible & local Ollama LLM / VLM client for EgoOS.
 * Supports BYOK (Bring Your Own Key) and graceful local demo fallback.
 */

function normalizeBase(apiBase) {
  return (apiBase || 'https://api.openai.com/v1').replace(/\/+$/, '');
}

function isLocalEndpoint(apiBase) {
  return /localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(apiBase || '');
}

export function hasConfiguredLLM(settings) {
  return Boolean(settings?.apiKey?.trim()) || isLocalEndpoint(settings?.apiBase);
}

/**
 * Test connectivity to the configured LLM endpoint.
 */
export async function testLLMConnection(settings) {
  const reply = await chatCompletion({
    apiBase: settings.apiBase,
    apiKey: settings.apiKey,
    model: settings.chatModel,
    temperature: 0,
    messages: [{ role: 'user', content: 'Reply with OK only.' }],
  });
  return reply;
}

/**
 * Call an OpenAI-compatible /chat/completions endpoint.
 */
export async function chatCompletion({ apiBase, apiKey, model, messages, temperature = 0.5 }) {
  const url = `${normalizeBase(apiBase)}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      messages,
      temperature,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LLM 请求失败 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('LLM 返回内容为空');
  return content.trim();
}

function extractJSON(text) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('未能从模型响应中解析出 JSON');
  return JSON.parse(match[0]);
}

/**
 * Compress an image File to a lightweight JPEG base64 data URL (max 768px).
 */
export function compressImage(file, maxSize = 768, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Socratic reflection engine (receives ONLY locally masked text).
 */
export async function analyzeJournalSocratic(maskedText, settings) {
  if (!hasConfiguredLLM(settings)) {
    return {
      isDemo: true,
      feedback: [
        '【演示模式 · 未配置 API Key】以下为本地规则模拟反馈，配置 Key 后将由真实模型进行深度追问：',
        '1. 认知聚焦：你描述的卡点中，有多少属于“客观事实”，有多少属于“对他人评价的预设推断”？',
        '2. 最小行动：如果明天只允许做一件 10 分钟内能验证假设的小事，你会先做什么？',
      ].join('\n\n'),
    };
  }

  const feedback = await chatCompletion({
    apiBase: settings.apiBase,
    apiKey: settings.apiKey,
    model: settings.chatModel,
    temperature: 0.6,
    messages: [
      {
        role: 'system',
        content: [
          '你是 EgoOS 的“苏格拉底式反思导师”。用户输入的文本已在本地完成隐私脱敏（如 [PERSON_1]、[ORG_1]），请直接保留这些占位符，不要猜测真实姓名。',
          '严禁空洞安慰（如“你已经很棒了”“加油”）。请用简练、直击本质的中文输出 3 个部分：',
          '1. 【底层归因】：指出这段复盘中可能隐藏的认知偏差（如归因偏差、损失厌恶、控制二分法等）。',
          '2. 【苏格拉底追问】：提出 1-2 个让用户瞬间清醒的反问。',
          '3. 【今日最小破局动作】：给出 1 个明天 10 分钟内可落地验证的具体行动。',
        ].join('\n'),
      },
      { role: 'user', content: maskedText },
    ],
  });

  return { isDemo: false, feedback };
}

/**
 * Meal & Brain-Fog analyzer (supports VLM image + text, or text-only).
 */
export async function analyzeMealVLM({ text, imageBase64 }, settings) {
  if (!hasConfiguredLLM(settings)) {
    const highCarbHint = /面|饭|粉|奶茶|甜|蛋糕|汉堡|炸鸡/.test(text || '');
    return {
      isDemo: true,
      items: text || '图片餐食（演示估算）',
      carbsRange: highCarbHint ? '65-85g' : '40-55g',
      proteinRange: highCarbHint ? '15-25g' : '30-42g',
      giScore: highCarbHint ? 74 : 48,
      giLevel: highCarbHint ? '偏高 GI' : '中低 GI',
      brainFogRisk: highCarbHint ? '中高脑雾风险' : '低脑雾风险',
      advice: highCarbHint
        ? '【演示模式】精制碳水占比较高，餐后 1.5~2 小时可能出现血糖快速回落与犯困。建议餐后散步 10 分钟，高难工作适当延后。'
        : '【演示模式】营养结构较均衡，升糖平缓，预计午后专注力较稳定。配置 API Key 后可启用真实多模态识别。',
    };
  }

  const prompt = [
    '你是一个营养与认知精力分析助手。请根据用户的餐食描述或照片，估算营养区间与餐后“脑雾/犯困”风险。',
    '请严格只输出一个合法 JSON 对象，字段如下：',
    '{',
    '  "items": "识别出的食物简述",',
    '  "carbsRange": "例如 45-60g",',
    '  "proteinRange": "例如 25-35g",',
    '  "giScore": 55,',
    '  "giLevel": "低 GI / 中 GI / 高 GI",',
    '  "brainFogRisk": "低脑雾风险 / 中等脑雾风险 / 高脑雾风险",',
    '  "advice": "50字以内的下午工作安排与饮食微调建议"',
    '}',
  ].join('\n');

  const userContent = imageBase64
    ? [
        { type: 'text', text: text ? `餐食补充说明：${text}` : '请分析这张餐食照片的营养与脑雾风险。' },
        { type: 'image_url', image_url: { url: imageBase64 } },
      ]
    : `餐食描述：${text}`;

  const raw = await chatCompletion({
    apiBase: settings.apiBase,
    apiKey: settings.apiKey,
    model: imageBase64 ? (settings.visionModel || settings.chatModel) : settings.chatModel,
    temperature: 0.3,
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: userContent },
    ],
  });

  const parsed = extractJSON(raw);
  return { isDemo: false, ...parsed };
}

/**
 * Generate a 3-minute scenario quiz card from any note, reflection, or news insight.
 */
export async function generateSkillCardFromText(sourceText, settings) {
  if (!hasConfiguredLLM(settings)) {
    return {
      isDemo: true,
      track: '自定义知识卡',
      question: `【情境回顾】基于你的笔记「${sourceText.slice(0, 42)}...」，以下哪种做法最符合低摩擦持续精进原则？`,
      options: [
        'A. 一次性制定完美宏大的计划，要求每天执行 2 小时',
        'B. 拆解为 3 分钟可完成的最小验证动作，并设定触发场景',
        'C. 先收藏起来等以后有空再系统学习',
      ],
      correctIndex: 1,
      explanation: '将知识转化为具体触发情境下的最小可执行动作，才能真正进入长期记忆与行为习惯。',
    };
  }

  const raw = await chatCompletion({
    apiBase: settings.apiBase,
    apiKey: settings.apiKey,
    model: settings.chatModel,
    temperature: 0.4,
    messages: [
      {
        role: 'system',
        content: [
          '请把用户提供的笔记或文章精华转化为 1 道“3 分钟实战情境单选题”，用于间隔重复记忆。',
          '严格只输出合法 JSON：',
          '{',
          '  "track": "2-6字所属领域标签",',
          '  "question": "具体场景问题（50字以内）",',
          '  "options": ["A. ...", "B. ...", "C. ..."],',
          '  "correctIndex": 0,',
          '  "explanation": "白话解析（60字以内）"',
          '}',
        ].join('\n'),
      },
      { role: 'user', content: sourceText },
    ],
  });

  return { isDemo: false, ...extractJSON(raw) };
}
