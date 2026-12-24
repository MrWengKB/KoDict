/*
 * 韩文版维基词典（kaikki.org 提取的 JSONL）→ 韩语词条
 *   node tools/import/parse_kowikt.mjs raw-wiktextract-data.jsonl.gz kowiktionary-….xml 输出.jsonl
 * 译语从原始数据包读取：提取版把“[[proper]] [[amount]]”拆成了两个词，不能用。
 * 每行：{t, pos, hanja, origin, ety, s:[{def, tag, ex:[…]}], syn, ant, zh:[…], en:[…]}
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { add, links, strip } from './wikitext.mjs';
import { pages } from './dump.mjs';
import { simplify } from '../simplify.mjs';

const [src, xml, dest] = process.argv.slice(2);
if (!dest) { console.error('用法：node tools/import/parse_kowikt.mjs 数据包.jsonl.gz 数据包.xml 输出.jsonl'); process.exit(1); }
const HAN = /\p{Script=Han}/u, ONLY_HAN = /^\p{Script=Han}+$/u;
const POS = { noun: 'noun', verb: 'verb', adj: 'adj', adv: 'adv', name: 'noun', det: 'det', suffix: 'affix', prefix: 'affix', proverb: 'proverb', intj: 'intj', num: 'num', particle: 'particle', pron: 'pron', phrase: 'idiom', counter: 'noun-dep' };
const clean = s => s.normalize('NFC').replace(/[\ue000-\uf8ff\u200b]/g, '').replace(/\{\{[^{}]*\}\}|\[\[|\]\]|'{2,}/g, '').replace(/\(부록:[^()]*\)/g, '').replace(/\s+/g, ' ').replace(/\s+([.,)])/g, '$1').trim();
// 混在例句里的说明文字
const FAKE = /^(비슷한\s?말|반대말|동사|형용사|부사|명사|유의어|반의어|참고|파생어|합성어|어원|발음|로마자|관용구|속담|준말|본말|큰말|작은말|센말|여린말|높임말|활용|영어|한자|표준어|북한|문화어|동의어|복수|사동|피동)\s*[:：]/;
// 词 → 各译语表 [{en, zh}]
const trans = new Map();
for await (const [title, text] of pages(xml)) {
  if (!/^[가-힣]/.test(title) || !/영어/.test(text)) continue;
  const list = []; let cur = null;
  for (const l of strip(text).split('\n')) {
    if (/외국어\s*\||번역.*=|trans-top/.test(l)) { cur = null; continue; }
    const m = l.match(/^\*+\s*(영어|중국어)\s*(?:\((?:en|zh)\))?\s*[:：]\s*(.+)$/);
    if (!m) continue;
    const v = links(m[2].replace(/\{\{(?:lang|l|t\+?|m)\|(?:en|zh|cmn)\|([^{}|]*)[^{}]*\}\}/gi, '$1')).replace(/\{\{[^{}]*\}\}|'{2,}|\([^()]*\)|（[^（）]*）|\d+\s*[.)]/g, ' ');
    const en = m[1] === '영어';
    const xs = v.split(/[,;，；、\/]|\s[\d#]+\s/).map(x => x.replace(/\s+/g, ' ').replace(/^[\s:.]+|[\s:.]+$/g, '')).filter(x => (en ? /^[A-Za-z][\p{L}\p{N}' .-]*$/u.test(x) && x.length <= 50 : /^\p{Script=Han}{1,12}$/u.test(x)));
    if (!xs.length) continue;
    if (!cur || cur[en ? 'en' : 'zh']) list.push(cur = {});
    cur[en ? 'en' : 'zh'] = [...new Set(en ? xs : xs.map(simplify))].slice(0, 6);
  }
  if (list.length) trans.set(title, list);
}
const out = [], perWord = new Map(), stat = {};
const count = k => { stat[k] = (stat[k] || 0) + 1; };

for await (const l of readline.createInterface({ input: fs.createReadStream(src).pipe(zlib.createGunzip()) })) {
  const d = JSON.parse(l);
  if (d.lang_code !== 'ko' || !/^[가-힣]/.test(d.word || '') && !/^-?[가-힣 ]+-?$/.test(d.word || '')) continue;
  const t = d.word.normalize('NFC').trim(), pos = POS[d.pos];
  if (!pos) { count('不收的词类 ' + d.pos); continue; } // 어근、단독 음절 等
  if (/[^가-힣ㄱ-ㅣ \-A-Za-z0-9·,?!]/.test(t) || /^[가-힣]$/.test(t) && !d.senses.some(s => s.glosses)) { count('词头不规范'); continue; }
  const o = { t, pos: [pos], s: [] };
  if (d.pos === 'name') o.name = true;
  for (const s of d.senses || []) {
    if ((s.tags || []).includes('no-gloss') || !s.glosses?.length) continue;
    let def = clean(s.glosses.at(-1));
    const tag = [];
    def = def.replace(/^\(([가-힣ㆍ· ]{1,8})\)\s*/, (m, x) => (/(뒤|앞|붙어|쓰여|에서|으로|부정)/.test(x) ? m : (tag.push(x), '')));
    if (def.length < 2 || !/[가-힣]/.test(def) || /<|\{|\|/.test(def) || /어근\.?$/.test(def)) { count('不能用的释义'); continue; }
    const x = { def }; if (tag.length) x.tag = tag;
    for (const e of s.examples || []) {
      const z = clean(e.text || '').replace(/^예문\s*[:：]\s*/, '').replace(/^[*·•]\s*/, '');
      if (FAKE.test(z) || !/[가-힣]/.test(z) || z.length < 5 || z.length > 120 || (x.ex || []).length >= 2) continue;
      (x.ex ??= []).push(z);
    }
    o.s.push(x);
  }
  // 词源：한자 學校；영어 computer；< 중세 한국어 …
  const ety = clean((d.etymology_texts || []).join(' ').split(/\n|:\*/)[0]).replace(/^[<＜]\s*/, '');
  const forms = (d.forms || []).map(f => f.form?.normalize('NFC')).filter(x => x && ONLY_HAN.test(x));
  const han = [...ety.matchAll(/한자(?:어)?\s*[‘'(]?\s*(\p{Script=Han}+)/gu)].map(m => m[1]);
  // “화려 (한자 華麗) + 하다”：汉字部分的字数等于对应的音节数才算
  const syl = t.replace(/[^가-힣]/g, '');
  const whole = [...forms, ...han].find(x => [...x].length === syl.length);
  const stem = !whole && /(하다|되다|히|스럽다|롭다|시키다)$/.test(syl) && [...han, ...forms].find(x => syl.replace(/(하다|되다|히|스럽다|롭다|시키다)$/, '').length === [...x].length);
  if (whole) { o.hanja = whole; o.origin = 'hanja'; }
  else if (stem) { o.hanja = stem + syl.slice([...stem].length); o.origin = 'mixed'; }
  else if (/(영어|독일어|프랑스어|일본어|이탈리아어|스페인어|포르투갈어|네덜란드어|러시아어|라틴어|그리스어)/.test(ety) && !HAN.test(ety)) o.origin = 'loan';
  if (ety && ety.length <= 120 && !/^한자/.test(ety) && /[가-힣A-Za-z]/.test(ety)) o.ety = ety;
  const words = list => [...new Set((list || []).filter(x => !x.sense || o.s.length === 1 || o.s[0]?.def.startsWith(clean(x.sense).slice(0, 8))).map(x => clean(x.word || '').replace(/\d+$/, '')).filter(x => /^[가-힣 ]{1,12}$/.test(x) && x !== t))].slice(0, 8);
  const syn = words(d.synonyms), ant = words(d.antonyms);
  if (syn.length) o.syn = syn; if (ant.length) o.ant = ant;
  out.push(o);
  (perWord.get(t) || perWord.set(t, []).get(t)).push(o);
}
// 译语表只有一个时归第一个词条；个数和词条数相同时依次对应；其余对不准，不要
for (const [t, l] of perWord) {
  const x = trans.get(t); if (!x) continue;
  if (x.length === 1) Object.assign(l.find(o => o.s.length) || l[0], x[0]);
  else if (x.length === l.length) l.forEach((o, i) => Object.assign(o, x[i]));
  else count('译语表对不上');
}
const kept = out.filter(o => o.s.length || o.zh || o.en);
stat.收 = kept.length;
fs.writeFileSync(dest, kept.map(o => JSON.stringify(o)).join('\n') + '\n');
console.log(stat);
