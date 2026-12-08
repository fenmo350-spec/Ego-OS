/**
 * Local PII masking & Web Crypto encryption utilities.
 * Runs 100% locally in the browser before any text leaves the device.
 */

const DEFAULT_ORG_KEYWORDS = [
  '腾讯', '阿里', '阿里巴巴', '字节', '字节跳动', '百度', '谷歌', '微软', '华为', '美团', '京东', '网易', '小米', '拼多多', '快手', '蚂蚁',
];

const HONORIFIC_REGEX = /([\u4e00-\u9fa5]{1,2}(?:总|经理|主任|总监|组长|主管|老师|教授|博士|同学|师兄|师姐|老板|合伙人))/g;

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Mask sensitive entities in text locally.
 * @param {string} text - Raw user input
 * @param {object} options
 * @param {string[]} [options.customPersons] - User-defined person names
 * @param {string[]} [options.customOrgs] - User-defined org/company/project names
 * @returns {{ maskedText: string, entities: Array<{ type: string, original: string, placeholder: string }>, stats: Record<string, number> }}
 */
export function maskPII(text, options = {}) {
  if (!text) return { maskedText: '', entities: [], stats: {} };

  const customPersons = (options.customPersons || []).filter(Boolean);
  const customOrgs = [...DEFAULT_ORG_KEYWORDS, ...(options.customOrgs || []).filter(Boolean)];

  const entities = [];
  const stats = {};
  let masked = text;

  const replaceWithTag = (regex, type) => {
    masked = masked.replace(regex, (match) => {
      const idx = (stats[type] || 0) + 1;
      stats[type] = idx;
      const placeholder = `[${type}_${idx}]`;
      entities.push({ type, original: match, placeholder });
      return placeholder;
    });
  };

  // 1. Emails
  replaceWithTag(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, 'EMAIL');

  // 2. URLs
  replaceWithTag(/https?:\/\/[^\s\u4e00-\u9fa5]+/gi, 'URL');

  // 3. Chinese 18-digit ID card numbers
  replaceWithTag(/\b\d{17}[\dXx]\b/g, 'ID_CARD');

  // 4. Phone numbers (China mobile & general 11-digit)
  replaceWithTag(/(?<!\d)1[3-9]\d{9}(?!\d)/g, 'PHONE');

  // 5. IP addresses
  replaceWithTag(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, 'IP');

  // 6. Sensitive numeric amounts (e.g., salary/money like 35k, 50万, ¥12000)
  replaceWithTag(/(?:¥|\$|￥)\s?\d+(?:[.,]\d+)?(?:\s?[万千kKwW])?|\b\d+(?:\.\d+)?[kKwW万](?![a-zA-Z])/g, 'AMOUNT');

  // 7. User-defined custom persons
  if (customPersons.length > 0) {
    const personRegex = new RegExp(customPersons.map(escapeRegExp).join('|'), 'g');
    replaceWithTag(personRegex, 'PERSON');
  }

  // 8. User-defined + common orgs
  if (customOrgs.length > 0) {
    const sortedOrgs = [...new Set(customOrgs)].sort((a, b) => b.length - a.length);
    const orgRegex = new RegExp(sortedOrgs.map(escapeRegExp).join('|'), 'g');
    replaceWithTag(orgRegex, 'ORG');
  }

  // 9. Chinese honorifics (e.g. 李经理, 张总)
  replaceWithTag(HONORIFIC_REGEX, 'PERSON');

  // 10. @mentions
  replaceWithTag(/@[\w\u4e00-\u9fa5-]+/g, 'PERSON');

  return { maskedText: masked, entities, stats };
}

/**
 * Restore placeholders back to original text locally (for display if desired).
 */
export function unmaskPII(maskedText, entities = []) {
  let result = maskedText;
  for (const item of entities) {
    result = result.replaceAll(item.placeholder, item.original);
  }
  return result;
}

/**
 * Compute SHA-256 hash using Web Crypto (for integrity / local lock checks).
 */
export async function sha256(text) {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
