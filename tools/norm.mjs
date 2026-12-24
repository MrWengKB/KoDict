// 检索用的归一化：publish.mjs 建索引和导入脚本共用，网页端 js/search.js 按同一规则处理查询词
import fs from 'node:fs';
import path from 'node:path';
import Hangul from '../js/hangul.js';

const file = process.env.KODICT_VARIANTS || path.join(import.meta.dirname, '../dict/variants.tsv');
const key = new Map();
export const rows = fs.readFileSync(file, 'utf8').trimEnd().split('\n').filter(l => l[0] !== '#').map(l => l.split('\t'));
for (const [k, , , , all] of rows) for (const c of all) key.set(c, k);
/** 韩国字形、繁体、简体 → 同一个字（简体） */
export const foldHan = s => [...s].map(c => key.get(c) ?? c).join('');
/** 索引键：全角转半角、小写、去空格和连字符、字形归一。不用 NFKC，它会把 ㄱ 变成另一个码位 */
export const fold = s => foldHan(s.normalize('NFC').replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).toLowerCase().replace(/[\s\-‐–·ㆍ^]/g, ''));
/** 英文索引键：小写、去重音和首尾标点；to eat → eat */
export const enKey = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'")
  .replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^(?:to be|to|an?|the) (?=.)/, '');
/** 词条的 norm：词头、其他写法、汉字（原形和简体）、初声、罗马字 */
export const normOf = o => {
  // “가늠(을) 보다”：括号里的字可有可无
  const sq = x => x.replace(/[\s-]/g, ''), both = x => (/\(/.test(x) ? [sq(x.replace(/[()]/g, '')), sq(x.replace(/\([^()]*\)/g, ''))] : [sq(x)]);
  const out = [o.k, ...(o.alt || [])].flatMap(both), k = out[0];
  for (const h of [].concat(o.hanja || [])) out.push(h, foldHan(h.normalize('NFC')));
  if (/[가-힣]/.test(k)) out.push(Hangul.choseong(k), Hangul.romanize(k, true));
  return [...new Set(out)].filter(Boolean);
};
