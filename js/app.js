/* 한국어 사전 KoDict。没有服务器程序，也不用任何库：全部读取 data/ 里的静态文件。 */
'use strict';

const $ = id => document.getElementById(id);
const input = $('q'), box = $('suggest'), page = $('page'), tabs = $('modes');
const HOME = page.innerHTML, TITLE = document.title;
const CHIDICT = 'https://chidict.mrwengkb.com/#', ENDICT = 'https://endict.mrwengkb.com/#';
const { enKey, HEAD, HANJA, OTHER } = Search;

// 查询方向 → 词条里显示哪几种释义
const LANGS = { all: ['ko', 'zh', 'en'], kk: ['ko'], kz: ['zh'], ke: ['en'], zk: ['zh', 'ko', 'en'], ek: ['en', 'ko', 'zh'] };
const LANG_NAME = { ko: '한국어 뜻풀이', zh: '중국어 뜻풀이', en: '영어 뜻풀이' };
const TITLE_OF = { ko: '뜻풀이', zh: '中文释义', en: 'English' };
const TAG_OF = { ko: 'ko', zh: 'zh-CN', en: 'en' };
const HINT = { all: '한국어·한자·중국어·영어', kk: '한국어·초성·로마자', kz: '한국어·초성·로마자', ke: '한국어·초성·로마자', zk: '중국어·한자·병음', ek: '영어' };
let mode = 'all';

let meta = null;   // data/index.json
let words = null;  // 词头检索，见 search.js
let fold = null;   // 归一化
let sound = null;  // 归一化的汉字 → 无调拼音
let variants = null; // 字 → 同组的异体字
let ready;

/* ---------- 数据 ---------- */

async function get(url, type = 'json') {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r[type]();
}
const data = (file, type) => get(`data/${file}?v=${meta.version}`, type);

function load() {
  ready = (async () => {
    meta = await get('data/index.json');
    const [text, han] = await Promise.all([data('words.txt', 'text'), data('han.json')]);
    fold = Search.folder(han.fold);
    variants = new Map(han.fold.flatMap(g => [...g].map(c => [c, [...g]])));
    sound = new Map(Object.entries(han.pinyin).map(([c, p]) => [c, p.replace(/ü/g, 'v').split(' ')]));
    words = Search.index(text, fold);
  })();
  ready.catch(() => {});
  return ready;
}
// 用到时才加载的文件；失败后可以重试
function lazy(fn) {
  let p = null;
  return () => { if (!p) { p = fn(); p.catch(() => { p = null; }); } return p; };
}
let zh = null; // { map, keys }，中韩索引
const loadZh = lazy(async () => { const map = await data('zh-ko.json'); return (zh = { map, keys: Object.keys(map) }); });
let en = null; // { map, keys }，英韩索引
const loadEn = lazy(async () => { const map = await data('en-ko.json'); return (en = { map, keys: Object.keys(map) }); });
const loadHanja = lazy(async () => { const all = await data('hanja.json'); for (const c in all) all[c].r ||= []; return all; });

// 词条分片：meta.starts 是各片第一条的行号
const shards = new Map();
async function entry(i) {
  let lo = 0, hi = meta.starts.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (meta.starts[mid] <= i) lo = mid + 1; else hi = mid; }
  const n = lo - 1;
  if (!shards.has(n)) {
    const p = data(`s/${n}.json`);
    p.catch(() => shards.delete(n));
    shards.set(n, p);
  }
  return (await shards.get(n))[i - meta.starts[n]];
}
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);

/* ---------- 输入 ---------- */

const HAN = /\p{Script=Han}/u, HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const clean = s => s.normalize('NFC').replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\s+/g, ' ').trim().replace(/(.)[.。、！!]+$/u, '$1').replace(/([가-힣])\?$/, (m, c, at, s) => (/[?*]/.test(s.slice(0, -1)) || s.length <= 5 ? m : c));
const isLatin = s => /^[\p{Script=Latin}\p{M}\d '’.,&!?/+-]+$/u.test(s) && /\p{L}/u.test(s);
const isWild = s => /[?*]/.test(s) && (HAN.test(s) || HANGUL.test(s));
const isCho = s => Hangul.isCho(s.replace(/\s/g, ''));
const size = s => [...s].length;
const uniq = a => [...new Set(a)];

/** 写法相同的词条，最合适的在前 */
function exact(q) {
  const raw = q.replace(/[\s-]/g, '');
  const score = (i, m) => {
    const p = words.parts(i);
    return words.rank[i] + (p.k.replace(/[\s-]/g, '') === raw || p.h === raw ? 30 : 0) + (p.k === q ? 5 : 0) - (m === OTHER ? 40 : 0);
  };
  return [...words.exact(fold(q))].map(([i, m]) => [score(i, m), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[1]);
}
const has = w => words.has(fold(w));

/** 由活用形、带助词的形式推出原形：[{ i, base, steps }] */
async function inflected(q) {
  const found = [];
  for (const c of Deinflect.candidates(q.replace(/\s/g, ''))) for (const i of exact(c.base).slice(0, 6)) found.push({ ...c, i });
  // 剥得越少越好；공부했어요 先给 공부하다，再给 공부
  const value = x => words.rank[x.i] - x.steps.length * 14 + (x.type === 'h' ? -40 : 0) + size(x.base) * 4;
  found.sort((a, b) => value(b) - value(a));
  const top = found.slice(0, 40), es = await Promise.all(top.map(x => entry(x.i)));
  // 나는：在句子里多半是代词나，不是动词나다
  const order = top.map((x, n) => n).sort((a, b) => !!es[b].pos?.includes('pron') - !!es[a].pos?.includes('pron') || a - b);
  const seen = new Set();
  return order.map(n => [top[n], n]).filter(([x, n]) => Deinflect.fits(x.type, es[n].pos || []) && !seen.has(x.i) && seen.add(x.i)).map(x => x[0]);
}

/** 整句拆成词：先按空格分，再各自还原 */
async function split(q) {
  const out = [];
  for (const t of q.split(/[^가-힣A-Za-z0-9\p{Script=Han}]+/u).filter(Boolean).slice(0, 30)) {
    const e = exact(t), f = await inflected(t);
    const hit = e.length && !(f.length && words.rank[f[0].i] > words.rank[e[0]] + 25) ? e[0] : f[0]?.i;
    if (hit !== undefined) { if (!out.includes(hit)) out.push(hit); continue; }
    // 没有空格的复合词：取最长的词头
    for (let i = 0; i < t.length;) {
      let n = Math.min(8, t.length - i);
      while (n > 1 && !has(t.slice(i, i + n))) n--;
      if (n > 1) { const x = exact(t.slice(i, i + n))[0]; if (!out.includes(x)) out.push(x); }
      i += n;
    }
  }
  return out;
}

/* ---------- 拼音 ---------- */

const toneless = s => s.toLowerCase().normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').replace(/ü/g, 'v').replace(/\d/g, ' ');
let syllables = null;
/** 能否完整地读作拼音 */
function isPinyin(q) {
  syllables ||= new Set([...sound.values()].flat());
  return toneless(q).split(/[^a-z]+/).filter(Boolean).every(s => {
    const ok = [true];
    for (let i = 1; i <= s.length; i++) for (let n = 1; n <= 6 && n <= i; n++) if (ok[i - n] && syllables.has(s.slice(i - n, i))) { ok[i] = true; break; }
    return ok[s.length];
  }) && /[a-z]/i.test(q);
}
/** 按拼音找中文词，返回 zh-ja.json 的键 */
function byPinyin(q, max) {
  const parts = toneless(q).split(/[^a-z]+/).filter(Boolean), s = parts.join('');
  if (!s) return [];
  const cuts = new Set(); let at = 0;
  for (const p of parts) cuts.add(at += p.length);
  const crosses = (a, b) => { for (let i = a + 1; i < b; i++) if (cuts.has(i)) return true; return false; };
  // 返回扣分，不符为 99
  const go = (cs, i, at) => {
    if (at === s.length) return i === cs.length ? 0 : 20 + (cs.length - i) * 4;
    if (i === cs.length) return 99;
    let top = 99;
    (sound.get(cs[i]) || []).forEach((r, n) => {
      if (s.startsWith(r, at) && !crosses(at, at + r.length)) top = Math.min(top, go(cs, i + 1, at + r.length) + (n ? 8 : 0));
    });
    return top;
  };
  const hits = [];
  let head = '', ok = false;
  for (const k of zh.keys) {
    const c = String.fromCodePoint(k.codePointAt(0));
    if (c !== head) { head = c; ok = (sound.get(c) || []).some(r => s.startsWith(r)); }
    if (!ok) continue;
    const cost = go([...k], 0, 0);
    if (cost < 99) hits.push([keyRank(k) - cost * 3, k]);
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, max).map(h => h[1]);
}
function keyRank(k) {
  const [a, b = []] = zh.map[k];
  return a.length ? words.rank[a[0]] : words.rank[b[0]] - 40;
}

/* ---------- 页面元件 ---------- */

const url = w => '#' + encodeURIComponent(w);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const k in attrs) if (attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
  n.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return n;
}
const link = (w, text = w) => el('a', { href: url(w) }, text);
const linkIf = w => (has(w) ? link(w) : el('span', {}, w));
const row = (name, ...value) => el('div', {}, el('dt', {}, name), el('dd', {}, ...value));
const joined = (nodes, by = ', ') => nodes.flatMap((n, i) => (i ? [by, n] : [n]));
const section = (title, ...kids) => el('section', {}, el('h2', {}, title), ...kids);
const button = (text, fn) => { const b = el('button', { type: 'button', class: 'more' }, text); b.addEventListener('click', fn); return b; };
const tip = (...kids) => el('p', { class: 'form' }, ...kids);
/** 助词随收音变化：jo('학교', '은', '는') → 는 */
const jo = (w, a, b) => { const c = Hangul.split(w.at(-1)); return !c ? `${a}(${b})` : c[2] && !(a === '으로' && c[2] === 'ㄹ') ? a : b; };

const out = (base, w, text = w) => el('a', { class: 'x', href: base + encodeURIComponent(w), rel: 'noopener' }, text);
// 中文释义里的词链接到 ChiDict，英文实词链接到 EnDict
const segmenter = window.Intl?.Segmenter ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
const chinese = s => (segmenter ? [...segmenter.segment(s)].map(x => x.segment) : [...s]).map(w => (/^\p{Script=Han}+$/u.test(w) ? out(CHIDICT, w) : w));
const STOP = new Set('a an the to of in on at by for from with and or as is are be been was were it its that this which who whom whose one ones oneself someone something etc not no into onto up out off over than then very so such any some other esp occ usu orig eg ie sb sth'.split(' '));
const latin = s => s.split(/([A-Za-z][A-Za-z'’-]*[A-Za-z])/).map((w, i) => (i % 2 && !STOP.has(w.toLowerCase()) ? out(ENDICT, w) : w));
// 英文释义里夹着的韩语词（synonym of 모음）链接到本词典
const text = (lang, s) => (lang === 'ko' ? [s] : s.split(/([가-힣]+)/).flatMap((x, i) => (i % 2 ? [linkIf(x)] : lang === 'zh' ? chinese(x) : latin(x))));

function example(x, langs) {
  return el('div', { class: 'ex' }, ...x.ko.split('\n').map(l => el('p', { lang: 'ko' }, l)),
    x.zh && langs.includes('zh') && el('p', { lang: 'zh-CN' }, x.zh), x.en && langs.includes('en') && el('p', { lang: 'en' }, x.en));
}
function examples(list, langs, first = 2) {
  if (!list.length) return [];
  const more = list.slice(first), make = x => example(x, langs);
  return [...list.slice(0, first).map(make), more.length ? el('details', { class: 'morex' }, el('summary', {}, `용례 더 보기 (${more.length})`), ...more.map(make)) : null].filter(Boolean);
}
/** 例句：短语、完整句子、对话各先给一个 */
function pickEx(list) {
  const kind = x => (x.zh || x.en ? 0 : /\n/.test(x.ko) ? 3 : /다\.$|요\.$|까\?$/.test(x.ko) && x.ko.length > 14 ? 1 : 2);
  const seen = new Set(), lead = [];
  for (const k of [0, 2, 1]) { const x = list.find(y => kind(y) === k); if (x && lead.length < 2) { lead.push(x); seen.add(x); } }
  return [...lead, ...list.filter(x => !seen.has(x))];
}

/** 一条释义的正文 */
function gloss(d, lang) {
  const tags = [d.tag || []].flat();
  return el('p', { class: 'def ' + lang, lang: TAG_OF[lang] }, tags.length ? el('span', { class: 'tag' }, tags.join(lang === 'zh' ? '、' : ', ')) : null,
    d.def && el(lang === 'ko' ? 'span' : 'b', {}, ...text(lang, d.def)), d.exp && el('span', { class: d.def ? 'exp' : undefined }, d.def ? ' ' : '', ...text(lang, d.exp)));
}
/** 全部释义。KRDict 的三种语言按义项对齐，放在同一条里；其余来源没有对齐，各自成节 */
function senses(e, langs) {
  const parts = [], used = new Set();
  const at = (l, s) => (e[l] || []).filter(d => d.s === s);
  const ko = e.ko || [], aligned = ko.map((d, s) => {
    const body = [];
    for (const l of langs) for (const x of l === 'ko' ? [d] : at(l, s)) { body.push(gloss(x, l)); if (l !== 'ko') used.add(x); }
    if (!body.length) return null;
    const more = langs.includes('ko') ? [d.pat && ['문형: ', d.pat.join(' / ')], d.note && [d.note]].filter(Boolean) : [];
    if (more.length) body.push(el('p', { class: 'say' }, ...joined(more.map(m => el('span', {}, ...m)), ' · ')));
    body.push(...examples(pickEx((e.ex || []).filter(x => x.s === s)), langs));
    return el('li', {}, ...body);
  }).filter(Boolean);
  const list = items => (items.length > 1 ? el('ol', {}, ...items) : el('div', { class: 'one' }, ...items[0].childNodes));
  if (aligned.length) parts.push(el('section', { class: 'senses' }, list(aligned)));
  for (const l of langs) {
    if (l === 'ko') continue;
    const rest = (e[l] || []).filter(d => !used.has(d) && d.s === undefined);
    if (!rest.length) continue;
    const s = el('section', {}, el('h2', { lang: TAG_OF[l] }, TITLE_OF[l]));
    const plain = rest.filter(d => !meta.notes[d.src]);
    if (plain.length) s.append(list(plain.map(d => el('li', {}, gloss(d, l)))));
    for (const src of Object.keys(meta.notes)) {
      const x = rest.filter(d => d.src === src);
      if (x.length) s.append(el('p', { class: 'src', lang: 'zh-CN' }, meta.notes[src]), list(x.map(d => el('li', {}, gloss(d, l), d.via && el('p', { class: 'say', lang: 'zh-CN' }, '经英文 ', el('span', { lang: 'en' }, d.via))))));
    }
    parts.push(s);
  }
  return parts;
}

function heading(w, lang = 'ko', hom) {
  return el('h1', { class: size(w) > 8 ? 'long' : undefined, lang }, w, hom ? el('sup', {}, String(hom)) : null);
}
/** 汉字行：整个词链接到 ChiDict，下面逐字给出音训 */
function hanjaLine(e) {
  const h = e.hanja, s = [...h].map(c => (HAN.test(c) ? fold(c) : c)).join('');
  const p = el('p', { class: 'reading' });
  for (const [n, x] of h.split(/([\p{Script=Han}]+)/u).entries()) if (x) p.append(n % 2 ? out(CHIDICT, x.normalize('NFC')) : x);
  if (s !== h.normalize('NFC')) p.append(' ', el('span', { class: 'simp', lang: 'zh-CN', title: '간체자' }, s));
  const chars = uniq([...h.normalize('NFC')].filter(c => HAN.test(c)));
  const list = el('p', { class: 'say hanja' });
  loadHanja().then(all => {
    list.append(...joined(chars.map(c => { const r = own(all, c)?.r || [], m = r.find(x => x[1] && [x[0], ...(x[2] || [])].some(y => e.k.includes(y))) || r.find(x => x[1]) || r[0]; return el('span', {}, link(c), m ? ` ${m[1] || ''} ${m[0]}`.replace(/ +/g, ' ') : ''); }), ' · '));
  }).catch(() => {});
  return [p, list];
}

const REL = [['syn', '비슷한말'], ['ant', '반대말'], ['rel', '참고어'], ['short', '준말'], ['full', '본말'], ['hon', '높임말'], ['hum', '낮춤말'], ['der', '파생어']];
/** 词条 */
function article(e, langs) {
  const a = el('article', {}, heading(e.k, 'ko', e.hom));
  if (e.hanja) a.append(...hanjaLine(e));
  const k = e.k.replace(/[()]/g, ''), bare = k.replace(/-/g, '');
  a.append(el('p', { class: 'pron' }, e.pron && e.pron !== e.k ? el('span', {}, `[${e.pron}] `) : null, /[가-힣]/.test(bare) ? el('span', { class: 'say', lang: 'ko-Latn' }, bare.split(' ').map(w => Hangul.romanize(w)).join(' ')) : null));
  const facts = [e.level && el('span', { class: 'level' }, Labels.level(e.level)), ...(e.pos || []).map(Labels.pos), e.origin && e.origin !== 'native' && Labels.origin(e.origin), e.ety && !(e.origin === 'hanja' && e.ety === e.hanja) && `어원: ${e.ety}`].filter(Boolean);
  if (facts.length) a.append(el('p', { class: 'pos' }, ...joined(facts, ' · ')));
  if (e.alt) a.append(el('p', { class: 'say' }, '다른 표기: ', e.alt.join(', ')));
  if (e.up !== undefined) { const p = words.parts(e.up); a.append(el('p', { class: 'say' }, link(p.k), `${jo(p.k, '이', '가')} 들어간 ${(e.pos || []).map(Labels.pos).join(', ')}`)); }
  if (e.note && langs.includes('ko')) a.append(el('p', { class: 'say' }, e.note));

  const body = senses(e, langs);
  if (body.length) a.append(...body);
  else {
    const others = LANGS.all.filter(l => e[l]?.length);
    a.append(el('p', { class: 'say' }, `이 항목에는 ${LANG_NAME[langs[0]]}가 없습니다. `, button(`${others.map(l => LANG_NAME[l]).join(', ')} 보기`, () => setMode('all'))));
  }
  const loose = (e.ex || []).filter(x => x.s === undefined && (langs.includes('ko') || langs.some(l => x[l])));
  if (loose.length) a.append(section(e.ko && e.ex.some(x => x.s !== undefined) ? '번역이 있는 용례' : '용례', ...examples(loose, langs, 3)));
  const near = el('dl', { class: 'facts' });
  for (const [f, name] of REL) if (e[f]) near.append(row(name, ...joined(e[f].map(linkIf))));
  if (near.children.length) a.append(near);
  if (e.sub) a.append(rows('관용구·속담', e.sub, langs, { first: 6 }));
  return a;
}

/** 单字卡 */
const RAD = n => String.fromCodePoint(0x2f00 + n - 1).normalize('NFKC');
async function hanjaCard(c) {
  const all = await loadHanja(), group = uniq([c, ...(variants.get(c) || [])]);
  // 韩语里用哪个字形：有训的、教育用汉字优先
  const score = x => { const e = own(all, x); return !e ? -1 : (e.r.some(r => r[1]) ? 2 : 0) + (e.edu ? 4 : 0) + (e.r.length ? 1 : 0) + (x === c ? .5 : 0); };
  const main = group.reduce((a, b) => (score(b) > score(a) ? b : a)), e = own(all, main);
  if (!e) return [];
  const facts = el('dl', { class: 'facts' });
  if (e.r.length) facts.append(row('훈음', ...joined(e.r.map(([s, h, d]) => el('span', {}, h ? `${h} ` : '', el('b', {}, s), d ? ` (두음 ${d.join(', ')})` : '')))));
  if (e.simp) facts.append(row('간체', el('span', { lang: 'zh-CN' }, link(e.simp))));
  if (e.trad) facts.append(row('번체', el('span', { lang: 'zh-TW' }, link(e.trad))));
  if (e.py) facts.append(row('병음', el('span', { lang: 'zh-Latn' }, e.py.join(', '))));
  if (e.rad) facts.append(row('부수', RAD(e.rad), e.st ? ` · ${e.st}획` : ''));
  if (e.edu) facts.append(row('구분', '한문 교육용 기초 한자'));
  const a = el('article', {}, el('div', { class: 'charhead' }, el('h1', { class: 'big', lang: 'ko' }, main), facts));
  if (e.en && mode !== 'kk' && mode !== 'kz') a.append(section(el('span', { lang: 'en' }, TITLE_OF.en), el('p', { class: 'def', lang: 'en' }, ...latin(e.en.join('; ')))));
  a.append(el('p', { class: 'out' }, out(CHIDICT, main, `ChiDict에서 ‘${main}’ 보기`)));
  const rest = group.filter(x => x !== main && x !== c && own(all, x)?.r.length);
  return [main !== c ? tip(`‘${c}’은(는) 한국에서 `, link(main), ' 자로 씁니다.') : null, a, rest.length ? tip('같은 글자의 다른 자형: ', ...joined(rest.map(x => link(x)))) : null].filter(Boolean);
}

// 列表里的简短释义：只用没有附加说明的来源
function brief(e, langs) {
  const one = l => { const d = (e[l] || []).filter(d => !meta.notes[d.src]).slice(0, 2).map(d => (d.def || d.exp).replace(/[.。]$/, '')); return d.length ? el('span', { lang: TAG_OF[l] }, uniq(d.flatMap(x => (l === 'ko' ? [x] : x.split(/[;；]\s*/)))).join(l === 'zh' ? '；' : '; ')) : null; };
  const l = langs.length > 1 ? [one('zh'), one('en')].filter(Boolean) : [one(langs[0])].filter(Boolean);
  if (!l.length && langs.length > 1) { const k = one('ko'); if (k) l.push(k); }
  return l.length ? el('span', { class: 'brief' }, ...joined(l, ' · ')) : null;
}
function item(i, langs) {
  const p = words.parts(i), li = el('li', {}, link(p.k));
  if (p.h) li.append(el('span', { class: 'kana' }, p.h));
  entry(i).then(e => { const b = brief(e, langs); if (b) li.append(b); }).catch(() => {});
  return li;
}
/** 一组可以逐步展开的条目 */
function group(title, list, make, { first = 12, step = 40, cls = 'rows', note } = {}) {
  if (!list.length) return null;
  const ul = el('ul', { class: cls }, ...list.slice(0, first).map(make));
  const s = el('section', { class: 'group' }, el('h2', {}, title, el('span', { class: 'count' }, String(list.length))), note && el('p', { class: 'src' }, note), ul);
  let at = first;
  if (list.length > at) {
    const more = button('더 보기', () => {
      const old = at;
      at += step;
      ul.append(...list.slice(old, at).map(make));
      ul.children[old].querySelector('a')?.focus();
      if (at >= list.length) more.remove();
    });
    s.append(more);
  }
  return s;
}
const rows = (title, list, langs, opt) => group(title, list, i => item(i, langs), opt);

/* ---------- 各方向的结果 ---------- */

const FULL = 4;
const stepsText = x => x.steps.join(' → ');
const CAP = 2000;

/** 只看一种释义时，有这种释义的在前 */
async function prefer(ids, langs) {
  if (langs.length > 1 || ids.length < 2) return ids;
  const head = ids.slice(0, 12), es = await Promise.all(head.map(entry));
  return [...head.filter((_, n) => es[n][langs[0]]), ...head.filter((_, n) => !es[n][langs[0]]), ...ids.slice(12)];
}
/** 韩语（或汉字）：词头、活用形、含有它的词 */
async function korean(q, langs, { loose = true } = {}) {
  let ids = await prefer(exact(q), langs);
  const list = [], hanja = HAN.test(q);
  const verbs = hanja ? [] : (await inflected(q)).filter(x => !ids.includes(x.i));
  const full = ids.slice(0, Math.max(FULL, Math.min(ids.filter(i => words.parts(i).k === q).length, 6)));
  const bases = l => joined(uniq(l.map(x => x.base)).slice(0, 4).map(b => { const x = l.find(y => y.base === b); return el('span', {}, link(b), ` (${stepsText(x)})`); }));
  // 写法完全相同的只是冷僻词，而还原出来的是常用词时，还原的在前：가는 → 가다
  const rare = ids.length && verbs.length && words.rank[ids[0]] < 25 && words.rank[verbs[0].i] >= 50;
  const derived = async (top, title) => {
    for (const [n, e] of (await Promise.all(top.map(x => entry(x.i)))).entries()) {
      if (!n || top[n].base !== top[n - 1].base) list.push(tip(`${q} → `, link(top[n].base), ` (${stepsText(top[n])})`));
      list.push(article(e, langs));
    }
  };
  if (ids.length && !rare) {
    if (verbs.length && words.rank[verbs[0].i] >= Math.max(25, words.rank[ids[0]] - 5)) list.push(tip('활용형일 수도 있습니다: ', ...bases(verbs)));
    list.push(...(await Promise.all(full.map(entry))).map(e => article(e, langs)));
    list.push(rows(hanja ? '같은 한자를 쓰는 다른 말' : '표기가 같은 다른 말', ids.slice(full.length), langs));
  } else if (verbs.length) {
    await derived(verbs.filter((x, n) => n < 3 && (n === 0 || words.rank[x.i] > words.rank[verbs[0].i] - 45)));
    if (rare) list.push(...(await Promise.all(full.map(entry))).map(e => article(e, langs)));
    if (verbs.length > 1) list.push(rows('그 밖의 기본형', verbs.slice(1).map(x => x.i), langs, { first: 5 }));
  }
  if (loose) {
    const { pre, mid } = words.partial(fold(q));
    list.push(rows(`‘${q}’${hanja ? '(으)로' : jo(q, '으로', '로')} 시작하는 말`, pre.slice(0, CAP), langs));
    if (size(q) > 1 || hanja || !pre.length) list.push(rows(`‘${q}’${hanja ? '이(가)' : jo(q, '이', '가')} 들어간 말`, mid.slice(0, CAP), langs));
  }
  return { list: list.filter(Boolean), hit: ids.length + verbs.length > 0 };
}
/** 罗马字：hakgyo → 학교 */
async function romaji(q, langs) {
  const all = words.romaji(q), sure = all.filter(i => words.romanizes(q, i)), top = (sure.length ? sure : all).slice(0, FULL);
  const list = (await Promise.all((await prefer(top, langs)).map(entry))).map(e => article(e, langs));
  list.push(rows('로마자 표기가 비슷한 말', all.filter(i => !top.includes(i)), langs));
  return { list: list.filter(Boolean), hit: all.length > 0, sure: sure.length > 0, heads: uniq(all.map(i => words.parts(i).k)).slice(0, 5) };
}
/** 初声：ㅎㄱ → 학교、한국 */
function initials(q, langs) {
  const c = Hangul.spread(q.replace(/\s/g, '')), { same, pre, mid } = words.initials(c);
  return [rows(`초성이 ‘${c}’인 말`, same.slice(0, CAP), langs, { first: 24 }), rows(`초성이 ‘${c}’${jo('가', '으로', '로')} 시작하는 말`, pre.slice(0, CAP), langs), c.length > 1 && rows(`초성 ‘${c}’이(가) 들어간 말`, mid.slice(0, CAP), langs, { first: 6 })].filter(Boolean);
}

const zhLine = k => {
  const [a, b = []] = zh.map[k], all = a.length ? a : b;
  return el('li', {}, el('a', { href: url(k), lang: 'zh-CN' }, k), ' → ', ...joined(uniq(all.map(i => words.parts(i).k)).slice(0, 6).map(w => link(w))), a.length ? null : el('span', { class: 'say' }, ' (참고)'));
};
/** 中韩：中文词 → 韩语词条 */
async function fromChinese(q, langs) {
  await loadZh();
  const k = fold(q), hit = own(zh.map, k), list = [];
  if (hit) {
    list.push(rows(`중국어 ‘${q}’에 해당하는 한국어`, hit[0], langs, { first: 20 }));
    list.push(rows('참고 대역어', hit[1] || [], langs, { first: 8, note: '영어를 거쳐 자동으로 대응시킨 말입니다. 참고로만 보십시오.' }));
  }
  const near = zh.keys.filter(x => x !== k && x.includes(k)).map(x => [keyRank(x) - (x.length - k.length) * 6, x]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  list.push(group(`‘${q}’이(가) 들어간 중국어`, near.slice(0, 1000), zhLine, { cls: 'pairs' }));
  return { list: list.filter(Boolean), hit: !!hit };
}
async function fromPinyin(q) {
  const [all] = await Promise.all([loadHanja(), loadZh()]);
  const s = toneless(q).replace(/[^a-z]/g, '');
  const single = Object.keys(all).filter(c => { const e = all[c]; return e.r.some(r => r[1]) && (e.pyk || []).some(p => p.replace(/ü/g, 'v') === s); })
    .sort((a, b) => (all[b].edu || 0) - (all[a].edu || 0) || (all[a].pyk[0] === s ? 0 : 1) - (all[b].pyk[0] === s ? 0 : 1) || (all[a].st || 99) - (all[b].st || 99));
  const list = [
    group(`병음 ${q}의 중국어`, byPinyin(q, 500), zhLine, { first: 20, cls: 'pairs' }),
    group(`병음 ${q}의 한자`, single, c => el('li', {}, link(c)), { first: 30, step: 100, cls: 'words chars' }),
  ].filter(Boolean);
  return { list, hit: list.length > 0 };
}

function englishPage(word, e, langs) {
  const a = el('article', {}, heading(e.w?.[0][0] || word, 'en'));
  const groups = new Map();
  for (const w of e.w || []) { if (!groups.has(w[1])) groups.set(w[1], []); groups.get(w[1]).push(w); }
  const term = t => {
    const p = Array.isArray(t) ? { k: t[0], h: t[1] } : words.parts(t);
    return el('li', {}, linkIf(p.k), p.h ? el('span', { class: 'kana' }, p.h) : null);
  };
  for (const [pos, list] of groups) {
    // 英文一侧的词性和 JaDict 一样用英文
    a.append(section(el('span', { lang: 'en' }, pos || 'Meaning'), el('ol', { class: 'trans' }, ...list.map(([, , g, terms]) =>
      el('li', {}, g && el('p', { class: 'gloss', lang: 'en' }, g), el('ul', { class: 'words' }, ...terms.map(term)))))));
  }
  const add = s => s && a.append(s);
  add(rows(`영어 뜻이 ‘${word}’인 말`, e.g || [], langs));
  add(rows(`영어 뜻에 ‘${word}’이(가) 들어간 말`, e.t || [], langs, { first: e.w || e.g ? 6 : 20 }));
  a.append(el('p', { class: 'out' }, out(ENDICT, word, `EnDict에서 ‘${word}’ 보기`)));
  return a;
}
/** 英韩：这个词本身，加上它的原形（went → go） */
async function fromEnglish(q, langs) {
  const k = enKey(q), list = [];
  if (!k) return { list, hit: false };
  await loadEn();
  const e = own(en.map, k), bases = [];
  if (/^[a-z'-]+$/.test(k)) {
    for (const c of Forms.candidates(k)) {
      if (bases.some(b => b.base === c.base)) continue;
      const b = own(en.map, c.base);
      if (b && (b.w || b.g)) bases.push({ ...c, e: b });
      if (bases.length === 2) break;
    }
  }
  const page = () => list.push(englishPage(k, e, langs));
  if (e?.w) page(); // 只有零星释义用到变化形时，原形在前
  for (const b of bases) list.push(tip(`${k} → `, el('a', { href: url(b.base) }, b.base), ` (${Labels.form(b.label)})`), englishPage(b.base, b.e, langs));
  if (e && !e.w) page();
  return { list, hit: !!(e && (e.w || e.g) || bases.length), some: !!e };
}

/* ---------- 输入提示 ---------- */

let options = [], active = -1;

async function suggest() {
  const key = clean(input.value);
  if (!key) return close();
  await ready;
  const list = [];
  const push = (word, note) => { if (list.length < 8 && !list.some(o => o.word === word)) list.push({ word, note }); };
  const add = i => { const p = words.parts(i); push(p.k, p.h); };
  const kr = mode !== 'zk' && mode !== 'ek', f = fold(key);
  if (isWild(key)) words.wild(f, 8).forEach(add);
  else if (isCho(key)) { const { same, pre } = words.initials(Hangul.spread(f)); [...same.slice(0, 6), ...pre.slice(0, 8)].forEach(add); }
  else if (isLatin(key)) {
    let found = [];
    if (mode === 'all' || mode === 'ek') {
      const k = enKey(key);
      await loadEn().catch(() => {});
      if (k && en) {
        found = en.keys.filter(x => x.startsWith(k) && (en.map[x].w || en.map[x].g))
          .map(x => [(x === k ? 999 : 0) + (en.map[x].w ? 30 : 0) + (en.map[x].g ? words.rank[en.map[x].g[0]] : 0) - x.length * 4, x]).sort((a, b) => b[0] - a[0]).slice(0, 8).map(x => x[1]);
      }
      found.slice(0, kr ? +(found[0] === k) : 8).forEach(x => push(x, '영어'));
    }
    if (kr) words.romaji(key).slice(0, 4).forEach(add);
    if (mode === 'zk' && isPinyin(key)) { await loadZh(); byPinyin(key, 8).forEach(k => push(k, '중국어')); }
    found.forEach(x => push(x, '영어'));
  } else {
    if (kr) {
      const hits = exact(key);
      hits.slice(0, 4).forEach(add);
      if (!hits.length && !HAN.test(key)) (await inflected(key).catch(() => [])).slice(0, 3).forEach(x => add(x.i));
      if (HANGUL.test(key.at(-1))) words.typing(f, 12).forEach(add);
      const { pre, mid } = words.partial(f);
      pre.slice(0, 8).forEach(add);
      if (size(f) > 1) mid.slice(0, 8).forEach(add);
    }
    if (HAN.test(key) && (mode === 'zk' || mode === 'all')) {
      if (mode === 'zk') await loadZh(); else loadZh().catch(() => {});
      if (zh) {
        if (own(zh.map, f)) { if (list.length > 7) list.pop(); push(key, '중국어'); }
        if (mode === 'zk') zh.keys.filter(k => k.startsWith(f) && k !== f).map(k => [keyRank(k) - k.length * 6, k]).sort((a, b) => b[0] - a[0]).slice(0, 8).forEach(x => push(x[1], '중국어'));
      }
    }
  }
  if (clean(input.value) !== key) return;
  options = list;
  active = -1;
  box.replaceChildren(...options.map((o, n) => {
    const li = el('li', { id: 'opt' + n, role: 'option', 'aria-selected': 'false', lang: o.note === '영어' ? 'en' : o.note === '중국어' ? 'zh-CN' : 'ko' }, o.word);
    if (o.note) li.append(el('span', { class: 'note', lang: 'ko' }, o.note));
    li.addEventListener('mousedown', ev => ev.preventDefault());
    li.addEventListener('click', () => go(o.word));
    return li;
  }));
  const open = options.length > 0 && document.activeElement === input;
  box.hidden = !open;
  input.setAttribute('aria-expanded', String(open));
  input.removeAttribute('aria-activedescendant');
}
function close() {
  box.hidden = true;
  active = -1;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}
function move(step) {
  if (box.hidden || !options.length) return;
  active = (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length;
  [...box.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === active)));
  box.children[active].scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', 'opt' + active);
}
const hint = () => suggest().catch(err => console.warn(err));
input.addEventListener('input', hint);
input.addEventListener('focus', () => { if (input.value && clean(input.value) !== clean(current())) hint(); });
input.addEventListener('blur', close);
input.addEventListener('keydown', ev => {
  if (ev.isComposing || ev.keyCode === 229) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
  else if (ev.key === 'Escape' && !box.hidden) { ev.preventDefault(); close(); }
});
$('search').addEventListener('submit', ev => {
  ev.preventDefault();
  const word = active >= 0 ? options[active].word : clean(input.value);
  if (word) go(word);
});

/* ---------- 显示 ---------- */

function current() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
}
function go(word) {
  close();
  input.blur();
  if (current() === word) show().catch(fail); else location.hash = url(word);
}
function setMode(m) {
  mode = m;
  for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  input.placeholder = HINT[m];
  if (current()) show().catch(fail);
}
tabs.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) setMode(b.dataset.mode); });

const none = (typed, ...more) => el('article', {}, heading(typed, isLatin(typed) ? 'en' : 'ko'), el('p', { class: 'def' }, '찾지 못했습니다.'), ...more);
const toAll = text => el('p', {}, text, ' ', button('모든 방향에서 찾기', () => setMode('all')));

let seen = 0;
async function show() {
  const mine = ++seen, typed = current(), q = clean(typed), m = mode, langs = LANGS[m];
  close();
  if (!q) {
    page.innerHTML = HOME;
    input.value = '';
    document.title = TITLE;
    return;
  }
  input.value = typed;
  document.title = typed + ' · 한국어 사전';
  const wait = setTimeout(() => { if (mine === seen && !words) page.replaceChildren(el('p', { class: 'say' }, '사전을 불러오는 중입니다…')); }, 200);
  try { await ready; } finally { clearTimeout(wait); }
  if (mine !== seen) return;
  const put = nodes => { if (mine === seen) { page.replaceChildren(...nodes); scrollTo(0, 0); } };
  const latinOnly = isLatin(q), han = HAN.test(q) && !HANGUL.test(q);

  if (m === 'ek') {
    const r = latinOnly ? await fromEnglish(q, langs) : { list: [] };
    return put(r.list.length ? r.list : [none(typed, latinOnly ? null : toAll('영한에서는 영어를 입력하십시오.'))]);
  }
  if (m === 'zk' && !isWild(q)) {
    const list = [];
    if (latinOnly) { if (isPinyin(q)) list.push(...(await fromPinyin(q)).list); }
    else if (han) {
      if (size(q) === 1) list.push(...await hanjaCard(q));
      const [r, k] = await Promise.all([fromChinese(q, langs), korean(q, langs)]);
      list.push(...(r.hit ? [...r.list.slice(0, 1), ...k.list, ...r.list.slice(1)] : [...k.list, ...r.list]));
    }
    return put(list.length ? list : [none(typed, latinOnly || han ? null : toAll('중한에서는 중국어, 한자, 병음을 입력하십시오.'))]);
  }
  if (isWild(q)) {
    const r = rows(`‘${q}’에 맞는 말`, words.wild(fold(q)), langs, { first: 40 });
    return put(r ? [r] : [none(typed)]);
  }
  if (isCho(q)) {
    const list = initials(q, langs), ids = exact(q); // ㄱ 本身也是词条（字母名）
    return put([...(await Promise.all(ids.slice(0, 2).map(entry))).map(e => article(e, langs)), ...(list.length || ids.length ? list : [none(typed)])]);
  }
  if (latinOnly) {
    const e = m === 'all' ? await fromEnglish(q, langs) : { list: [] }, r = await romaji(q, langs), list = [...e.list];
    if (r.hit && e.hit) {
      // 同一串字母既是英文又是罗马字：英文在前，开头指出韩语结果在哪里
      if (r.sure) {
        const at = el('div', { class: 'second' }, el('h2', {}, `로마자 ‘${q}’의 한국어`), ...r.list);
        list.unshift(tip('한국어: ', ...joined(r.heads.map(k => link(k))), ' ', button('아래에서 보기', () => at.scrollIntoView())));
        list.push(at);
      }
    } else if (r.hit) list.unshift(...r.list);
    else {
      const p = exact(q); // KTX、63빌딩 之类
      list.unshift(...(await Promise.all(p.slice(0, FULL).map(entry))).map(x => article(x, langs)));
    }
    if (m === 'all' && isPinyin(q)) {
      if (!e.hit && !r.hit) list.unshift(...(await fromPinyin(q)).list);
      else list.push(tip('중국어 병음으로도 찾을 수 있습니다. ', button(`병음 ${q} 찾기`, () => setMode('zk'))));
    }
    return put(list.length ? list : [none(typed)]);
  }
  const cards = han && size(q) === 1 ? await hanjaCard(q) : [];
  const k = await korean(q, langs), list = [...cards, ...k.list];
  if (!k.hit && !cards.length && size(q) > 1 && !han) {
    const pieces = await split(q);
    if (pieces.length) list.unshift(rows('낱말로 나누어 찾기', pieces, langs, { first: 20 }));
  }
  if (han && m === 'all') {
    // 汉字词在前，中文释义对应的词接在词条后面、“含有”之前
    const r = await fromChinese(q, langs).catch(err => { console.warn(err); return { list: [tip('중한 데이터를 불러오지 못했습니다. ', button('다시 시도', () => show().catch(fail)))] }; });
    const at = list.findIndex(n => n.classList.contains('group'));
    list.splice(at < 0 ? list.length : at, 0, ...r.list);
  }
  if (!list.length || !k.hit && !cards.length && !list[0].matches('section')) list.unshift(none(typed));
  if (list.length === 1 && !k.hit && !cards.length && list[0].matches('article')) list[0].append(m === 'all' ? el('p', {}, '표기를 바꾸거나, 기억나지 않는 글자를 ?로 바꾸어 보십시오. 예: 학?') : toAll('이 방향에는 결과가 없습니다.'));
  put(list);
}

function fail(err) {
  console.error(err);
  page.replaceChildren(el('article', {}, el('p', { class: 'def' }, '사전을 불러오지 못했습니다. 인터넷 연결을 확인하십시오.'),
    button('다시 시도', () => (words ? show() : load().then(show)).catch(fail))));
}

addEventListener('hashchange', () => show().catch(fail));
document.addEventListener('keydown', ev => {
  if (ev.key === '/' && document.activeElement !== input) { ev.preventDefault(); input.focus(); input.select(); }
});

load();
show().catch(fail);
// 罗马字的比较键算起来约半秒，空闲时先算好
ready.then(() => (window.requestIdleCallback || setTimeout)(() => words.romaji('a'))).catch(() => {});

/* ---------- 离线 ---------- */

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn(err));
  offline().catch(err => console.warn(err));
}

async function offline() {
  const btn = $('offline');
  await ready;
  if (!window.caches) return;
  const name = 'kodict-data-' + meta.version;
  const files = ['words.txt', 'han.json', 'hanja.json', 'zh-ko.json', 'en-ko.json', ...meta.starts.map((_, n) => `s/${n}.json`)]
    .map(f => new URL(`data/${f}?v=${meta.version}`, location.href).href);
  const have = async () => new Set((await (await caches.open(name)).keys()).map(r => r.url));
  const done = () => { btn.textContent = '오프라인에서 쓸 수 있습니다'; btn.disabled = true; };
  btn.textContent = `기기에 저장하여 오프라인으로 쓰기 (${meta.mb} MB)`;
  btn.hidden = false;
  let got = await have();
  if (files.every(u => got.has(u))) return done();
  const save = async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      got = await have();
      const cache = await caches.open(name), todo = files.filter(f => !got.has(f));
      let left = todo.length;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (todo.length) {
          await cache.add(todo.pop());
          left--;
          btn.textContent = `저장 중 ${Math.floor(100 * (1 - left / files.length))}%`;
        }
      }));
      navigator.storage?.persist?.();
      done();
    } catch (err) {
      console.warn(err);
      btn.disabled = false;
      btn.textContent = '저장이 중단되었습니다. 누르면 이어서 저장합니다';
    }
  };
  btn.addEventListener('click', save);
  addEventListener('appinstalled', save); // 安装成应用后自动保存
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) save();
}

/* ---------- 安装 ---------- */

let installer = null;
addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault();
  installer = ev;
  $('install').hidden = false;
});
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', () => {
  $('install').hidden = true; // 浏览器每次只允许弹一次
  installer?.prompt();
  installer = null;
});
