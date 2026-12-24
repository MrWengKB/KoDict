/*
 * Unihan + 三种维基词典的汉字音训 + ChiDict 拼音 → 汉字层和字形对照表
 *   node tools/import/build_hanja.mjs Unihan目录 ChiDict目录 parsed目录 kowiktionary-….xml 输出目录
 * 输出 hanja.jsonl：{c, r:[[音, 训, 两头音]], simp, trad, kr, py:[], pyk:[], st:笔画, rad:部首, lv:M|H, en:[]}
 *      variants.tsv：归一化键（简体）、韩国字形、繁体、简体、同类全部字
 */
import fs from 'node:fs';
import path from 'node:path';
import { map as T2S } from '../simplify.mjs';
import { pages } from './dump.mjs';
import { add, args, links, strip } from './wikitext.mjs';

const [unihan, chidict, parsed, xml, dest] = process.argv.slice(2);
if (!dest) { console.error('用法见文件开头'); process.exit(1); }
const read = f => fs.readFileSync(f, 'utf8').split('\n').filter(l => l && l[0] !== '#');
const ch = u => String.fromCodePoint(parseInt(u.slice(2), 16));

// 韩国通行的字形 → 通行繁体。Unihan 的异体关系太宽，这里逐个列出
const KR = '敎教 查查 擧舉 淸清 靑青 鬪鬥 飮飲 鄕鄉 窓窗 卽即 旣既 鑛礦 槪概 甁瓶 値值 飜翻 竝並 鎭鎮 敍敘 氷冰 倂併 晩晚 喩喻 汚污 痲麻 彫雕 尙尚 呪咒 蔘參 顚顛 緖緒 姙妊 煖暖 悤匆 讐讎 愼慎 隷隸 揷插 妬妒 艶艷 鍼針 郞郎 髥髯 塡填 餠餅 碁棋 棊棋 痺痹 幇幫 靭韌 漑溉 紬綢 擡抬 遡溯 諮咨 躙躪 戱戲 楕橢 穽阱 嶽岳 慂恿 疎疏 簒篡 姸妍 澁澀 廏廄 廐廄 壻婿 屛屏 悧俐 駞駝 殭僵 栢柏 晳皙 臙胭 嚬顰 菴庵 疋匹 韈襪 暎映 顦憔 顇悴 癨霍 畵畫 隣鄰 豊豐 姉姊 覇霸 毘毗 呑吞 寃冤 孼孽 昻昂 劒劍 裵裴 叡睿 俓徑 曺曹 飡餐 朞期 楡榆 砦寨 茘荔 勅敕 塼磚 増增 撃擊 髪髮 覩睹 円圓 伝傳 歯齒 軽輕 麭包 騈駢 眞真 硏研 爲為 產産 說説 柹柿 査查 强強 彊強 敎教 內内 黃黄 錄録 綠緑 靜静 淨浄 淚涙 戶户 免免 巖岩 裡裏 牀床 羣群 峯峰 鷄雞 雜雜 脚腳 却卻 踪蹤 蹟跡 迹跡 秘祕 唇脣 晉晋 徧遍 炤照 輓挽 諡謚 效効 勳勛 鑑鑒 鉤鈎 甕瓮 麵麪 兎兔 兔兎 焰燄 决決 况況 准準 凉涼 减減 歎嘆 咏詠 灾災 棲栖 奬獎 銳鋭 稅税 悅悦 脫脱 閱閲 蛻蜕 衞衛 粧妝 裝装 潛潜 蠶蚕 盜盗 姦奸 恒恆 毁毀 臺台 舘館 罸罰 册冊 嘗嚐 褓褓'.split(' ').map(x => [...x]).filter(([a, b]) => a !== b);
// 两字互指或只是简体关系的，交给 T2S
const krOf = new Map();
KR.push(['産', '產']);
const FORMS = new Set('眞敎硏爲産强');
for (const [k, t] of KR) if ((!T2S.has(k) || FORMS.has(k)) && !krOf.has(k) && krOf.get(t) !== k) krOf.set(k, t);

const V = {}, U = {};
for (const l of read(path.join(unihan, 'Unihan_Variants.txt'))) { const [u, f, v] = l.split('\t'); (V[f] ??= new Map()).set(ch(u), v.split(' ').map(x => ch(x.split('<')[0]))); }
const WANT = new Set(['kMandarin', 'kHangul', 'kDefinition', 'kTotalStrokes', 'kRSUnicode', 'kKoreanEducationHanja', 'kTGH']);
for (const f of fs.readdirSync(unihan)) if (/\.txt$/.test(f)) for (const l of read(path.join(unihan, f))) { const [u, k, v] = l.split('\t'); if (WANT.has(k)) (U[ch(u)] ??= {})[k] = v; }
const simp1 = c => { const s = T2S.get(c); if (s) return s; const v = (V.kSimplifiedVariant?.get(c) || []).filter(x => x !== c && U[x]?.kTGH); return U[c]?.kTGH ? c : v[0] || c; };
const fold = c => { let x = krOf.get(c) || c; x = simp1(x); return x; };

/* ---------- 音训 ---------- */
const H = new Map(), get = c => H.get(c) || H.set(c, { c, r: [], en: [] }).get(c);
// 训用冠形：풀다 → 풀。收音为 ㅂㅅㄷㅎ 的可能不规则，保留原形
const adnominal = h => h.replace(/([가-힣])다$/, (m, x) => { const n = x.codePointAt() - 0xac00, j = n % 28; return j === 0 ? String.fromCodePoint(0xac00 + n + 8) : j === 8 ? x : [17, 19, 7, 27].includes(j) ? m : x + '을'; });
const put = (c, s, h, d = []) => {
  if (!/^[가-힣]$/.test(s)) return;
  h = adnominal((h || '').replace(/(?<=\S)-(?=\S)|\([^()]*\)/g, '').replace(/\s+/g, ' ').trim());
  const o = get(c), same = o.r.filter(x => x[0] === s);
  if (same.some(x => x[1] === h || !h)) { if (d.length) for (const y of d) add(same[0][2], y); return; }
  const blank = same.find(x => !x[1]);
  if (blank) blank[1] = h; else if (same.length < 3) o.r.push([s, h, [...d]]);
};
const jl = f => read(path.join(parsed, f)).map(l => JSON.parse(l));
for (const o of jl('enwikt.jsonl')) if (o.c) { for (const [s, h, , d] of o.r) put(o.c, s, h, d); add(get(o.c).en, ...o.en.slice(0, 6)); }
for (const o of jl('zhwikt.jsonl')) if (o.c) for (const [s, h, , d] of o.r) if (h || !H.get(o.c)?.r.length) put(o.c, s, h, d);
for await (const [t, x0] of pages(xml)) {
  if ([...t].length !== 1 || !/\p{Script=Han}/u.test(t)) continue;
  const x = links(strip(x0));
  for (const m of x.matchAll(/\{\{ko-hanja\|([^{}]*)\}\}/g)) { const p = args('x|' + m[1]).pos.filter(y => /[가-힣]/.test(y)); if (p.length > 1 && !H.get(t)?.r.some(y => y[0] === p.at(-1) && y[1])) put(t, p.at(-1), p.at(-2)); }
  const m = x.match(/\{\{한자풀이\s*\|([^{}]*)\}\}/);
  if (!m) continue;
  const a = Object.fromEntries(m[1].split(/\n?\|/).map(y => y.split('=')).filter(y => y.length > 1).map(([y, ...z]) => [y.trim(), z.join('=').replace(/\n/g, ' ').trim()])), hs = (a.훈 || '').replace(/\([^()]*\)|（[^（）]*）/g, '').split(/[,，·\/、;]/).map(y => y.trim()).filter(y => /^[가-힣 ]{1,12}$/.test(y));
  const ss = (a.음 || '').match(/[가-힣]/g) || [];
  if (ss.length && !(H.get(t)?.r || []).some(y => y[1])) put(t, ss[0], hs.slice(0, 2).join(', '));
}
for (const c in U) if (U[c].kHangul) for (const x of U[c].kHangul.split(' ')) { const s = x.split(':')[0]; if (!H.get(c)?.r.some(y => y[0] === s || y[2].includes(s))) put(c, s, ''); }

/* ---------- 拼音 ---------- */
const plain = s => s.normalize('NFD').replace(/u\u0308/g, 'v').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const toned = new Map(), bare = new Map();
for (const l of read(path.join(chidict, 'dict/chars.jsonl'))) {
  const o = JSON.parse(l), list = [];
  for (const r of o.c?.r || []) for (const p of (r.p || '').split(/[,，、\s]+/)) if (/^[\p{Script=Latin}\u0300-\u036f]+$/u.test(p)) add(list, p.normalize('NFC'));
  if (list.length) toned.set(o.k, list);
}
for (const l of read(path.join(chidict, 'dict/pinyin.tsv'))) { const [c, p] = l.split('\t'); bare.set(c, p.split(' ')); }

// 训里常有“배울”（冠形）和“학교”（词义）混在一起；其余来源见上
const groups = new Map(), n = { 有训: 0, 无拼音: 0 }, seen = new Set();
const used = new Set();
for (const [f, k] of [['krdict.jsonl', 'hanja'], ['kowikt.jsonl', 'hanja'], ['enwikt.jsonl', 'h'], ['zhwikt.jsonl', 'h']]) for (const o of jl(f)) for (const c of [].concat(o[k] || []).join('').normalize('NFKC').match(/\p{Script=Han}/gu) || []) used.add(c);
for (const c of used) if (!H.has(c)) get(c);
for (const c of [...H.keys(), ...krOf.keys(), ...krOf.values()]) for (const x of [c, krOf.get(c) || c, fold(c)]) { if (seen.has(x)) continue; seen.add(x); const k = fold(x); (groups.get(k) || groups.set(k, []).get(k)).push(x); }
const out = [];
for (const o of H.values()) {
  const { c } = o, u = U[c] || {}, t = krOf.get(c) || c, s = fold(c);
  if (!used.has(c) && !o.r.some(r => r[1]) && !u.kKoreanEducationHanja && !o.en.length) continue;
  o.r = o.r.map(r => (r[2].length ? r : r.slice(0, 2)));
  if (s !== c) o.simp = s;
  if (t !== c) o.trad = t;
  o.py = [c, t, s].map(x => toned.get(x)).find(Boolean) || [c, t, s].map(x => U[x]?.kMandarin?.split(' ')).find(Boolean) || [];
  o.pyk = add(o.py.map(plain).filter((x, i, a) => a.indexOf(x) === i), ...(bare.get(s) || []));
  if (u.kTotalStrokes) o.st = +u.kTotalStrokes.split(' ')[0];
  if (u.kRSUnicode) o.rad = +u.kRSUnicode.match(/^\d+/)[0];
  if (u.kKoreanEducationHanja) o.edu = 1;
  if (!o.en.length && u.kDefinition) o.en = [u.kDefinition];
  if (!o.en.length) delete o.en;
  if (o.r.some(r => r[1])) n.有训++; if (!o.py.length) n.无拼音++;
  out.push(o);
}
fs.writeFileSync(path.join(dest, 'hanja.jsonl'), out.sort((a, b) => a.c.codePointAt() - b.c.codePointAt()).map(o => JSON.stringify(o).replace(/"\^/g, '"')).join('\n') + '\n');
const rows = [];
for (const [k, l] of groups) if (l.length > 1) rows.push([k, l.filter(x => krOf.has(x)).join(''), l.filter(x => x !== k && !krOf.has(x)).join(''), k, l.join('')]);
rows.sort((a, b) => a[0].codePointAt() - b[0].codePointAt());
fs.writeFileSync(path.join(dest, 'variants.tsv'), '# 归一化键（简体）\t韩国字形\t繁体\t简体\t同类全部字（查询和词头都换成归一化键再比较）\n' + rows.map(r => r.join('\t')).join('\n') + '\n');
if (process.env.DEBUG) console.log([...used].filter(c => !H.get(c)?.r.length).slice(0, 200).join(''));
const miss = [...used].filter(c => !U[fold(c)]?.kTGH);
console.log({ 汉字: out.length, ...n, 对照类: rows.length, 用到的字: used.size, 用到而没有音: [...used].filter(c => !H.get(c)?.r.length).length, 不通规范字: miss.length, 大类: rows.filter(r => [...r[4]].length > 5).map(r => r[4]).join(' ') });
