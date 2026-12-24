// 核对词形还原：node tools/test-deinflect.mjs [KRDict活用形.tsv]
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { candidates } = createRequire(import.meta.url)('../js/deinflect.js');
const CASES = `먹었어요 먹다|먹습니다 먹다|먹을까요 먹다|먹고싶어요 먹다|먹지않았어요 먹다|먹어보세요 먹다|드셨어요 드시다|가셨습니다 가다|갔다 가다|갈게요 가다|갑시다 가다|올거예요 오다|와서 오다|봤어요 보다|마셨다 마시다|했습니다 하다|공부하는 공부하다|공부했어요 공부하다|됐어요 되다|배웠어요 배우다|써요 쓰다|커서 크다|예뻐요 예쁘다|바빴어요 바쁘다
들었어요 듣다|들으면 듣다|걸어서 걷다|물어보다 묻다|지었다 짓다|나아요 낫다|도와주세요 돕다|추워요 춥다|추운 춥다|아름다운 아름답다|고마워요 고맙다|몰라요 모르다|빨리요 빨리|불러서 부르다|이르러 이르다|파란 파랗다|하얘요 하얗다|그런 그렇다|어때요 어떻다|만드는 만들다|만드세요 만들다|만들면 만들다|아는 알다|아니까 알다|사세요 살다|긴 길다|삶은 삶다|만듦 만들다
없어서 없다|있습니다 있다|있었던 있다|계십니다 계시다|읽을수있다 읽다|갈수없어요 가다|가야해요 가다|해야지 하다|하려고 하다|하지마세요 하다|읽히지않는 읽히다|놓쳐버렸다 놓치다|좋겠다 좋다|좋아졌어요 좋다|슬퍼하는 슬프다|앉으십시오 앉다|퍼서 푸다|재밌어요 재밌다|어려울텐데 어렵다
학생들이 학생|학교에서는 학교|학교에 학교|집으로 집|서울로 서울|친구와 친구|친구한테서 친구|책을 책|나는 나|내가 나|한국인입니다 한국인|학생이에요 학생|친구예요 친구|친구였어요 친구|학생이었다 학생|의사이고 의사|이것은 이것|이건 이것|사람들에게도 사람|물밖에 물|어제부터 어제|여기까지는 여기|선생님께서 선생님|오늘은 오늘`.split(/[|\n]/).map(x => x.split(' '));
const test = (q, want) => candidates(q.replace(/[\s-]/g, '')).some(c => c.base === want);
let bad = 0;
for (const [q, want] of CASES) if (!test(q, want)) { bad++; console.log('没有还原：', q, '→', want); }
console.log(bad ? `${bad} 个有误` : `${CASES.length} 个全部正确`);
if (process.argv[2]) {
  const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.split('\t')).filter(r => /다$/.test(r[1]));
  const miss = rows.filter(([q, k]) => !test(q, k.replace(/[\s-]/g, '')) && q !== k);
  console.log(`KRDict 活用形 ${rows.length} 个，没有还原 ${miss.length} 个（${(miss.length / rows.length * 100).toFixed(2)}%）`, miss.filter((_, i) => i % Math.ceil(miss.length / 40) === 0).map(x => x.join('→')).join(' '));
}
process.exitCode = bad ? 1 : 0;
