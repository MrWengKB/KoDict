/*
 * 词头检索：不涉及页面，网页和 Node 都能用。
 * 归一化规则与 tools/norm.mjs 相同，改一处要改两处。
 */
(function (root) {
  'use strict';
  const H = typeof module !== 'undefined' && module.exports ? require('./hangul.js') : root.Hangul;

  /** groups：data/han.json 的 fold，每组异体字的第一个字是归一化键 */
  function folder(groups) {
    const key = new Map();
    for (const g of groups) { const [k, ...rest] = g; for (const c of rest) key.set(c, k); }
    const fold = s => {
      let o = '';
      for (const c of s.normalize('NFC').replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).toLowerCase().replace(/[\s\-‐–·ㆍ^]/g, '')) o += key.get(c) ?? c;
      return o;
    };
    fold.key = key;
    return fold;
  }
  const enKey = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^(?:to be|to|an?|the) (?=.)/, '');

  // 全部写法连成一个长字符串来查。每个写法前面有一个标记：词头、汉字、其他写法；行尾是 END
  const HEAD = 1, HANJA = 2, OTHER = 3, END = 10;

  /** text：data/words.txt */
  function index(text, fold) {
    const lines = text.split('\n'), count = lines.length;
    const start = new Uint32Array(count + 1), rank = new Uint8Array(count);
    const out = [];
    let at = 0;
    for (let i = 0; i < count; i++) {
      const [k, h = '', n = '0', more = ''] = lines[i].split('\t');
      let s = '\x01' + fold(k);
      if (h) s += '\x02' + fold(h);
      if (more) for (const x of more.split('；')) s += '\x03' + fold(x);
      s += '\n';
      out.push(s); start[i] = at; at += s.length; rank[i] = +n;
    }
    start[count] = at;
    const blob = out.join('');

    const SIZE = 1 << 19, table = new Uint32Array(SIZE); // 写法 → 位置，开放寻址
    const hash = (s, from, to) => { let h = 0; for (let i = from; i < to; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) + i - from | 0; return (h ^ h >>> 15) & SIZE - 1; };
    for (let p = 0; p < blob.length;) {
      let e = p + 1;
      while (blob.charCodeAt(e) > 31) e++;
      if (blob.charCodeAt(p) !== END) { let h = hash(blob, p + 1, e); while (table[h]) h = h + 1 & SIZE - 1; table[h] = p + 1; }
      p = e;
    }

    const lineOf = p => { let lo = 0, hi = count - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; if (start[m] <= p) lo = m; else hi = m - 1; } return lo; };
    const end = p => { while (blob.charCodeAt(p) > 31) p++; return p; };
    const parts = i => { const [k, h = '', , more = ''] = lines[i].split('\t'); return { k, h, more: more ? more.split('；') : [] }; };

    /** 写法完全相同的词条：行号 → 标记（HEAD、HANJA、OTHER 中最前的）。q 已归一化 */
    function exact(q) {
      const hits = new Map();
      if (!q) return hits;
      for (let h = hash(q, 0, q.length); table[h]; h = h + 1 & SIZE - 1) {
        const p = table[h];
        if (!blob.startsWith(q, p) || blob.charCodeAt(p + q.length) > 31) continue;
        const i = lineOf(p), m = blob.charCodeAt(p - 1);
        if (!(hits.get(i) <= m)) hits.set(i, m);
      }
      return hits;
    }
    // 分数：常用程度减去多出来的长度。先按等级、词频，再按长短
    const list = (m, not = []) => [...m].filter(x => !not.some(s => s.has(x[0]))).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(x => x[0]);
    /** 开头是 q 的和其他位置含有 q 的词条，不含写法完全相同的 */
    function partial(q) {
      const pre = new Map(), mid = new Map(), same = new Set();
      for (let p = blob.indexOf(q); p >= 0; p = blob.indexOf(q, p + 1)) {
        const i = lineOf(p), first = blob.charCodeAt(p - 1) < 32, e = end(p + q.length);
        if (first && e === p + q.length) { same.add(i); continue; }
        const score = rank[i] - (e - p - q.length) * 3 - (first ? 0 : 6), m = first ? pre : mid;
        if (!(m.get(i) >= score)) m.set(i, score);
      }
      return { pre: list(pre, [same]), mid: list(mid, [same, pre]) };
    }
    /** 正则从写法开头匹配；whole 为 true 时要到结尾 */
    function match(body, whole, max = 500) {
      const re = new RegExp(`(?<=[\\x01-\\x03])${body}${whole ? '(?=[\\x00-\\x1f])' : ''}`, 'gu'), hits = new Map();
      for (const m of blob.matchAll(re)) {
        const i = lineOf(m.index), score = rank[i] - (end(m.index + m[0].length) - m.index) * 2;
        if (!(hits.get(i) >= score)) hits.set(i, score);
      }
      return list(hits).slice(0, max);
    }
    /** ? 代替一个字，* 代替几个字；初声代替这个初声的任何字 */
    function wild(q, max) {
      const any = '[^\\x00-\\x1f]';
      return match([...q].map(c => (c === '?' ? any : c === '*' ? any + '*' : H.CHO.includes(c) ? H.typing(c) : c.replace(/[\\^$.*+?()[\]{}|\/-]/, '\\$&'))).join(''), true, max);
    }
    /** 正在输入、最后一个字可能没打完：갑 → 가방 */
    const typing = (q, max = 50) => match(H.typing(q), false, max);

    /* 初声：第一次用到时把所有词头换成初声串 */
    let cho = null, choAt = null;
    function initials(q) {
      if (!cho) {
        const l = []; let p = 0; choAt = new Uint32Array(count);
        for (let i = 0; i < count; i++) { const s = '\n' + H.choseong(blob.slice(start[i] + 1, end(start[i] + 1))); choAt[i] = p; p += s.length; l.push(s); }
        cho = l.join('') + '\n';
      }
      const same = new Map(), pre = new Map(), mid = new Map();
      for (let p = cho.indexOf(q); p >= 0; p = cho.indexOf(q, p + 1)) {
        let lo = 0, hi = count - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; if (choAt[m] <= p) lo = m; else hi = m - 1; }
        const first = p === choAt[lo] + 1, extra = (lo + 1 < count ? choAt[lo + 1] : cho.length - 1) - choAt[lo] - 1 - q.length;
        const m = first ? extra ? pre : same : mid, score = rank[lo] - extra * 3;
        if (!(m.get(lo) >= score)) m.set(lo, score);
      }
      return { same: list(same), pre: list(pre, [same]), mid: list(mid, [same, pre]) };
    }

    /* 罗马字：第一次用到时算出全部词头的比较键 */
    let roman = null;
    function buildRoman() {
      roman = new Map();
      const add = (k, i, sure) => { const l = roman.get(k); if (!l) roman.set(k, [[i, sure]]); else if (l.at(-1)[0] !== i) l.push([i, sure]); };
      for (let i = 0; i < count; i++) {
        const k = blob.slice(start[i] + 1, end(start[i] + 1));
        if (k.length > 14 || !/^[가-힣]+$/.test(k)) continue;
        const a = H.loose(H.romanize(k)), b = H.loose(H.romanize(k, true));
        add(a, i, 1); if (b !== a) add(b, i, 0);
      }
    }
    /** hakgyo → 학교。写法与标准罗马字完全一致的在前 */
    function romaji(q) {
      if (!/[a-z]/i.test(q)) return [];
      if (!roman) buildRoman();
      const s = q.toLowerCase().normalize('NFD').replace(/o\u0306/g, 'eo').replace(/u\u0306/g, 'eu').replace(/[^a-z]/g, '');
      const near = i => { const k = blob.slice(start[i] + 1, end(start[i] + 1)); return H.romanize(k) === s || H.romanize(k, true) === s ? 200 : 0; };
      return (roman.get(H.loose(s)) || []).map(([i, sure]) => [near(i) + sure * 5 + rank[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[1]);
    }
    const romanizes = (q, i) => { const s = q.toLowerCase().replace(/[^a-z]/g, ''), k = parts(i).k.replace(/[\s-]/g, ''); return H.romanize(k) === s || H.romanize(k, true) === s; };

    return { count, rank, parts, exact, partial, wild, typing, initials, romaji, romanizes, has: q => exact(q).size > 0 };
  }

  const api = { folder, enKey, index, HEAD, HANJA, OTHER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Search = api;
})(typeof self !== 'undefined' ? self : this);
