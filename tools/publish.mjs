/*
 * 由主数据 dict/ 生成网站用的 data/。订正都直接改 dict/，再运行：
 *
 *   node tools/publish.mjs
 *   node tools/publish.mjs --without en_pivot     不收某个来源（可写多个，用逗号隔开）
 *
 * 要长期去掉某个来源，写进下面的 EXCLUDE。
 *
 * 主数据的格式：
 *   dict/words/*.jsonl  每行一个词条，按词头初声分文件。字段见 README
 *   dict/hanja.jsonl    每行一个汉字：{c, r:[[音, 训, 两头音]], simp, trad, py, pyk, st 笔画, rad 部首, edu, en}
 *   dict/en-ko.jsonl    英文词条的韩语译词：{en, pos, gloss, ko:[[词, 汉字]]}
 *   dict/variants.tsv   字形对照：归一化键（简体）、韩国字形、繁体、简体、同类全部字
 *
 * 生成的文件（词条一律用“行号”指代，即它在 words.txt 里的行，从 0 起）：
 *   index.json    version；notes 按来源（src）列出、要随释义显示的说明；starts 词条分片的起点；coverage 覆盖率
 *   words.txt     每行：词头、汉字、常用程度 0-99、其他写法（；隔开）。按词头排序。初声和罗马字由网页算出
 *   s/N.json      词条详情数组，第一条的行号是 starts[N]。up：所属词条的行号；sub：惯用语、俗语的行号
 *   zh-ko.json    中韩：归一化的中文词 → [直接译词的行号, 经英文对应的行号]
 *   en-ko.json    英韩：enKey 处理过的英文 → { w: 按义项的译词, g: 释义正好是它的行号, t: 释义里含有它的行号 }
 *                 w 每项 [原文, 词性, 义项说明, [行号，或词典没有的词 [写法, 汉字]]]
 *   hanja.json    单字详情：字 → 主数据的内容
 *   han.json      fold：每组异体字，第一个字是归一化键；pinyin：中文词用字的无调拼音
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fold, enKey, rows, normOf } from './norm.mjs';
import { reading } from './simplify.mjs';

const EXCLUDE = [];
// 网页要随释义显示的来源说明，写进 index.json 的 notes
const NOTES = { en_pivot: '此译词由程序经英文对应得来，仅供参考。' };

const ROOT = path.resolve(import.meta.dirname, '..');
const DICT = path.join(ROOT, 'dict'), SHARD_CHARS = 60_000;
const HAN = /\p{Script=Han}/u;
const LANGS = ['ko', 'zh', 'en'], LEVELS = ['고급', '중급', '초급'];
const POS = new Set('noun noun-dep pron num verb aux-v adj aux-adj adv det intj particle affix ending grammar phrase idiom proverb contr'.split(' '));
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const uniq = a => [...new Set(a)];
const fail = m => { console.error(m); process.exit(1); };

const args = process.argv.slice(2);
if (args.length && (args[0] !== '--without' || args.length !== 2)) fail('用法：node tools/publish.mjs [--without 来源,来源]');
const without = new Set([...EXCLUDE, ...(args[1] || '').split(',').filter(Boolean)]);

function* lines(f) {
  let n = 0;
  for (const l of fs.readFileSync(path.join(DICT, f), 'utf8').split('\n')) {
    n++;
    if (!l) continue;
    const at = `${f}:${n}`;
    let r;
    try { r = JSON.parse(l); } catch (e) { fail(`${at} 格式有误：${e.message}`); }
    yield [r, at];
  }
}

/* ---------- 读入和校验 ---------- */

const words = [], ids = new Map(), seenSrc = new Set(), same = new Map();
let dropped = 0;
for (const f of fs.readdirSync(path.join(DICT, 'words')).filter(f => f.endsWith('.jsonl')).sort()) {
  for (const [r, at] of lines('words/' + f)) {
    if (typeof r.id !== 'string' || !r.id || typeof r.k !== 'string' || !r.k.trim()) fail(`${at} 缺 id 或词头`);
    if (ids.has(r.id)) fail(`${at} id “${r.id}”重复，已见于 ${ids.get(r.id)}`);
    ids.set(r.id, at);
    for (const a of ['pos', 'ex', 'alt', ...LANGS]) if (!Array.isArray(r[a] ??= [])) fail(`${at} ${a} 应是数组`);
    if (/[\t\n；]/.test([r.k, r.hanja || '', ...r.alt].join(''))) fail(`${at} 词头、汉字或写法里有制表符或分号`);
    if (r.hanja && !HAN.test(r.hanja)) fail(`${at} hanja 里没有汉字`);
    for (const p of r.pos) if (!POS.has(p)) fail(`${at} 不认识的词性 ${p}`);
    if (r.level && !LEVELS.includes(r.level)) fail(`${at} 不认识的等级 ${r.level}`);
    for (const a of LANGS) for (const d of r[a]) {
      if (!(d.def || d.exp) || !d.src) fail(`${at} ${a} 有一条释义缺 def 或 src`);
      if (a !== 'ko' && d.s !== undefined && !r.ko[d.s]) fail(`${at} ${a} 的义项序号 ${d.s} 不存在`);
      seenSrc.add(d.src);
    }
    for (const x of r.ex) {
      if (!x.ko || !x.src) fail(`${at} 有一条例句缺 ko 或 src`);
      if (x.s !== undefined && !r.ko[x.s]) fail(`${at} 例句的义项序号 ${x.s} 不存在`);
    }
    if (without.size) {
      const moved = []; let n = 0;
      r.ko = r.ko.filter((d, i) => !without.has(d.src) && (moved[i] = ++n));
      for (const a of ['zh', 'en', 'ex']) r[a] = r[a].filter(d => !without.has(d.src) && (d.s === undefined || moved[d.s])).map(d => (d.s === undefined ? d : { ...d, s: moved[d.s] - 1 }));
    }
    if (!LANGS.some(a => r[a].length)) {
      if (!without.size) fail(`${at} 没有任何释义`);
      dropped++;
      continue;
    }
    // 同一写法、同一汉字、同一词性、同一释义：多半是重复录入
    const key = [r.k, r.hanja || '', r.pos.join(), ...LANGS.map(a => r[a][0]?.def || r[a][0]?.exp || '')].join('|');
    if (same.has(key)) console.warn(`提醒：${at} 与 ${same.get(key)} 内容相同（${r.k}）`); else same.set(key, at);
    words.push(r);
  }
}
for (const s of without) if (!seenSrc.has(s)) fail(`dict/ 里没有来源 ${s}`);

// 常用程度：先看等级，再看例句里的词频
const real = d => d.def && d.src !== 'en_pivot';
const graded = new Set(words.filter(r => r.level).map(r => fold(r.k)));
for (const r of words) {
  const kr = r.id.startsWith('krdict'), f = kr ? r.f || 0 : (r.f || 0) / 2; // 维基词典的同音词分不出各自的词频
  // KRDict 不给国名、语言名标等级，但한국、영어 在例句里很常见，按初级词排
  const lv = LEVELS.indexOf(r.level) + 1 || (kr && f >= 48 && r.pos.includes('noun') && !graded.has(fold(r.k)) ? 3 : 0);
  r.n = lv * 25 + Math.min(24, Math.floor(f / 4)) - (lv || kr ? 0 : 5) - (r.of ? 3 : 0);
  r.n = Math.max(0, Math.min(99, r.n));
}
words.sort((a, b) => cmp(a.k, b.k) || b.n - a.n || (a.hom || 0) - (b.hom || 0) || cmp(a.id, b.id));

/* ---------- 输出 ---------- */

const out = path.join(ROOT, 'data');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
const hash = crypto.createHash('sha256').update(JSON.stringify(NOTES));
const bytes = {};
function save(name, text) {
  const f = path.join(out, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  hash.update(name).update(text);
  const part = name.split('/')[0];
  bytes[part] = (bytes[part] || 0) + Buffer.byteLength(text);
}

// norm 里的初声和罗马字网页自己算，这里只输出归一化后仍不同的写法
save('words.txt', words.map(r => {
  const base = new Set([r.k, r.hanja || ''].map(fold)), more = [];
  for (const x of [...r.alt, ...(r.norm || normOf(r))]) if (!/^[a-z]+$|^[ㄱ-ㅎ]+$/.test(x) && !base.has(fold(x))) { base.add(fold(x)); more.push(x); }
  return `${r.k}\t${r.hanja || ''}\t${r.n}\t${more.join('；')}`.trimEnd();
}).join('\n'));

const lineOf = new Map(words.map((r, i) => [r.id, i])), sub = new Map();
words.forEach((r, i) => { if (r.of && lineOf.has(r.of)) (sub.get(r.of) || sub.set(r.of, []).get(r.of)).push(i); });
const starts = [];
{
  let buf = [], size = 0, first = 0;
  const flush = () => { if (buf.length) { save(`s/${starts.length}.json`, '[' + buf.join(',\n') + ']'); starts.push(first); buf = []; size = 0; } };
  words.forEach((r, i) => {
    const { id, norm, n, f, of, ...e } = r;
    if (lineOf.has(of)) e.up = lineOf.get(of);
    if (sub.has(id)) e.sub = sub.get(id);
    for (const k in e) if (Array.isArray(e[k]) && !e[k].length) delete e[k];
    const s = JSON.stringify(e);
    if (size && size + s.length > SHARD_CHARS) flush();
    if (!buf.length) first = i;
    buf.push(s); size += s.length;
  });
  flush();
}

const byScore = m => [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(x => x[0]);
const put = (map, key, i, score) => {
  let m = map.get(key);
  if (!m) map.set(key, m = new Map());
  if (!(m.get(i) >= score)) m.set(i, score);
};

// 中韩
const zhReal = new Map(), zhPivot = new Map();
words.forEach((r, i) => r.zh.forEach((d, s) => {
  if (!d.def) return;
  d.def.replace(/[（(〈《【\[][^）)〉》】\]]*[）)〉》】\]]/g, '').split(/[；，、。;,：:／/|“”"！？!?…\s]+/).filter(Boolean).forEach((x, j) => {
    const len = [...x].length;
    if (len > 12 || !HAN.test(x) || /[가-힣]/.test(x)) return;
    put(real(d) ? zhReal : zhPivot, fold(x), i, r.n - Math.min(d.s ?? s, 6) * 5 - Math.min(j, 4) * 3);
  });
}));
const zhKeys = uniq([...zhReal.keys(), ...zhPivot.keys()]).sort(cmp);
save('zh-ko.json', '{' + zhKeys.map(k => {
  const a = byScore(zhReal.get(k) || []), b = byScore(zhPivot.get(k) || []).filter(i => !zhReal.get(k)?.has(i));
  return JSON.stringify(k) + ':' + JSON.stringify(b.length ? [a, b] : [a]);
}).join(',\n') + '}');

// 英韩
const enWords = path.join(ROOT, '../EnDict/data/words.txt');
const known = fs.existsSync(enWords) ? new Set(fs.readFileSync(enWords, 'utf8').split('\n').map(l => enKey(l.replace(/\d$/, '')))) : null;
const forms = new Map();
words.forEach((r, i) => { for (const x of uniq([r.k, ...r.alt].map(fold))) { const l = forms.get(x); if (l) l.push(i); else forms.set(x, [i]); } });
/** 译词 → 词条行号；en 是所属的英文词。有几个汉字不同的同音词又分不清时返回 null，页面改为链接到词头 */
const locate = ([k, h], en) => {
  const l = forms.get(fold(k)) || [], top = a => (a.length ? a.reduce((a, b) => (words[b].n > words[a].n ? b : a)) : null);
  if (h) { const m = l.filter(i => words[i].hanja && fold(words[i].hanja) === fold(h)); return top(m.length ? m : l.filter(i => !words[i].hanja)); }
  if (new Set(l.map(i => words[i].hanja && fold(words[i].hanja))).size < 2) return top(l);
  return top(l.filter(i => words[i].en.some(d => ` ${enKey(d.def || '').replace(/[^\p{L}\p{N}']+/gu, ' ')} `.includes(` ${en} `))));
};
const enSense = new Map(), enGloss = new Map(), enToken = new Map();
let groups = 0, unknown = 0;
for (const [r, at] of lines('en-ko.jsonl')) {
  if (!r.en || !Array.isArray(r.ko) || !r.ko.length || r.ko.some(x => !x[0])) fail(`${at} 缺英文或译词`);
  const k = enKey(r.en);
  if (!k) continue;
  groups++;
  if (!enSense.has(k)) enSense.set(k, []);
  enSense.get(k).push([r.en, r.pos || '', r.gloss || '', uniq(r.ko.map(x => locate(x, k) ?? JSON.stringify(x))).map(x => (typeof x === 'string' ? JSON.parse(x) : x))]);
}
const STOP = new Set("a an the to of in on at by for from with and or as is be it its that this which one's one oneself someone something etc e.g i.e esp not no into up out off".split(' '));
words.forEach((r, i) => r.en.forEach((d, s) => (d.def || '').replace(/\([^()]*\)/g, ' ').split(/;|(?<!\d),(?!\d)/).forEach((x, j) => {
  const k = enKey(x);
  if (!k || !/[a-z]/.test(k) || /[가-힣]/.test(k)) return;
  const score = r.n - Math.min(d.s ?? s, 6) * 5 - Math.min(j, 4) * 3, parts = k.split(/[^\p{L}\p{N}']+/u).filter(Boolean);
  // 单词要在 EnDict 的词表里，免得把拼写错误、罗马字也做成英文词头；词组只看长度
  if (k.length <= 60 && (parts.length > 1 || !known || known.has(k) || enSense.has(k))) put(enGloss, k, i, score); else unknown++;
  if (parts.length > 1) for (const t of new Set(parts)) if (t.length > 1 && !STOP.has(t) && (!known || known.has(t))) put(enToken, t, i, score - parts.length * 2);
})));
const enKeys = uniq([...enSense.keys(), ...enGloss.keys(), ...enToken.keys()]).sort(cmp);
save('en-ko.json', '{' + enKeys.map(k => {
  const e = {}, g = enGloss.get(k), t = enToken.get(k);
  if (enSense.has(k)) e.w = enSense.get(k);
  if (g) e.g = byScore(g).slice(0, 100);
  const rest = t ? byScore(t).filter(i => !g?.has(i)).slice(0, 40) : [];
  if (rest.length) e.t = rest;
  return Object.keys(e).length ? JSON.stringify(k) + ':' + JSON.stringify(e) : null;
}).filter(Boolean).join(',\n') + '}');

// 单字
const hanja = new Map();
for (const [r, at] of lines('hanja.jsonl')) {
  if (!r.c || [...r.c].length !== 1) fail(`${at} 应是一个字`);
  if (hanja.has(r.c)) fail(`${at} 单字“${r.c}”重复`);
  hanja.set(r.c, r);
}
save('hanja.json', '{' + [...hanja.keys()].sort(cmp).map(c => {
  const { c: _, ...e } = hanja.get(c);
  for (const k in e) if (Array.isArray(e[k]) && !e[k].length) delete e[k];
  return JSON.stringify(c) + ':' + JSON.stringify(e);
}).join(',\n') + '}');

const bare = s => s.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').replace(/ɡ/g, 'g').replace(/ɑ/g, 'a');
const pinyin = {}, silent = [];
for (const c of uniq(zhKeys.flatMap(k => [...k])).filter(c => HAN.test(c)).sort(cmp)) {
  const p = hanja.get(c)?.pyk?.join(' ') || bare(reading.get(c) || '');
  if (p) pinyin[c] = p; else silent.push(c);
}
// 词头用字的拼音也要有，才能按拼音找汉字词
for (const c of uniq(words.flatMap(r => [...fold(r.hanja || '')])).filter(c => HAN.test(c)).sort(cmp)) if (!pinyin[c]) { const p = hanja.get(c)?.pyk?.join(' ') || bare(reading.get(c) || ''); if (p) pinyin[c] = p; }
save('han.json', JSON.stringify({ fold: rows.map(r => r[0] + [...r[4]].filter(c => c !== r[0]).join('')), pinyin }));

const count = f => words.filter(f).length;
const reach = map => { const s = new Set(); for (const v of map.values()) for (const i of v.keys()) s.add(i); return s.size; };
const sino = words.filter(r => r.origin === 'hanja' || r.origin === 'mixed');
const coverage = {
  words: words.length, ko: count(r => r.ko.length), zh: count(r => r.zh.some(d => d.src !== 'en_pivot')), zhPivotOnly: count(r => r.zh.length && r.zh.every(d => d.src === 'en_pivot')), en: count(r => r.en.length),
  zhKo: { terms: zhReal.size, pivotOnly: zhKeys.length - zhReal.size, words: reach(zhReal) },
  enKo: { terms: uniq([...enSense.keys(), ...enGloss.keys()]).length, senses: groups, words: reach(enGloss) },
  hanjaWords: count(r => r.hanja), sino: sino.length, sinoMarked: sino.filter(r => r.hanja).length, level: LEVELS.map(l => count(r => r.level === l)), hanja: hanja.size,
};
const version = hash.digest('hex').slice(0, 10), total = Object.values(bytes).reduce((a, b) => a + b);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version, words: words.length, mb: Math.round(total / 1e6), notes: NOTES, coverage, starts }));

const pct = (n, of = words.length) => `${n}（${(n / of * 100).toFixed(1)}%）`;
console.log(`版本 ${version}，共 ${(total / 1e6).toFixed(1)} MB；词条分片 ${starts.length} 个
词条 ${words.length}${without.size ? `（不收 ${[...without].join('、')}，去掉 ${dropped} 条）` : ''}；初级 ${coverage.level[2]}、中级 ${coverage.level[1]}、高级 ${coverage.level[0]}
韩韩 ${pct(coverage.ko)}
韩汉 ${pct(coverage.zh)}；另有 ${pct(coverage.zhPivotOnly)} 只有经英文对应的参考译词
韩英 ${pct(coverage.en)}
汉韩 中文词 ${coverage.zhKo.terms} 个，可查到 ${coverage.zhKo.words} 条；另有 ${coverage.zhKo.pivotOnly} 个中文词只经英文对应
英韩 英文词语 ${coverage.enKo.terms} 个，可查到 ${coverage.enKo.words} 条；分义项译词 ${groups} 组；${known ? `${unknown} 处单词不在 EnDict 词表，未做词头` : '没有找到 EnDict，未核对英文词头'}
汉字标注 ${pct(coverage.hanjaWords)}；汉字词 ${sino.length} 条中有标注的 ${pct(coverage.sinoMarked, sino.length || 1)}
单字 ${hanja.size}`);
console.log('字节：', bytes);
if (silent.length) console.log(`没有拼音的字 ${silent.length} 个：${silent.slice(0, 40).join('')}`);
