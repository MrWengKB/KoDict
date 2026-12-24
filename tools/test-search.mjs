// 检索自测：node tools/test-search.mjs（先运行 publish.mjs）
import fs from 'node:fs';
import path from 'node:path';
import Search from '../js/search.js';
import Deinflect from '../js/deinflect.js';

const D = path.join(import.meta.dirname, '../data'), read = f => fs.readFileSync(path.join(D, f), 'utf8');
const time = (n, f) => { const t = performance.now(), r = f(); console.log(`${(performance.now() - t).toFixed(1).padStart(7)} ms  ${n}`); return r; };
const han = JSON.parse(read('han.json')), text = read('words.txt'), fold = Search.folder(han.fold);
const W = time('建立索引', () => Search.index(text, fold));
const zh = JSON.parse(read('zh-ko.json')), en = JSON.parse(read('en-ko.json'));
const ks = l => [...new Set([...l].map(i => W.parts(i).k))];
const best = m => [...m].sort((a, b) => W.rank[b[0]] - W.rank[a[0]]).map(x => x[0]);
let bad = 0;
const want = (name, list, ...words) => { const miss = words.filter(w => !list.includes(w)); if (miss.length) { bad++; console.log('✗', name, '缺', miss.join(' '), '｜得到', list.slice(0, 10).join(' ')); } else console.log('✓', name, list.slice(0, 8).join(' ')); };

want('학교', ks(best(W.exact(fold('학교')))), '학교');
for (const h of ['學校', '学校', '敎室', '教室', '教师', '發展', '发展', '学生', '眞理', '真理', '韓國', '韩国']) want(h, ks(best(W.exact(fold(h)))), { 學校: '학교', 学校: '학교', 敎室: '교실', 教室: '교실', 教师: '교사', 發展: '발전', 发展: '발전', 学生: '학생', 眞理: '진리', 真理: '진리', 韓國: '한국', 韩国: '한국' }[h]);
for (const [z, ...k] of [['学校', '학교'], ['吃', '먹다'], ['喜欢', '좋아하다'], ['漂亮', '예쁘다'], ['電腦', '컴퓨터'], ['朋友', '친구']]) want('中→韩 ' + z, ks(zh[fold(z)]?.[0] || []), ...k);
const cho = time('初声 ㅎㄱ（含建表）', () => W.initials('ㅎㄱ')); time('初声 ㅎㄱ', () => W.initials('ㅎㄱ'));
want('ㅎㄱ', ks(cho.same).slice(0, 12), '학교', '한국');
const r = time('罗马字 hakgyo（含建表）', () => W.romaji('hakgyo')); want('hakgyo', ks(r), '학교');
for (const [q, k] of [['gimchi', '김치'], ['kimchi', '김치'], ['hangul', '한글'], ['saranghada', '사랑하다'], ['annyeong', '안녕']]) want(q, ks(time(q, () => W.romaji(q))), k);
for (const [q, k] of [['먹었어요', '먹다'], ['학생들이', '학생'], ['예뻤습니다', '예쁘다'], ['공부했어요', '공부하다'], ['몰라요', '모르다']]) want(q, Deinflect.candidates(q).filter(c => W.has(fold(c.base))).map(c => c.base), k);
want('학?', ks(time('通配 학?', () => W.wild('학?'))), '학교', '학생');
want('*하다', ks(time('通配 *하다', () => W.wild('*하다'))).slice(0, 500), '말하다');
want('갑（打字中）', ks(time('打字 갑', () => W.typing('갑'))), '가방');
time('部分匹配 학', () => W.partial('학')); time('部分匹配 이', () => W.partial('이')); time('完全匹配', () => W.exact('학교'));
for (const [e, k] of [['school', '학교'], ['run', '달리다'], ['go', '가다'], ['cat', '고양이'], ['love', '사랑'], ['apple', '사과']]) { const x = en[e] || {}; want('英→韩 ' + e, ks([...(x.w || []).flatMap(w => w[3]).filter(Number.isInteger), ...(x.g || [])]), k); }
console.log(bad ? `${bad} 项不符` : '全部通过'); process.exit(bad ? 1 : 0);
