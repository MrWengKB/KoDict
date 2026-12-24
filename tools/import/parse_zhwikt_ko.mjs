/*
 * 中文版维基词典 → 韩语词条的中文释义、汉字写法，以及汉语词条译语表里的韩语对应词
 *   node tools/import/parse_zhwikt_ko.mjs zhwiktionary-….xml 输出.jsonl
 * 每行一种：
 *   {t, h, pos, s:[{def, tag, ex:[{ko,zh}]}], syn, ant, old}  释义；old 表示 {{朝字}} 旧格式的成批页面，来源不明，合并时不用
 *   {t, hj:[…]}                                               只有汉字写法、没有释义的页面（约二十万条，机器人导入）
 *   {c, r:[[音, 训, 训的原形, 两头音]]}                          单字的音训
 *   {tr: 汉语词, gloss, ko:[[词, 汉字]]}                        汉语 → 韩语译语
 * 改自 JaDict 的 extract_zh_ja.mjs。
 */
import fs from 'node:fs';
import { pages } from './dump.mjs';
import { simplify } from '../simplify.mjs';
import { render, links, strip, HAN, add, args } from './wikitext.mjs';

const [src, dest] = process.argv.slice(2);
if (!dest) { console.error('用法：node tools/import/parse_zhwikt_ko.mjs 数据包.xml 输出.jsonl'); process.exit(1); }
const KO = /^==\s*(?:\[\[)?(?:朝鮮語|朝鲜语|韓語|韩语|韓國語|韩国语)(?:\]\])?\s*==[^=\n]*$/m;
const HG = /[가-힣]/;

const TAG = { historical: '历史', history: '历史', archaic: '古语', rare: '罕用', uncommon: '不常用', Buddhism: '佛教', literary: '书面', obsolete: '废弃', dated: '过时', slang: '俚语', computing: '计算机', figurative: '比喻', figuratively: '比喻', informal: '非正式', colloquial: '口语', honorific: '敬语', humble: '谦让语', polite: '礼貌', anatomy: '解剖学', medicine: '医学', mathematics: '数学', dialect: '方言', dialectal: '方言', 'internet slang': '网络用语', 'Internet slang': '网络用语', Internet: '互联网', military: '军事', law: '法律', chemistry: '化学', physics: '物理学', astronomy: '天文学', derogatory: '贬义', music: '音乐', linguistics: '语言学', grammar: '语法', vulgar: '粗俗', offensive: '冒犯', philosophy: '哲学', religion: '宗教', transitive: '及物', intransitive: '不及物', biology: '生物学', botany: '植物学', zoology: '动物学', geography: '地理', politics: '政治', sports: '体育', neologism: '新词', Christianity: '基督教', Confucianism: '儒家', 'North Korea': '朝鲜', 'South Korea': '韩国', Yanbian: '延边', Gyeongsang: '庆尚道', Jeolla: '全罗道', Pyongan: '平安道', Hamgyong: '咸镜道', Yukjin: '六镇', Jeju: '济州' };
const GONE = new Set(['ref', 'defdate', 'c', 'cln', 'topics', 'senseid', 'sid', 'anchor', 'attention', 'attn', 'refn', 'cite', 'rfv-sense', 'rfc-sense', 'rfex', 'syn', 'ant', 'synonyms', 'antonyms', 'tcl', 'wikipedia', 'swp', 'cot', 'sense', '漢字', 'gloss-stub', 'was fwotd', 'cat', 'ko-regional']);
const ko = s => links(s || '').replace(/<[^<>]*>/g, '').replace(/[%^]|'{2,}|(?<=\S)-(?=\S)/g, '').replace(/\s+/g, ' ').replace(/^[\s-]+|[\s-]+$/g, '');
const FIELD = { 喻: '比喻', 俗: '俗语', 化: '化学', 佛: '佛教', 貶: '贬义', 贬: '贬义', 史: '历史', 旧: '过时', 舊: '过时', 植: '植物', 北韩: '朝鲜', 北韓: '朝鲜', 樂: '音乐', 乐: '音乐', 体: '体育', 数: '数学', 數: '数学', 数学: '数学', 物理: '物理学', 生物: '生物学', 古: '古语', 农: '农业', 農: '农业', 醫: '医学', 医: '医学', 建: '建筑', 口: '口语', 敬: '敬语' };
let tags = [], form = false;
const miss = {};
function tmpl({ name, pos, named }) {
  const a = i => pos[i] || '', more = x => (x && HAN.test(x) ? `：${x}` : '');
  if (GONE.has(name) || /^(r|rq|quote|cite).*:/.test(name)) return '';
  if (FIELD[name]) { add(tags, FIELD[name]); return ''; }
  switch (name) {
    case 'sup': return a(0).replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
    case 'lb': case 'label': case 'lbl': case 'tlb':
      for (const p of pos.slice(1)) { const t = TAG[p] || (HAN.test(p) ? simplify(p) : ''); if (t && !/^(或|和|在|现|常用于|主要用于|有时|多用于|也|可数|不可数)$/.test(t)) add(tags, t); }
      return '';
    case 'qual': case 'qualifier': case 'q': case 'i': case 'qf': { const t = pos.map(p => TAG[p] || (HAN.test(p) ? p : '')).filter(Boolean).join('、'); return t ? `（${t}）` : ''; }
    case 'gloss': case 'gl': return a(0) ? `（${a(0)}）` : '';
    case 'n-g': case 'ng': case 'ngd': case 'non-gloss': case 'non-gloss definition': case 'taxlink': case 'taxfmt': case 'small': case 'nowrap': case 'vern': return a(0);
    case 'lang': return a(1);
    case 'ko-l': case 'ko-inline': return ko(a(0)) + (HAN.test(a(3)) ? `（${a(3)}）` : '');
    case 'm': case 'l': case 'link': return ko(a(2) || a(1)) + (HAN.test(a(3) || named.t || '') ? `（${a(3) || named.t}）` : '');
    case 'zh-l': case 'zh-m': return a(0).split('/')[0];
    case 'w': case 'wp': return a(1) || a(0).replace(/^:?\w+:/, '');
    case 'hanja form of': case 'ko-hanja form of': case 'rfdef': case 'form of': case 'inflection of': case 'infl of': case 'def-uncertain': form = true; return '';
    case 'alternative form of': case 'alt form': case 'alternative spelling of': case 'dialectal form of': case 'nonstandard spelling of': case 'misspelling of': case 'dated spelling of': return `${ko(a(2) || a(1))}的另一种形式${more(a(3) || named.t)}`;
    case 'syn of': case 'synonym of': return `${ko(a(2) || a(1))}的同义词${more(a(3) || named.t)}`;
    case 'short for': case 'clipping of': case 'clip of': case 'abbreviation of': case 'abbr of': case 'ellipsis of': case 'contraction of': return `${ko(a(2) || a(1))}的简称${more(a(3) || named.t)}`;
    case 'surname': add(tags, '姓氏'); return '韩国姓氏';
    case 'given name': add(tags, '人名'); return /fem|女/.test(a(1)) ? '女性名字' : /male|男/.test(a(1)) ? '男性名字' : '人名';
    case 'place': {
      add(tags, '地名'); if (named.t || named.t1) return named.t || named.t1;
      const at = pos.slice(2).map(x => x.replace(/^[^/]*\//, '').replace(/<<|>>|\b[a-z]+\//g, '')).filter(x => HAN.test(x)).reverse().join('');
      return HAN.test(a(1)) ? `${at}的${a(1).replace(/<<|>>/g, '').split('/').find(x => HAN.test(x))}` : null;
    }
  }
  miss[name] = (miss[name] || 0) + 1;
  return null;
}
const punct = s => s.replace(/(?<=[^\x00-\x7f가-힣])\s+|\s+(?=[^\x00-\x7f가-힣])/g, '').replace(/([^\x00-\x7f]),(?=[^\x00-\x7f])/g, '$1，').replace(/([^\x00-\x7f]);(?=[^\x00-\x7f])/g, '$1；').replace(/（）|\(\)|\[+|\]+/g, '').replace(/^[:：、，。；\s]+|[\s，、；：:。]+$/g, '');
const define = raw => { tags = []; form = false; const s = render(raw.replace(/<sup>(\d+)<\/sup>/g, '{{sup|$1}}'), tmpl); return s === null ? null : punct(simplify(s)); };

const POS = [[/^(專有名詞|专有名词|人名|地名|姓氏|名詞|名词)/, 'noun'], [/^(依存名詞|依存名词|不完全名)/, 'noun-dep'], [/^(動詞|动词)/, 'verb'], [/^(形容詞|形容词)/, 'adj'], [/^(副詞|副词)/, 'adv'], [/^(代詞|代词)/, 'pron'], [/^(感嘆詞|感叹词|嘆詞|叹词)/, 'intj'], [/^(助詞|助词)/, 'particle'], [/^(後綴|后缀|前綴|前缀)/, 'affix'], [/^(限定詞|限定词|冠詞|冠形)/, 'det'], [/^(數詞|数词)/, 'num'], [/^(量詞|量词)/, 'noun-dep'], [/^(諺語|谚语|俗語|俗语)/, 'proverb'], [/^(慣用語|惯用语|成語|成语|短語|短语|習語|片語)/, 'phrase'], [/^(詞尾|词尾)/, 'ending']];
const posOf = h => POS.find(([re]) => re.test(h))?.[1];
const han = v => (v || '').split(/[,，、\/\s]+/).map(x => ko(x).replace(/[\s\-—~～]/g, '')).filter(x => HAN.test(x) && /^[\p{Script=Han}가-힣]+$/u.test(x));

const out = fs.createWriteStream(dest), stat = {};
const count = (k, n = 1) => { stat[k] = (stat[k] || 0) + n; };
const put = o => out.write(JSON.stringify(o) + '\n');

for await (const [title, text] of pages(src)) {
  // 汉语词条译语表里的韩语
  if (/\|ko\||韩语|韓語|朝鮮語|朝鲜语/.test(text)) {
    const zh = title.replace(/\/(翻譯|翻译|translations)$/, '');
    if (HAN.test(zh) && !/[\p{Script=Hiragana}\p{Script=Katakana}가-힣]/u.test(zh) && (zh !== title || /^==\s*(?:\[\[)?(?:漢語|汉语|官話|中文)/m.test(text))) {
      let gloss = '';
      for (const l of text.split('\n')) {
        let m;
        if ((m = l.match(/^\{\{(?:trans-top|翻譯-頂|翻译-顶)(?:\|([^{}|]*))?/))) { gloss = m[1] ? simplify(links(m[1])) : ''; continue; }
        if (/^=/.test(l)) gloss = '';
        if (!/^\*+:?\s*(?:朝[鮮鲜][語语文]|[韓韩]([國国])?[語语文]|\{\{(?:T\|)?ko\}\})/.test(l)) continue;
        const list = [];
        for (const x of l.matchAll(/\{\{tt?[+\-ø]?\+?\|ko\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/g)) {
          const a = args('x|' + links(x[1])), w0 = ko(a.named.alt || a.pos[0]), h = han(w0.match(/[(（]([^()（）]*)[)）]/)?.[1])[0], w = w0.replace(/\s*[(（][^()（）]*[)）]/g, '').trim();
          if (/^[가-힣][가-힣 ]*$/.test(w)) list.push(h ? [w, h] : [w]);
        }
        if (list.length) { put({ tr: simplify(zh), ...(gloss && { gloss }), ko: list }); count('汉语词的韩语译语', list.length); }
      }
    }
  }
  const m0 = text.match(KO);
  if (!m0 || /[:\/]/.test(title)) continue;
  const body = strip(text.slice(m0.index + m0[0].length).split(/^==[^=]/m)[0]);
  if ([...title].length === 1 && HAN.test(title)) {
    const r = [];
    for (const m of links(body).matchAll(/\{\{ko-hanja(?:\/new)?\|([^{}]*)\}\}/g)) {
      const a = args('x|' + m[1]);
      if (a.named.hangeul) { const [x, ...y] = a.named.hangeul.split(/[>,\/ ]+/).filter(z => /^[가-힣]$/.test(z)); if (x) r.push([x, '', '', y]); continue; }
      const i = a.pos.indexOf(''), p = (i < 0 ? a.pos : a.pos.slice(0, i)).filter(x => HG.test(x)), y = i < 0 ? [] : a.pos.slice(i + 1).filter(x => HG.test(x));
      if (p.length) r.push([p.at(-1), p.length > 1 ? p.at(-2) : '', p.length > 2 ? p[0] : '', y]);
    }
    if (!r.length) for (const m of links(body).matchAll(/\{\{朝字音\|([^{}]*)\}\}/g)) for (const x of m[1].match(/[가-힣]/g) || []) if (!r.some(y => y[0] === x)) r.push([x, '', '', []]);
    if (r.length) { put({ c: title, r }); count('单字音训'); }
    continue;
  }
  if (!HG.test(title)) continue;
  const m1 = body.match(/汉字或谚汉混合表记[：:]([^\n]*)/);
  if (m1 && !/^#/m.test(body)) {
    const l = [...m1[1].replace(/^.*?(?=\{\{hz|（)/, '').matchAll(/\[\[([^\[\]|]+)/g)].map(x => x[1].replace(/\s/g, '')).filter(x => HAN.test(x) && /^[\p{Script=Han}가-힣]+$/u.test(x));
    if (l.length) { put({ t: title, hj: [...new Set(l)] }); count('只有汉字写法'); }
    continue;
  }
  const old = /\{\{(朝字|类\|朝|類\|朝)/.test(body) || undefined;
  const blocks = []; let blk = null, eh = [], mode = '', s = null;
  const open = pos => { blk = { t: title, h: [], pos, s: [], syn: [], ant: [], old, eh }; blocks.push(blk); s = null; };
  for (const l0 of body.split('\n')) {
    const l = l0.trim(), h = l.match(/^(=+)\s*(.*?)\s*=+$/);
    if (h) {
      const x = links(h[2]).replace(/\{\{[^{}]*\}\}/g, '').trim(), p = posOf(x); s = null;
      if (/^(詞源|词源|來源|来源|语源|語源)/.test(x)) { mode = 'etym'; eh = []; blk = null; }
      else if (/^(近義|近义|同義|同义)/.test(x)) mode = 'syn';
      else if (/^(反義|反义)/.test(x)) mode = 'ant';
      else if (p) { mode = 'def'; open(p); }
      else mode = 'skip';
      continue;
    }
    for (const m of links(l).matchAll(/\{\{(ko-[a-z -]+|类|類|漢字)((?:\|(?:[^{}]|\{\{[^{}]*\}\})*)?)\}\}/gi)) {
      const a = args('x' + m[2]), n = m[1].toLowerCase();
      if (n === '类' || n === '類') { mode = 'def'; open({ 名: 'noun', 动: 'verb', 動: 'verb', 形: 'adj', 副: 'adv', 数: 'num', 代: 'pron', 叹: 'intj', 助: 'particle', 冠: 'det' }[a.pos[1]] || ''); continue; }
      if (n === 'ko-etym-sino') { const y = a.pos.filter(z => /^\p{Script=Han}+$/u.test(z)).join(''); if ([...y].length === title.length) add(eh, y); continue; }
      if (n === 'ko-hanjatab') continue;
      for (const v of han(a.named.hanja || (n === '漢字' ? a.pos[0] : ''))) add(blk ? blk.h : eh, v);
    }
    if (mode === 'syn' || mode === 'ant') {
      if (blk) for (const m of l.matchAll(/\{\{ko-l\|([^|{}]+)|\{\{(?:l|m)\|ko\|([^|{}]+)/g)) { const w = ko(m[1] || m[2]).replace(/\s*\(.*\)/, ''); if (HG.test(w) && w !== title && blk[mode].length < 8) add(blk[mode], w); }
      continue;
    }
    if (mode !== 'def' || !blk) continue;
    let m = l.match(/^#+\s*:+\s*\{\{(syn|ant)\|ko\|(.*)\}\}/);
    if (m) { for (const p of args('x|' + links(m[2])).pos) { const w = ko(p).replace(/\s*\(.*\)/, ''); if (/^[가-힣 ]+$/.test(w) && blk[m[1]].length < 8) add(blk[m[1]], w); } continue; }
    if ((m = l.match(/^#+\s*([^*:#\s].*)$/))) {
      const d = define(m[1]); s = null;
      if (d === null) { count('含未识别模板而舍弃的释义'); continue; }
      if (form || !HAN.test(d)) continue;
      s = { def: d }; if (tags.length) s.tag = tags; blk.s.push(s); continue;
    }
    if (s && (m = links(l).match(/^#+[:*]+\s*\{\{(?:ko-usex|ko-x|uxi?|usex)\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/)) && (s.ex || []).length < 2) {
      const a = args('x|' + m[1].replace(/\{\{[^{}|]*\|([^{}|]*)[^{}]*\}\}/g, '$1')), p = a.pos[0] === 'ko' ? a.pos.slice(1) : a.pos;
      const k = ko((p[0] || '').replace(/\([^()]*\p{Script=Han}[^()]*\)/gu, '')).replace(/\s+([.?!,])/g, '$1'), z = [a.named.t, ...p.slice(1)].find(x => x && HAN.test(x) && !HG.test(x));
      if (HG.test(k) && k.length >= 3 && k.length <= 90 && z) (s.ex ??= []).push({ ko: k, zh: punct(simplify(z.replace(/'{2,}|\[|\]/g, ''))) });
    }
  }
  for (const b of blocks) {
    if (!b.h.length) b.h = [...b.eh]; delete b.eh;
    if (!b.s.length) continue;
    for (const f of ['h', 'syn', 'ant']) if (!b[f].length) delete b[f];
    put(b); count(old ? '旧格式词条' : '词条');
  }
}
out.end(); console.log(stat);
console.log(Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 40).map(x => x.join(' ')).join(' | '));
