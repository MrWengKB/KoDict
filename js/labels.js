/* 词性、等级、标签的名称。界面用韩语；中文、英文释义里的词性和标签用各自的语言，原样显示 */
'use strict';
const Labels = (() => {
  const pick = map => x => map[x] || x;
  return {
    pos: pick({ noun: '명사', 'noun-dep': '의존 명사', pron: '대명사', num: '수사', verb: '동사', 'aux-v': '보조 동사', adj: '형용사', 'aux-adj': '보조 형용사', adv: '부사', det: '관형사', intj: '감탄사', particle: '조사', affix: '접사', ending: '어미', grammar: '문법 표현', phrase: '구', idiom: '관용구', proverb: '속담', contr: '준말' }),
    level: pick({ 초급: '초급 ★★★', 중급: '중급 ★★', 고급: '고급 ★' }),
    origin: pick({ hanja: '한자어', loan: '외래어', mixed: '혼종어', native: '고유어' }),
    // js/forms.js 的说明
    form: pick({ 'past tense of': '과거형', 'past participle of': '과거 분사', 'past tense and past participle of': '과거형·과거 분사', 'plural of': '복수형', 'present tense of': '3인칭 단수 현재형', '-ing form of': '-ing형', 'comparative of': '비교급', 'superlative of': '최상급', 'negative form of': '부정형', 'possessive of': '소유격' }),
  };
})();
