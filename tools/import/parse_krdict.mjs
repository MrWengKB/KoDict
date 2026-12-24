/*
 * KRDict（한국어기초사전）官方全量 JSON → 词条
 *   node tools/import/parse_krdict.mjs JSON目录 输出.jsonl [只取前几条]
 * 数据从 https://krdict.korean.go.kr/download/downloadPopup 下载（“Json 전체 내려받기”），不用登录。
 *
 * 词条按义项排列，韩、中、英三种释义一一对应：zh、en 的 s 是所属的韩语义项序号。
 * 另外输出 输出.conj.tsv：官方标注的活用形，用来核对 js/deinflect.js。
 * 发音音频不允许再分发，不收。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { add } from './wikitext.mjs';

const { romanize, loose } = createRequire(import.meta.url)('../../js/hangul.js');

const [dir, dest, limit = Infinity] = process.argv.slice(2);
if (!dest) { console.error('用法：node tools/import/parse_krdict.mjs JSON目录 输出.jsonl [条数]'); process.exit(1); }
const list = x => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
const clean = s => (s || '').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').normalize('NFC').replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const feats = o => Object.fromEntries(list(o?.feat).map(f => [f.att, clean(f.val)]));

const POS = { 명사: 'noun', 동사: 'verb', 형용사: 'adj', 부사: 'adv', 관형사: 'det', 접사: 'affix', 어미: 'ending', '의존 명사': 'noun-dep', 감탄사: 'intj', 조사: 'particle', 대명사: 'pron', 수사: 'num', '보조 동사': 'aux-v', '보조 형용사': 'aux-adj' };
const UNIT = { 관용구: 'idiom', 속담: 'proverb', '문법‧표현': 'grammar', 구: 'phrase' };
const HAN = /\p{Script=Han}/u, LATIN = /\p{Script=Latin}/u, HANGUL = /[가-힣]/;
const NONE = /^[(（]\s*(无对应词汇|no equivalent expression)\s*[)）]$/i;
const KEEP = { 구: 3, 문장: 3, 대화: 1 }; // 每个义项留几条例句

const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort((a, b) => parseInt(a) - parseInt(b));
const out = [], conj = [], freqText = [], stat = {};
const count = (k, n = 1) => { stat[k] = (stat[k] || 0) + n; };
const ids = new Set();

loop: for (const f of files) {
  for (const e of list(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).LexicalResource.Lexicon.LexicalEntry)) {
    if (out.length >= limit) break loop;
    const a = feats(e), lem = list(e.Lemma).map(feats), full = lem[0]?.writtenForm || '';
    // “나라님[임금님]도”：方括号里是可以替换前一个词的说法，只用于检索
    const k = full.replace(/\[[^\]]*\]/g, ''), swap = full.includes('[') ? [full.replace(/(\S+)\[([^\]]*)\]/g, '$2')] : [];
    if (!k) { count('没有词头'); continue; }
    // 惯用语、谚语的编号是它所属词条的编号
    const sub = /^(관용구|속담)$/.test(a.lexicalUnit || ''), id = 'krdict_' + e.val + (sub ? '_' + k.replace(/\s+/g, '') : '');
    if (ids.has(id)) { count('id 重复'); continue; }
    ids.add(id);
    const o = { id, k, pos: [] };
    if (sub) o.of = 'krdict_' + e.val;
    if (+a.homonym_number) o.hom = +a.homonym_number;
    if (POS[a.partOfSpeech]) o.pos.push(POS[a.partOfSpeech]); else if (UNIT[a.lexicalUnit]) o.pos.push(UNIT[a.lexicalUnit]);
    else if (a.partOfSpeech && a.partOfSpeech !== '품사 없음') count('不认识的词性 ' + a.partOfSpeech);
    if (/^(초급|중급|고급)$/.test(a.vocabularyLevel || '')) o.level = a.vocabularyLevel;

    // 词源：▽ 表示音变，← 表示原词，▼ 表示和制之类；/ 分开几种写法
    const raw = (a.origin || '').replace(/[▽▼]/g, '').trim();
    if (raw && raw !== k && (HAN.test(raw) || LATIN.test(raw))) {
      const han = HAN.test(raw.replace(/\[[^\]]*\]/g, '')), latin = LATIN.test(raw);
      o.origin = han && !latin && !HANGUL.test(raw) ? 'hanja' : latin && !han && !HANGUL.test(raw) ? 'loan' : 'mixed';
      o.ety = raw;
      if (han && !latin) o.hanja = raw.replace(/←/g, '');
    } else if (a.lexicalUnit === '단어' && !raw) o.origin = 'native';

    const pron = [];
    for (const w of list(e.WordForm)) {
      const p = feats(w);
      if (p.type === '발음' && p.pronunciation) add(pron, p.pronunciation.replace(/ː/g, ':'));
      if (p.type === '활용' && p.writtenForm) {
        add(o.conj ??= [], p.writtenForm);
        for (const r of list(w.FormRepresentation)) { const y = feats(r); if (y.writtenForm) add(o.conj, y.writtenForm); }
      }
    }
    if (pron.length) o.pron = pron.join(', ').replace(/:/g, 'ː');
    for (const x of o.conj || []) conj.push(`${x}\t${k}`);
    const alt = [...swap, ...lem.slice(1).flatMap(x => (x.variant || '').split(/\s*,\s*/))].filter(x => x && x !== k);
    if (alt.length) o.alt = [...new Set(alt)];
    if (a.annotation) o.note = a.annotation;

    o.ko = []; o.zh = []; o.en = []; o.ex = [];
    for (const s of list(e.Sense)) {
      const d = feats(s);
      if (!d.definition) { count('义项没有释义'); continue; }
      const n = o.ko.length, x = { def: d.definition, src: 'krdict' };
      const pat = list(s.feat).filter(f => f.att === 'syntacticPattern').map(f => clean(f.val));
      if (pat.length) x.pat = pat;
      const note = [d.annotation, d.syntacticAnnotation].filter(Boolean).join(' '); if (note) x.note = note;
      o.ko.push(x);
      for (const q of list(s.Equivalent)) {
        const v = feats(q), to = { 중국어: 'zh', 영어: 'en' }[v.language];
        if (!to) continue;
        const lemma = (v.lemma || '').replace(/^[;；，,\s]+|[;；，,\s]+$/g, ''), def = v.definition || '';
        // 语法词没有英文对应词时，官方填的是罗马字（먹다 → meokda），不算释义
        const roman = to === 'en' && !/^(noun|verb|adj|adv|phrase|intj)$/.test(o.pos[0]) && [romanize(k), romanize(k, true)].some(x => loose(x) === loose(lemma));
        if (lemma && !NONE.test(lemma) && !roman) o[to].push({ def: lemma, ...(def && def !== lemma && { exp: def }), src: 'krdict', s: n });
        else if (def) o[to].push({ exp: def, src: 'krdict', s: n }); // 没有对应词，只有解释
      }
      const got = {};
      for (const y of list(s.SenseExample)) {
        const fs1 = list(y.feat), t = fs1.find(f => f.att === 'type')?.val, xs = fs1.filter(f => f.att === 'example').map(f => clean(f.val)).filter(Boolean);
        for (const z of xs) freqText.push(z);
        if (!xs.length || (got[t] = (got[t] || 0) + 1) > (KEEP[t] || 0)) continue;
        o.ex.push({ ko: t === '대화' ? xs.map((z, i) => `${'가나다라'[i] || '―'}: ${z}`).join('\n') : xs[0], src: 'krdict', s: n });
      }
      for (const r of list(s.SenseRelation)) {
        const v = feats(r), to = { 유의어: 'syn', 반대말: 'ant', 참고어: 'rel', 준말: 'short', 본말: 'full', 큰말: 'rel', 작은말: 'rel', 센말: 'rel', 여린말: 'rel', 높임말: 'hon', 낮춤말: 'hum' }[v.type];
        if (to && v.lemma && v.lemma !== k) add(o[to] ??= [], v.lemma);
      }
    }
    for (const r of list(e.RelatedForm)) { const v = feats(r); if (v.type === '파생어' && v.writtenForm) add(o.der ??= [], v.writtenForm); }
    if (!o.ko.length) continue;
    count(o.pos[0] || '无词性'); count('来源 ' + (o.origin || '未标'));
    out.push(o);
  }
}
fs.writeFileSync(dest, out.map(o => JSON.stringify(o)).join('\n') + '\n');
fs.writeFileSync(dest + '.conj.tsv', conj.join('\n') + '\n');
fs.writeFileSync(dest + '.text.txt', freqText.join('\n') + '\n');
console.log({ 词条: out.length, 有中文: out.filter(o => o.zh.length).length, 有英文: out.filter(o => o.en.length).length, 有汉字: out.filter(o => o.hanja).length, 例句: out.reduce((n, o) => n + o.ex.length, 0), 活用形: conj.length }, stat);
