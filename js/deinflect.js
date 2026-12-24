/*
 * 韩语词尾、助词还原：먹었어요 → 먹다，학생들이 → 학생。规则自行编写，不依赖词典和其他库（只用 hangul.js 拆音节）。
 * candidates(词) 给出所有可能的原形，调用的一方要用词典核对原形是否存在、词性是否相符（fits）。
 * 输入里的空格要先去掉。改完运行 node tools/test-deinflect.mjs
 */
(function (root) {
  'use strict';
  const H = typeof module !== 'undefined' && module.exports ? require('./hangul.js') : root.Hangul;
  const { split, join } = H;

  const last = s => split(s.at(-1) || '');
  /** 换掉最后一个音节的中声、终声 */
  const alter = (s, v, t) => { const p = last(s); return s.slice(0, -1) + join(p[0], v ?? p[1], t ?? p[2]); };
  const batchim = s => last(s)?.[2] || '';

  const table = s => s.trim().split(/\s*\n\s*/).flatMap(l => { const [name, list] = l.split('='); return list.trim().split(/\s+/).map(e => [e, name.trim()]); });

  // 直接接在词干后面
  const DIRECT = table(`
    평서형 = 다 는다 네 네요 는군 는군요 군 군요 구나 는구나 구먼 거든 거든요 지 지요 죠 잖아 잖아요 소 더라 더라고 더라고요 더군요 더군 던데요 는걸 는걸요 는데요 고요 다고요 는다고요 답니다 는답니다 단다 는단다 노라
    존댓말 = 습니다 습니까 습디다
    의문형 = 니 냐 느냐 나 나요 는가 는가요 는지요 던가 던가요
    청유형 = 자 자고 세 자꾸나
    명령형 = 거라 너라
    연결형 = 고 고서 고는 고도 고자 곤 게 게끔 거나 거니와 기에 길래 느라 느라고 는데 는데도 는지 는지도 던데 더니 더라도 도록 든 든지 던지 다가 다가도 다가는 다고 는다고 다면 는다면 다면서 는다면서 다니 는다니 자마자 자니 자면 지 지만 지마는 지는 지도 지를 질 진 되 듯 듯이 다시피 건 건만 건대
    관형사형 = 는 던 다는 는다는 자는 냐는 느냐는
    명사형 = 기 기가 기를 기는 긴 기도 기만 기로 기에는 기까지 기부터 기보다 기의 기란`);
  // 接在 (으) 后面。开头是字母的，要合到前一个音节的终声里
  const WITH_EU = table(`
    평서형 = ㄴ다 ㄴ단다 ㄴ답니다 ㄴ걸 ㄴ걸요 ㄴ데요 ㄹ게 ㄹ게요 ㄹ걸 ㄹ걸요 ㄹ래 ㄹ래요 마 리라 오 ㄴ다고요
    존댓말 = ㅂ니다 ㅂ니까 ㅂ디다
    의문형 = 니 냐 ㄴ가 ㄴ가요 ㄹ까 ㄹ까요 ㄴ지요 ㄹ래 랴
    명령형 = 라 세요 셔요 십시오 시오 시지요 시죠 라고 라는 소서 렴 려무나 라면서
    청유형 = ㅂ시다 ㅂ시다고 시지요
    연결형 = 면 면서 면서도 면은 며 니 니까 니까요 려고 려면 려다 려다가 러 므로 나 나마 되 ㄴ데 ㄴ데도 ㄴ지 ㄴ지도 ㄴ들 ㄴ다고 ㄴ다면 ㄴ다면서 ㄴ다니 ㄹ수록 ㄹ지 ㄹ지도 ㄹ지라도 ㄹ텐데 ㄹ텐데요 ㄹ뿐 ㄹ때 ㄹ까봐 ㄴ채 ㄴ채로 ㄴ후 ㄴ후에 ㄴ뒤 ㄴ뒤에 ㄹ만큼 ㄴ만큼 ㄴ대로
    관형사형 = ㄴ ㄹ 려는 ㄴ다는 라는
    추측 = ㄹ거야 ㄹ거예요 ㄹ거에요 ㄹ것이다 ㄹ것입니다 ㄹ겁니다 ㄹ것이에요 ㄹ것 ㄹ거 ㄹ것같다 ㄹ것같아 ㄹ것같아요 ㄹ것같습니다 ㄴ것같다 ㄴ것같아 ㄴ것같아요 ㄴ것같습니다 ㄹ테니 ㄹ테니까
    명사형 = ㅁ ㅁ은 ㅁ을 ㅁ이 ㅁ에 ㅁ으로 ㅁ으로써 ㅁ에도 ㅁ과`);
  // 接在 아/어 形后面
  const AFTER_A = table(`
    해체 = +
    해요체 = 요
    연결형 = 서 서요 서는 서도 선 도 도요 다 다가 야 야만 야지 야지요 야죠
    명령형 = 라 라고 라요 라는`).map(([e, n]) => [e === "+" ? "" : e, n]);

  // 词干末尾的补助成分：接法 C 直接、U 接 (으)、A 接 아/어
  const AUX = [['겠', 'C', '추측·의지'], ['시', 'U', '높임'], ['고있', 'C', '진행'], ['고계시', 'C', '진행·높임'], ['고싶', 'C', '희망'], ['고싶어하', 'C', '희망'], ['고나', 'C', '완료'], ['고말', 'C', '완료'],
    ['지않', 'C', '부정'], ['지못하', 'C', '부정'], ['지말', 'C', '금지'], ['지아니하', 'C', '부정'], ['게되', 'C', '변화'], ['게하', 'C', '사동'], ['게만들', 'C', '사동'], ['기시작하', 'C', '시작'], ['기로하', 'C', '결정'], ['기도하', 'C', '강조'],
    ['는것같', 'C', '추측'], ['나보', 'C', '추측'], ['는가보', 'C', '추측'], ['ㄴ것같', 'U', '추측'], ['ㄹ것같', 'U', '추측'], ['ㄴ가보', 'U', '추측'], ['ㄹ수있', 'U', '가능'], ['ㄹ수없', 'U', '불가능'], ['ㄹ줄알', 'U', '능력'], ['ㄹ줄모르', 'U', '능력'],
    ['ㄴ적있', 'U', '경험'], ['ㄴ적이있', 'U', '경험'], ['ㄴ적없', 'U', '경험'], ['ㄴ적이없', 'U', '경험'], ['려고하', 'U', '의도'], ['려하', 'U', '의도'], ['면되', 'U', '허용'], ['면안되', 'U', '금지'], ['ㄹ만하', 'U', '가치'], ['ㄹ뻔하', 'U', '직전'],
    ['있', 'A', '상태'], ['계시', 'A', '상태·높임'], ['주', 'A', '도움'], ['드리', 'A', '도움·높임'], ['보', 'A', '시도'], ['버리', 'A', '완료'], ['놓', 'A', '완료'], ['두', 'A', '완료'], ['내', 'A', '완료'], ['지', 'A', '변화·피동'], ['대', 'A', '반복'], ['오', 'A', '진행'], ['가', 'A', '진행'],
    ['야하', 'A', '의무'], ['야되', 'A', '의무'], ['야겠', 'A', '의무'], ['도되', 'A', '허용'], ['하', 'A', '감정 표현']];

  /** 接 (으) 的形式 → 词干。f 是去掉词尾以后剩下的部分；soft 表示词尾以 ㄴ、ㅂ、ㅅ、오、ㄹ 开头，ㄹ 会脱落 */
  function fromEu(f, soft) {
    const p = last(f), out = [];
    if (!p) return out;
    const s = f.slice(0, -1);
    if (!p[2]) {
      if (f.at(-1) === '으' && s) {
        const t = batchim(s);
        if (t && t !== 'ㄹ') out.push(s);
        if (t === 'ㄹ') out.push(alter(s, null, 'ㄷ'));      // 걸으 → 걷
        if (last(s) && !t) out.push(alter(s, null, 'ㅅ'));    // 지으 → 짓
      }
      if (f.at(-1) === '우' && s && last(s) && !batchim(s)) out.push(alter(s, null, 'ㅂ')); // 도우 → 돕
      out.push(f);
      if (soft) out.push(alter(f, null, 'ㄹ'));               // 아(는) → 알
      out.push(alter(f, null, 'ㅎ'));                         // 그러 → 그렇
    } else if (p[2] === 'ㄹ' && !soft) out.push(f);           // 만들(면)
    return out;
  }
  /** 아/어 形 → 词干 */
  function fromA(f) {
    const p = last(f), out = [];
    if (!p || p[2]) return out;
    const [l, v] = p, s = f.slice(0, -1), t = batchim(s), c = f.at(-1);
    const add = (nv, nt = '') => out.push(alter(f, nv, nt));
    if ((c === '아' || c === '어') && s) {
      out.push(s);
      if (t === 'ㄹ') out.push(alter(s, null, 'ㄷ'));
      if (last(s) && !t) out.push(alter(s, null, 'ㅅ'));
      if (c === '아' && last(s) && !t && /[ㅏㅓ]/.test(last(s)[1])) out.push(alter(s, null, 'ㅎ'));
    }
    if (c === '여' && s.endsWith('하')) out.push(s);
    if ((c === '와' || c === '워') && s && last(s) && !t) out.push(alter(s, null, 'ㅂ'));
    if ((c === '라' || c === '러') && t === 'ㄹ') out.push(alter(s, null, '') + '르');
    if (c === '러' && s.endsWith('르')) out.push(s);
    if (c === '해') out.push(s + '하');
    if (c === '퍼') out.push(s + '푸');
    if (c === '놔') out.push(s + '놓');
    if ('ㅏㅓㅐㅔㅕ'.includes(v)) out.push(f);
    if (v === 'ㅏ' || v === 'ㅓ') add('ㅡ');
    if (v === 'ㅕ') add('ㅣ');
    if (v === 'ㅘ') add('ㅗ');
    if (v === 'ㅝ') add('ㅜ');
    if (v === 'ㅙ') add('ㅚ');
    if (v === 'ㅐ') { add('ㅏ', 'ㅎ'); add('ㅓ', 'ㅎ'); }
    if (v === 'ㅔ') { add('ㅓ', 'ㅎ'); }
    if (v === 'ㅒ') { add('ㅑ', 'ㅎ'); }
    if (v === 'ㅖ') { add('ㅕ', 'ㅎ'); out.push(f); }
    return out;
  }
  /** 去掉词尾 e，返回前面剩下的部分；e 以字母开头时从终声里取出 */
  function cut(q, e) {
    if (!/^[ㄱ-ㅎ]/.test(e)) return q.endsWith(e) && q.length > e.length ? q.slice(0, q.length - e.length) : null;
    const tail = e.slice(1);
    if (!q.endsWith(tail)) return null;
    const f = q.slice(0, q.length - tail.length), t = f && batchim(f);
    if (t === e[0]) return alter(f, null, '');
    if (e[0] === 'ㅁ' && t === 'ㄻ') return alter(f, null, 'ㄹ'); // 만듦
    return null;
  }
  const SOFT = /^[ㄴㄹㅂ느는나냐니네시세셔십소오]/;
  const stems = (q, e, how) => {
    const f = cut(q, e);
    if (f === null || !f) return [];
    if (how === 'U') return fromEu(f, SOFT.test(e));
    if (how === 'A') return fromA(f);
    return !batchim(f) && last(f) && SOFT.test(e) ? [f, alter(f, null, 'ㄹ')] : [f];
  };

  /* ---------- 助词 ---------- */

  // 前面必须有收音（1）、必须没有（0）、都可以（空）
  const JOSA = [...'이 은 을 과 아 으로 이랑 이나 이나마 이라도 이라면 이란 이든 이든지 이야 이여 이며 으로서 으로써 으로부터 으로는 으로도 으로만 이라고 이라는 이라서'.split(' ').map(x => [x, 1]),
    ...'가 는 를 와 야 로 랑 나 나마 라도 라면 란 든 든지 여 며 로서 로써 로부터 로는 로도 로만 라고 라는 라서'.split(' ').map(x => [x, 0]),
    ...'의 에 에서 에게 에게서 께 께서 한테 한테서 도 만 부터 까지 까지도 처럼 같이 보다 마다 밖에 조차 마저 대로 만큼 하고 커녕 에는 에도 에만 에서는 에서도 에서의 에서부터 에게는 에게도 께서는 와의 과의 와는 과는 와도 과도 만은 만이 만을 만의 부터는 까지는 까지의 으로의 로의 에의 치고 말고 뿐 뿐만 뿐이다 들 씩 쯤 요'.split(' ').map(x => [x, null])];
  // 体言 + 이다。以“이”开头的变化由动词规则得到词干“이”，这里只列元音后省略“이”的
  const COPULA = '예요 에요 여요 였다 였어 였어요 였습니다 였던 였고 였는데 였지만 였으면 다 고 지만 죠 지요 라서 라면 니까 군요 네요 거든요'.split(' ');
  const SHORT = { 난: '나', 날: '나', 내: '나', 내가: '나', 나의: '나', 넌: '너', 널: '너', 네가: '너', 전: '저', 절: '저', 제: '저', 제가: '저', 누가: '누구', 누군: '누구', 뭘: '뭐', 뭔: '뭐', 건: '것', 걸: '것', 게: '것', 이건: '이것', 이걸: '이것', 이게: '이것', 그건: '그것', 그걸: '그것', 그게: '그것', 저건: '저것', 저걸: '저것', 저게: '저것', 여긴: '여기', 거긴: '거기', 저긴: '저기', 우린: '우리', 우릴: '우리' };

  function candidates(q) {
    const out = [], seen = new Set();
    const put = (base, type, steps) => {
      const id = type + base;
      if (base && base !== q && !seen.has(id)) { seen.add(id); out.push({ base, type, steps }); }
    };
    if (!/[가-힣]$/.test(q)) return out;
    if (Object.hasOwn(SHORT, q)) put(SHORT[q], 'n', ['준말']);

    // 词干继续往里拆：时制、敬语、补助用言
    const visited = new Set();
    function inner(s, steps, depth) {
      const id = s + '|' + depth;
      if (!s || visited.has(id) || !last(s)) return;
      visited.add(id);
      put(s + '다', 'v', steps);
      if (s.length > 1 && s.endsWith('이')) noun(s.slice(0, -1), ['이다', ...steps]);
      if (s.length > 2) for (const x of ['하', '되', '시키']) if (s.endsWith(x)) put(s.slice(0, -x.length), 'h', [x + '다', ...steps]);
      if (depth > 4) return;
      if (batchim(s) === 'ㅆ') {
        const f = alter(s, null, '');
        for (const x of fromA(f)) inner(x, ['과거', ...steps], depth + 1);
        if (f.endsWith('여') && f.length > 1) noun(f.slice(0, -1), ['이다', '과거', ...steps], 0);
      }
      for (const [e, how, name] of AUX) for (const x of stems(s, e, how)) inner(x, [name, ...steps], depth + 1);
    }
    function noun(s, steps, need = null, depth = 0) {
      if (!s || !/[가-힣A-Za-z0-9\u3400-\u9fff]$/.test(s)) return;
      const t = batchim(s);
      if (need !== null && last(s) && !!t !== !!need) return;
      put(s, 'n', steps);
      if (depth > 2) return;
      for (const [e, want] of JOSA) if (s.endsWith(e) && s.length > e.length) {
        const r = s.slice(0, -e.length), b = batchim(r);
        if (want === 1 && last(r) && (!b || b === 'ㄹ' && e.startsWith('으'))) continue;
        if (want === 0 && b && !(b === 'ㄹ' && e.startsWith('로'))) continue;
        noun(r, [e === '들' ? '복수' : `조사 ‘${e}’`, ...steps], null, depth + 1);
      }
    }
    noun(q, []);
    for (const [list, how] of [[DIRECT, 'C'], [WITH_EU, 'U'], [AFTER_A, 'A']]) {
      for (const [e, name] of list) for (const s of stems(q, e, how)) inner(s, [name], 0);
    }
    for (const e of COPULA) if (q.endsWith(e) && q.length > e.length) noun(q.slice(0, -e.length), ['이다'], 0);
    return out;
  }

  /** 词性（主数据的 pos）是否相符 */
  const PRED = new Set(['verb', 'adj', 'aux-v', 'aux-adj', 'expr', 'idiom', 'proverb']);
  const fits = (type, pos) => (!pos?.length ? type !== 'v' : pos.some(p => (type === 'v' ? PRED.has(p) : type === 'h' ? /^(noun|adv|root)$/.test(p) : !PRED.has(p) && !/^(ending|particle|affix|prefix|suffix)$/.test(p))));

  const api = { candidates, fits };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Deinflect = api;
})(typeof self !== 'undefined' ? self : this);
