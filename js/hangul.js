/*
 * 韩文音节：拆成字母、取初声、转罗马字。网页和 Node 都能用，不依赖其他文件。
 */
(function (root) {
  'use strict';

  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
  const SPLIT = { ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ' };

  const is = c => c >= '가' && c <= '힣';
  /** 音节 → [初声, 中声, 终声]；不是音节时返回 null */
  function split(c) {
    const n = c.charCodeAt(0) - 0xac00;
    return n < 0 || n > 11171 || Number.isNaN(n) ? null : [CHO[n / 588 | 0], JUNG[(n / 28 | 0) % 21], JONG[n % 28]];
  }
  const join = (l, v, t = '') => String.fromCharCode(0xac00 + CHO.indexOf(l) * 588 + JUNG.indexOf(v) * 28 + JONG.indexOf(t));

  /** 初声串：학교 → ㅎㄱ。音节以外的字原样保留 */
  function choseong(s) {
    let o = '';
    for (let i = 0; i < s.length; i++) {
      const n = s.charCodeAt(i) - 0xac00;
      o += n >= 0 && n <= 11171 ? CHO[n / 588 | 0] : s[i];
    }
    return o;
  }
  /** 键盘上连打初声会合成 ㄳ、ㅄ 之类，拆开 */
  const spread = s => s.replace(/[ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ]/g, c => SPLIT[c]);
  const isCho = s => /^[ㄱ-ㅎ]+$/.test(s) && /^[ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ]+$/.test(spread(s));

  /**
   * 还没打完的字 → 正则片段。하 可以是 학、한……；갑 可以是 가방 打到一半；학ㄱ 可以是 학교。
   */
  function typing(s) {
    const esc = c => c.replace(/[\\^$.*+?()[\]{}|/-]/, '\\$&');
    const range = l => { const a = 0xac00 + CHO.indexOf(l) * 588; return `[${String.fromCharCode(a)}-${String.fromCharCode(a + 587)}]`; };
    const cs = [...spread(s)];
    const head = cs.slice(0, -1).map(c => (CHO.includes(c) ? range(c) : esc(c))).join('');
    const c = cs.at(-1), p = split(c);
    if (CHO.includes(c)) return head + range(c);
    if (!p) return head + esc(c);
    if (!p[2]) return `${head}[${c}-${String.fromCharCode(c.charCodeAt(0) + 27)}]`;
    const [keep, move] = SPLIT[p[2]] || ['', p[2]];
    return `${head}(?:${c}${CHO.includes(move) ? '|' + join(p[0], p[1], keep) + range(move) : ''})`;
  }

  /* ---------- 罗马字（国语罗马字表记法） ---------- */

  const L = { ㄱ: 'g', ㄲ: 'kk', ㄴ: 'n', ㄷ: 'd', ㄸ: 'tt', ㄹ: 'r', ㅁ: 'm', ㅂ: 'b', ㅃ: 'pp', ㅅ: 's', ㅆ: 'ss', ㅇ: '', ㅈ: 'j', ㅉ: 'jj', ㅊ: 'ch', ㅋ: 'k', ㅌ: 't', ㅍ: 'p', ㅎ: 'h' };
  const V = { ㅏ: 'a', ㅐ: 'ae', ㅑ: 'ya', ㅒ: 'yae', ㅓ: 'eo', ㅔ: 'e', ㅕ: 'yeo', ㅖ: 'ye', ㅗ: 'o', ㅘ: 'wa', ㅙ: 'wae', ㅚ: 'oe', ㅛ: 'yo', ㅜ: 'u', ㅝ: 'wo', ㅞ: 'we', ㅟ: 'wi', ㅠ: 'yu', ㅡ: 'eu', ㅢ: 'ui', ㅣ: 'i' };
  // 终声单独发音时归并成七个
  const T = { '': '', ㄱ: 'k', ㄲ: 'k', ㅋ: 'k', ㄳ: 'k', ㄺ: 'k', ㄴ: 'n', ㄵ: 'n', ㄶ: 'n', ㄷ: 't', ㅌ: 't', ㅅ: 't', ㅆ: 't', ㅈ: 't', ㅊ: 't', ㅎ: 't', ㄹ: 'l', ㄼ: 'l', ㄽ: 'l', ㄾ: 'l', ㅀ: 'l', ㅁ: 'm', ㄻ: 'm', ㅂ: 'p', ㅍ: 'p', ㅄ: 'p', ㄿ: 'p', ㅇ: 'ng' };
  const NASAL = { k: 'ng', t: 'n', p: 'm' };

  /** 학교 → hakgyo。plain 为 true 时不管连音变化，逐字转写 */
  function romanize(s, plain = false) {
    let out = '';
    const cs = [...s].map(c => split(c) || c);
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (typeof c === 'string') { out += c; continue; }
      const next = Array.isArray(cs[i + 1]) ? cs[i + 1] : null;
      let [l, v, t] = c;
      out += (c.first ?? L[l]) + V[v];
      if (!t) continue;
      if (plain || !next) { out += T[t]; continue; }
      const n = next[0];
      if (n === 'ㅇ') { // 连音
        if (t === 'ㅇ') { out += 'ng'; continue; }
        const [a, b] = t === 'ㄲ' || t === 'ㅆ' ? ['', t] : SPLIT[t] || ['', t];
        if (b === 'ㅎ') { if (a) next.first = a === 'ㄹ' ? 'r' : 'n'; continue; }
        out += a ? T[a] : '';
        next.first = b === 'ㄷ' && next[1] === 'ㅣ' ? 'j' : b === 'ㅌ' && next[1] === 'ㅣ' ? 'ch' : L[b];
        continue;
      }
      let e = T[t], f = L[n];
      const h = t === 'ㅎ' || t === 'ㄶ' || t === 'ㅀ';
      if (h && 'ㄱㄷㅈ'.includes(n)) { e = t === 'ㅎ' ? '' : e; f = { ㄱ: 'k', ㄷ: 't', ㅈ: 'ch' }[n]; }
      else if (h && n === 'ㅅ') { e = t === 'ㅎ' ? '' : e; f = 'ss'; }
      else if (n === 'ㄴ' || n === 'ㅁ') { if (e === 'l' && n === 'ㄴ') f = 'l'; else e = NASAL[e] || e; }
      else if (n === 'ㄹ') {
        if (e === 'l' || e === 'n') { e = 'l'; f = 'l'; } else { e = NASAL[e] || e; f = 'n'; }
      }
      out += e; next.first = f;
    }
    return out;
  }
  /** 宽松的比较键：不分松紧音和写法，kimchi、gimchi 相同，hangul、hangeul 相同 */
  const loose = s => s.toLowerCase().normalize('NFD').replace(/o\u0306/g, 'eo').replace(/u\u0306/g, 'eu').replace(/[^a-z]/g, '')
    .replace(/kh|kk|gg|[gq]/g, 'k').replace(/k+/g, 'k').replace(/ch|jj|tch/g, 'j').replace(/th|tt|dd|d/g, 't').replace(/t+/g, 't').replace(/ph|pp|bb|[bf]/g, 'p').replace(/p+/g, 'p')
    .replace(/sh|ss/g, 's').replace(/l/g, 'r').replace(/r+/g, 'r').replace(/oo|eu/g, 'u').replace(/ee/g, 'i').replace(/([nm])\1/g, '$1');

  const api = { CHO, JUNG, JONG, is, split, join, choseong, spread, isCho, typing, romanize, loose };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Hangul = api;
})(typeof self !== 'undefined' ? self : this);
