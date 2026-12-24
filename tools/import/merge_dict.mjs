/*
 * 合并各来源，写成主数据格式。
 *
 *   node tools/import/merge_dict.mjs 解析结果目录 输出目录 [--limit N]   合并到输出目录（如 ../KoDict-raw/dict-new）；--limit 只用 KRDict 前 N 条试跑
 *   node tools/import/merge_dict.mjs --apply 输出目录 [dict目录]          把输出目录并入 dict/（可给另一个目录代替，用来试跑）
 *
 * --apply 只补 dict/ 里没有的词条，以及已有词条空着的字段；已有内容一律不动。
 * 人工删掉的词条把 id 记在 dict/removed.txt（每行一个），以后导入就不会再加回来。
 *
 * 输出目录里要先有 build_hanja.mjs 生成的 hanja.jsonl 和 variants.tsv。
 */
import fs from 'node:fs';
import path from 'node:path';
import Hangul from '../../js/hangul.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DICT = process.argv[2] === '--apply' && process.argv[4] ? path.resolve(process.argv[4]) : path.join(ROOT, 'dict');
const readLines = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
const readJ = f => readLines(f).map(l => JSON.parse(l));
const writeJ = (f, l) => fs.writeFileSync(f, l.map(o => JSON.stringify(o)).join('\n') + '\n');

/* ---------- 分片：词头的初声（紧音归入平音），文件名用罗马字 ---------- */

const NAMES = { ㄱ: 'g', ㄲ: 'g', ㄴ: 'n', ㄷ: 'd', ㄸ: 'd', ㄹ: 'r', ㅁ: 'm', ㅂ: 'b', ㅃ: 'b', ㅅ: 's', ㅆ: 's', ㅇ: 'ng', ㅈ: 'j', ㅉ: 'j', ㅊ: 'ch', ㅋ: 'k', ㅌ: 't', ㅍ: 'p', ㅎ: 'h' };
const shardOf = o => { const c = o.k.replace(/^[^가-힣ㄱ-ㅎ]+/, '')[0]; return NAMES[/[가-힣]/.test(c) ? Hangul.choseong(c) : c] || 'other'; };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const readWords = dir => (fs.existsSync(path.join(dir, 'words')) ? fs.readdirSync(path.join(dir, 'words')).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => readJ(path.join(dir, 'words', f))) : []);
function writeWords(dir, list) {
  fs.mkdirSync(path.join(dir, 'words'), { recursive: true });
  for (const f of fs.readdirSync(path.join(dir, 'words'))) if (f.endsWith('.jsonl')) fs.unlinkSync(path.join(dir, 'words', f));
  const g = new Map();
  for (const o of list) { const s = shardOf(o); (g.get(s) || g.set(s, []).get(s)).push(o); }
  for (const [s, l] of g) writeJ(path.join(dir, 'words', s + '.jsonl'), l.sort((a, b) => cmp(a.k, b.k) || (a.hom || 0) - (b.hom || 0) || cmp(a.id, b.id)));
}
const empty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

if (process.argv[2] === '--apply') {
  const from = process.argv[3], removed = new Set(readLines(path.join(DICT, 'removed.txt')).map(l => l.split(/\s/)[0]));
  if (!from || !fs.existsSync(path.join(from, 'words'))) { console.error('输出目录里没有 words/'); process.exit(1); }
  const stat = { 新增: 0, 补字段: 0, 未变: 0, 跳过已删: 0 };
  const merge = (old, nw, key) => {
    const at = new Map(old.map(o => [key(o), o]));
    for (const o of nw) {
      if (removed.has(key(o))) { stat.跳过已删++; continue; }
      const e = at.get(key(o));
      if (!e) { old.push(o); at.set(key(o), o); stat.新增++; continue; }
      // zh、en 和例句的 s 指向韩语义项的序号：韩语释义改过，就不能再把按序号对应的内容补进去
      const same = JSON.stringify(e.ko || []) === JSON.stringify(o.ko || []);
      let n = 0;
      for (const f of Object.keys(o)) {
        if (empty(o[f]) || !empty(e[f])) continue;
        const v = same || !['zh', 'en', 'ex'].includes(f) || empty(e.ko) ? o[f] : o[f].filter(x => x.s === undefined);
        if (!empty(v)) { e[f] = v; n++; }
      }
      stat[n ? '补字段' : '未变']++;
    }
    return old;
  };
  fs.mkdirSync(DICT, { recursive: true });
  writeWords(DICT, merge(readWords(DICT), readWords(from), o => o.id));
  const file = (n, key) => writeJ(path.join(DICT, n), merge(readJ(path.join(DICT, n)), readJ(path.join(from, n)), key));
  file('hanja.jsonl', o => o.c);
  file('en-ko.jsonl', o => [o.en, o.pos, o.gloss].join('\t'));
  const v = path.join(DICT, 'variants.tsv'), now = readLines(v), keys = new Set(now.map(l => l.split('\t')[0]));
  fs.writeFileSync(v, [...now, ...readLines(path.join(from, 'variants.tsv')).filter(l => !keys.has(l.split('\t')[0]))].join('\n') + '\n');
  console.log(stat);
  process.exit(0);
}

const [src, dest] = process.argv.slice(2), limit = process.argv[4] === '--limit' ? +process.argv[5] : Infinity;
if (!dest) { console.error('用法见文件开头'); process.exit(1); }
process.env.KODICT_VARIANTS = path.join(dest, 'variants.tsv');
const { fold, foldHan, normOf } = await import('../norm.mjs');
const { simplify } = await import('../simplify.mjs');
const { add, HAN } = await import('./wikitext.mjs');
const { default: Deinflect } = await import('../../js/deinflect.js');
const stat = {}, count = (k, n = 1) => { stat[k] = (stat[k] || 0) + n; };
const J = f => readJ(path.join(src, f));
const squash = s => s.replace(/[\s\-^()]/g, '');
const hanOf = h => foldHan(h.normalize('NFC')).replace(/[^\p{Script=Han}]/gu, '');

/* ---------- 底子：KRDict ---------- */

const words = [], byK = new Map(), krForms = new Set();
const enlist = o => { words.push(o); for (const x of new Set([o.k, ...(o.alt || [])].map(squash))) (byK.get(x) || byK.set(x, []).get(x)).push(o); };
// “가꾸-”之类只列活用形的条目不要，词尾还原规则已经包括
J('krdict.jsonl').filter(o => !(o.k.endsWith('-') && !o.pos.length && /→/.test(o.ko[0]?.def))).forEach((o, i) => { for (const x of [o.k, ...(o.alt || [])]) krForms.add(squash(x)); if (i < limit) { delete o.conj; for (const d of o.zh) if (d.exp) d.exp = d.exp.replace(/\s+(?=[。，；、])/g, ''); if (!o.pos.length && /줄어든 말/.test(o.ko[0]?.def)) o.pos.push('contr'); enlist(o); } });

/* ---------- 维基词典的词条对到 KRDict ---------- */

const KIND = { noun: 'n', 'noun-dep': 'n', num: 'n', pron: 'n', verb: 'v', 'aux-v': 'v', adj: 'a', 'aux-adj': 'a', adv: 'd', det: 'n', intj: 'i', affix: 'x', particle: 'p', ending: 'e', idiom: 'z', proverb: 'z', phrase: 'z', grammar: 'e' };
const kinds = l => new Set((l || []).map(p => KIND[p] || p));
const fits = (o, pos) => !pos?.length || !o.pos.length || [...kinds(pos)].some(k => kinds(o.pos).has(k));
/** 返回词条；undefined 表示词典里没有；null 表示分不清是哪个同音词 */
function match(t, hanja, pos) {
  const all = byK.get(squash(t)) || [], h = (hanja || []).map(hanOf).filter(Boolean);
  if (!all.length) return undefined;
  if (h.length) {
    const same = all.filter(o => o.hanja && h.includes(hanOf(o.hanja)));
    if (same.length) return same.find(o => fits(o, pos)) || same[0];
    return all.every(o => o.hanja) ? undefined : all.length === 1 && !all[0].origin ? all[0] : undefined;
  }
  const fit = all.filter(o => fits(o, pos) && !o.of);
  return fit.length === 1 ? fit[0] : fit.length ? null : undefined;
}

const POS = { Noun: 'noun', 'Proper noun': 'noun', Verb: 'verb', Adjective: 'adj', Adverb: 'adv', Numeral: 'num', Interjection: 'intj', Determiner: 'det', Prefix: 'affix', Suffix: 'affix', Particle: 'particle', Pronoun: 'pron', 'Dependent noun': 'noun-dep', Counter: 'noun-dep', Phrase: 'phrase', Idiom: 'idiom', Proverb: 'proverb', Contraction: 'phrase' };
const TAIL = { verb: /다$/, adj: /다$/ };
function create(t, h, pos) {
  t = t.replace(/\s+/g, ' ').trim();
  const p = pos.filter(x => !TAIL[x] || TAIL[x].test(t));
  let id = 'wikt_' + t.replace(/ /g, '') + (h ? '_' + foldHan(h.normalize('NFC')) : ''), n = 1;
  while (ids.has(id)) id = id.replace(/~\d+$/, '') + '~' + ++n;
  ids.add(id);
  const o = { id, k: t, pos: p, ko: [], zh: [], en: [], ex: [] };
  if (h) { o.hanja = h; o.origin = /^\p{Script=Han}+$/u.test(h) ? 'hanja' : 'mixed'; }
  enlist(o); fresh.add(o); count('维基词典新增词条');
  return o;
}
const ids = new Set(words.map(o => o.id)), fresh = new Set();
const bare = s => s.replace(/[。．、，,.;；\s（）()「」]/g, '').toLowerCase();
function attach(o, lang, defs, from, pos) {
  const known = new Set(o[lang].map(d => bare(d.def || d.exp)));
  for (const s of defs) {
    const d = s.def.replace(/&[a-z]+;/g, '').trim();
    if (!bare(d) || known.has(bare(d))) continue;
    known.add(bare(d));
    o[lang].push({ def: d, src: from, ...(s.tag?.length && { tag: [s.tag].flat() }) });
  }
  add(o.pos, ...(pos || []).filter(x => !o.pos.length || !fits(o, [x])));
}
const examples = (o, defs, lang, from, max) => { for (const s of defs) for (const e of s.ex || []) { const x = typeof e === 'string' ? { ko: e } : e; if (o.ex.filter(y => y.src === from).length < max && !o.ex.some(y => y.ko === x.ko) && !/[\[\]{}<>]/.test(x.ko)) o.ex.push({ ko: x.ko, ...(x.zh && { zh: x.zh }), ...(x.en && { en: x.en }), src: from }); } };
const trial = Number.isFinite(limit);

for (const [file, from, lang] of [['kowikt.jsonl', 'kowikt', 'ko'], ['enwikt.jsonl', 'enwikt', 'en'], ['zhwikt.jsonl', 'zhwikt', 'zh']]) {
  for (const b of J(file)) {
    if (!b.t || b.hj || b.old) continue;
    if (b.t.length > 30 || !/^[가-힣ㄱ-ㅎㅏ-ㅣ0-9A-Za-z][가-힣ㄱ-ㅎㅏ-ㅣ0-9A-Za-z \-·]*$/.test(squash(b.t))) { count(`${from} 词头不规范`); continue; }
    let h = [].concat(b.hanja || b.h || []).map(x => x.normalize('NFC')).filter(x => HAN.test(x));
    if (from === 'zhwikt' && h.length > 3) h = [];
    const pos = from === 'enwikt' ? [POS[b.pos]].filter(Boolean) : [b.pos].flat().filter(Boolean);
    let s = b.s;
    if (from === 'enwikt') s = s.filter(x => !/^(?:a )?(?:\w+ )?(?:given name|surname)\b/.test(x.def)).map(x => ({ ...x, tag: x.tag ? [x.tag] : [] }));
    if (from === 'zhwikt') s = s.filter(x => !(x.tag || []).some(t => /姓氏|人名/.test(t)));
    if (from === 'kowikt') s = s.filter(x => !/^(한국 사람의 성씨|한국의 성씨)/.test(x.def));
    // “있다의 관형사형”之类的活用形页面，词尾还原规则已经包括
    s = s.filter(x => !/^['‘“]?[가-힣]+(?:\d)?['’”]?(?:의|을|를)? ?(?:관형사형|명사형|활용형|부사형|과거형|연결형)\.?$|^(?:present|past|future|topic-marked|sequential|infinitive|causal|adnominal)[a-z -]* (?:form )?of /.test(x.def));
    if (!s.length && !b.en && !b.zh) continue;
    let o = match(b.t, h, pos);
    if (o === null) { count(`${from} 分不清同音词`); continue; }
    if (!o) {
      if (trial || (krForms.has(squash(b.t)) && !h.length)) { count(`${from} 与 KRDict 词性不同，不收`); continue; }
      if (!s.length && from === 'kowikt' && !b.en && !b.zh) continue;
      o = create(b.t, h[0], pos);
    } else count(`${from} 对上已有词条`);
    const own = fresh.has(o);
    if (own && !o.hanja && h[0]) { o.hanja = h[0]; o.origin = 'hanja'; }
    if (own || !o[lang].length) attach(o, lang, s, from, own ? pos : []);
    if (own && from === 'kowikt') { if (b.origin && !o.origin) o.origin = b.origin; if (b.ety && b.ety !== o.hanja) o.ety ??= b.ety; }
    if (own) for (const f of ['syn', 'ant']) if (b[f]) add(o[f] ??= [], ...b[f].filter(x => x !== o.k).slice(0, 10));
    if (own) examples(o, s, lang, from, 6); else if (from !== 'kowikt') examples(o, s, lang, from, 4);
    if (b.zh) add(o.tz ??= [], ...b.zh); if (b.en) add(o.te ??= [], ...b.en);
  }
}

/* ---------- 译语表 ---------- */

const find = (w, h) => match(w, h ? [h] : []) || null;
for (const b of J('zhwikt.jsonl')) if (b.tr) for (const [w, h] of b.ko) { const o = find(w, h); if (o) add(o.tt ??= [], b.tr); }
const enko = new Map();
for (const [en, pos, raw, ko, zh] of J('en-ko.jsonl')) {
  const gloss = raw.replace(/'{2,}/g, '').replace(/\s*\(?\{\{.*$/, '').trim(), key = [en, pos, gloss].join('\t'), old = enko.get(key);
  const list = ko.map(([w, h]) => (h ? [w, h] : [w]));
  if (old) { for (const x of list) if (!old.ko.some(y => y[0] === x[0])) old.ko.push(x); } else enko.set(key, { en, pos, gloss, ko: list });
  const z = [...new Set(zh.map(x => simplify(x)).filter(x => HAN.test(x) && [...x].length <= 12))].slice(0, 6);
  for (const [w, h] of ko) {
    const o = find(w, h); if (!o) continue;
    if (!o.en.some(d => d.def) && !o.te) add(o.tw ??= [], en);
    if (!o.zh.some(d => d.def) && z.length) (o.pv ??= []).push({ def: z.join('；'), src: 'en_pivot', via: gloss ? `${en}: ${gloss}` : en });
  }
}
for (const o of words) {
  const zh = o.zh.map(d => d.def || '').join('；'), direct = o.zh.some(d => d.def);
  for (const [f, from] of [['tt', 'zhwikt_tr'], ['tz', 'kowikt_tr']]) {
    if (!o[f] || (f === 'tz' && direct)) { delete o[f]; continue; }
    const l = o[f].filter(x => !zh.includes(x)).slice(0, 8); delete o[f];
    if (l.length) { o.zh.push({ def: l.join('；'), src: from }); count(`${from} 译语`); }
  }
  if (!o.en.some(d => d.def)) for (const [f, from] of [['te', 'kowikt_tr'], ['tw', 'enwikt_tr']]) if (o[f] && !o.en.some(d => d.def)) { o.en.push({ def: o[f].slice(0, 8).join('; '), src: from }); count(`${from} 英语`); }
  delete o.te; delete o.tw;
  if (o.pv) { if (!o.zh.some(d => d.def)) { const seen = new Set(); o.zh.push(...o.pv.filter(d => !seen.has(d.def) && seen.add(d.def)).slice(0, 4)); count('兜底：同一英文义项的汉语译词'); } delete o.pv; }
}

/* ---------- 词频：在 KRDict 全部例句里出现的次数 ---------- */

const tf = new Map(), cache = new Map();
const lemmas = w => {
  const own = byK.get(w)?.some(o => !fresh.has(o)); // 只有维基词典收的“있는”之类，先看能不能还原
  if (own) return [w];
  const l = Deinflect.candidates(w).filter(c => byK.get(c.base)?.some(o => !fresh.has(o) && Deinflect.fits(c.type, o.pos)));
  if (!l.length) return byK.has(w) ? [w] : [];
  const m = Math.min(...l.map(c => c.steps.length));
  return [...new Set(l.filter(c => c.steps.length === m).map(c => c.base))];
};
for (const l of fs.readFileSync(path.join(src, 'krdict.jsonl.text.txt'), 'utf8').split('\n')) for (const w of l.match(/[가-힣]+/g) || []) tf.set(w, (tf.get(w) || 0) + 1);
const freq = new Map();
for (const [w, n] of tf) { const l = lemmas(w); for (const b of l) freq.set(b, (freq.get(b) || 0) + n / l.length); }
const LV = { 초급: 3, 중급: 2, 고급: 1 };
for (const o of words) {
  const n = freq.get(squash(o.k)) || 0; if (n < 1) continue;
  // 同音词共用一个计数，等级低的靠后
  const best = Math.max(...byK.get(squash(o.k)).map(x => LV[x.level] || 0));
  o.f = Math.max(1, Math.min(99, Math.round(Math.log2(n + 1) * 6) - 8 * (best - (LV[o.level] || 0))));
}

/* ---------- 收尾 ---------- */

const final = [];
for (const o of words) {
  if (!o.ko.length && !o.zh.length && !o.en.length) continue;
  const e = { id: o.id, k: o.k };
  for (const f of ['hom', 'of', 'hanja', 'alt', 'pron', 'pos', 'level', 'f', 'origin', 'ety', 'note', 'ko', 'zh', 'en', 'ex', 'syn', 'ant', 'rel', 'short', 'full', 'hon', 'hum', 'der']) if (!empty(o[f])) e[f] = o[f];
  if (e.ety && e.ety === e.hanja) delete e.ety;
  for (const f of ['pos', 'ko', 'zh', 'en', 'ex']) e[f] ??= [];
  e.norm = normOf(e); final.push(e);
}
fs.rmSync(path.join(dest, 'words'), { recursive: true, force: true });
writeWords(dest, final);
writeJ(path.join(dest, 'en-ko.jsonl'), [...enko.values()]);

const n = f => final.filter(f).length, real = d => d.def && d.src !== 'en_pivot';
console.log(stat);
console.log({ 词条: final.length, 新增: fresh.size, 韩韩: n(o => o.ko.length), 韩汉: n(o => o.zh.some(real)), 只有间接中文: n(o => o.zh.length && !o.zh.some(real)), 韩英: n(o => o.en.length), 三种齐全: n(o => o.ko.length && o.zh.length && o.en.length), 有汉字: n(o => o.hanja), 有词频: n(o => o.f), 例句: final.reduce((a, o) => a + o.ex.length, 0), 带译文的例句: final.reduce((a, o) => a + o.ex.filter(x => x.zh || x.en).length, 0), 英韩译词: enko.size });
console.log('词频最高', [...final].sort((a, b) => (b.f || 0) - (a.f || 0)).slice(0, 60).map(o => o.k + o.f).join(' '));
