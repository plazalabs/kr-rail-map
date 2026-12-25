/* v401 「그때 이 집」 카드 (js/home-pair.js · data/pair.json, 회장 결정 12-25) */
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = p => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n'), J = p => JSON.parse(rd(p));
const H = createRequire(import.meta.url)(join(ROOT, 'js/home-pair.js')), D = J('data/pair.json'), A = new Map(J('data/walk-apts.json').apts.map(a => [a[0], a])), M = H.create(D), P = rd('js/home-page.js'), nm = g => { const a = A.get(M.info(g).id); return a[3] + ' ' + a[1]; };
test('[v401] 짝 자료: 모든 번호가 우리 단지이고, 크기 3㎡·2016년 값 5% 안, 더 오른 쪽은 지금 더 비싸고 덜 오른 쪽은 더 싸다', () => {
  assert.ok(D.pairs.length > 1500 && D.pairs.length <= D.groups.length);
  D.groups.forEach(g => assert.ok(A.has(g[0]) && g[4] >= 3 && g[2] > 0 && g[3] > 0, String(g)));
  D.pairs.forEach((s, i) => { const o = D.groups[i]; assert.ok(s[0].length + s[1].length > 0 && s.every(L => L.length <= 3)); s.forEach((L, k) => L.forEach(j => { const q = D.groups[j]; assert.ok(q[0] !== o[0] && Math.abs(q[1] - o[1]) <= 3 && Math.abs(q[2] / o[2] - 1) <= 0.0527 && (k ? q[3] < o[3] : q[3] > o[3]), i + ' ' + j); }));
    if (o[4] >= D.few) s.forEach(L => { const few = L.map(j => D.groups[j][4] < D.few); assert.deepEqual(few, few.slice().sort(), '거래 5건 넘는 짝이 먼저'); }); });
});
test('[v401] 창동 쌍용: 처음 크기는 85㎡, 첫 짝은 마장동 현대와 신림동 관악산휴먼시아2단지 (회장이 준 그림 그대로)', () => {
  assert.deepEqual(M.sizes(1737).map(g => M.info(g).area), [60, 85]); const g = M.best(1737); assert.deepEqual(M.info(g), { id: 1737, area: 85, old: 43000, now: 101100, deals: 9, few: false });
  assert.deepEqual(M.pick(g, 0).map(nm), ['마장동 현대', '신림동 관악산휴먼시아2단지']); assert.deepEqual(M.pick(g, 0).map(x => H.won(M.info(x).now)), ['14억 4,500만', '7억 5,200만']); assert.equal(M.turns(g), 3); assert.deepEqual(M.pick(g, 3), M.pick(g, 0)); assert.notDeepEqual(M.pick(g, 1), M.pick(g, 0));
  assert.deepEqual(M.sizes(-1), []); assert.equal(M.best(-1), null);
});
test('[v401] 번호가 밀렸던 단지도 이름으로 맞췄다 (당산동·정릉동)', () => {
  const by = n => [...A.values()].find(a => a[1] === n)[0]; for (const n of ['당산삼성2차', '정릉힐스테이트3차', '래미안장안2차', '용마한신2']) assert.ok(M.sizes(by(n)).length || D.groups.some(g => g[0] === by(n)), n);
});
test('[v401] 값과 문장', () => {
  assert.deepEqual([43000, 40000, 9500, 101100].map(H.won), ['4억 3,000만', '4억', '9,500만', '10억 1,100만']);
  assert.equal(H.spread([101100, 144500, 75200]), '값이 같던 세 집이 지금은 두 배 가까이 벌어졌습니다.'); assert.equal(H.spread([100, 149]), '값이 같던 두 집이 지금은 1.4배로 벌어졌습니다.'); assert.equal(H.spread([100, 105]), '값이 같던 두 집은 지금도 값이 비슷합니다.'); assert.match(H.spread([100, 210]), /두 배 넘게/); assert.match(H.spread([100, 310]), /세 배 넘게/);
  assert.deepEqual([[67, 47], [35, 35], [30, 33], [null, 40], [null, null], [40, null]].map(x => H.minutes(...x)), [['67분 → 47분', '20분 빨라짐'], ['35분 그대로', ''], ['30분 → 33분', '3분 늦어짐'], ['길 없음 → 40분', ''], ['길 없음', ''], ['40분 → 길 없음', '']]);
});
test('[v401] 그때 갔다면: 지금 값의 차이만 말한다', () => {
  assert.equal(H.regret('마장동 현대', 144500, 101100).join(''), '그때 마장동 현대에 갔다면 지금 4억 3,400만 더'); assert.equal(H.regret('가', 75200, 101100).join(''), '그때 가에 갔다면 지금 2억 5,900만 덜');
  assert.deepEqual(M.sizes(3929), M.sizes(7)); assert.ok(M.sizes(7).length);   // 개포주공7단지는 우리 목록에 번호가 둘
});
test('[v401] 단지 집값: 2016년 한 해가 아니라 2006~2016년 평균, 예상 값과 차례, 번호 둘인 단지', () => {
  const V = createRequire(import.meta.url)(join(ROOT, 'js/home-price.js')), Q = V.create(J('data/apt-price.json')), b = Q.best(1737); assert.deepEqual([b.area, b.old, b.now, b.exp, b.rank, Q.kind(b.kind).length], [85, 403, 1011, 1067, 557, 915]); assert.equal(V.gapText(b), '예상보다 5.2% 쌈');
  assert.equal(b.year[10], 43); assert.deepEqual(Q.of(3929), Q.of(7)); assert.equal(Q.best(-1), null); for (let k = 1; k <= 6; k++) Q.kind(k).forEach((o, i) => { assert.equal(o.rank, i + 1); assert.ok(o.id == null ? o.name : A.has(o.id)); });
  // 두 자료의 요즘 평균은 같은 값이다 (단지를 잘못 붙였으면 여기서 어긋난다)
  let n = 0; D.groups.forEach(g => { const r = Q.of(g[0]).find(x => x.area === g[1] && x.nows === g[4]); if (r) { n++; assert.equal(r.now * 100, g[3], String(g)); assert.equal(r.year[10] * 1000, g[2], String(g)); } }); assert.ok(n > 1450, String(n));
  const s = rd('js/home-price.js'); assert.match(s, /나이와 재건축은 맞추지 않았습니다\. 앞으로의 값이 아닙니다\./); assert.match(s, /2006~2016년 평균/); assert.ok(rd('tools/build_public.js').includes("'data/apt-price.json'"));
});
test('[v401] 이름표는 겹치지 않고 틀 안에 있다', () => {
  for (let n = 0; n < 500; n++) { const k = 2 + n % 2, r = i => Math.abs(Math.sin(n * 7.3 + i * 13.7)), at = [...Array(k)].map((_, i) => 30 + r(i) * 200), h = at.map((_, i) => 34 + r(i + 9) * 30), t = H.place(at, h, 8, 30, 300), o = t.map((y, i) => [y, y + h[i]]).sort((a, b) => a[0] - b[0]); assert.ok(o[0][0] >= 30 - 1e-9 && o[k - 1][1] <= 300 + 1e-9); for (let i = 1; i < k; i++) assert.ok(o[i][0] - o[i - 1][1] >= 8 - 1e-6, String(n)); }
});
test('[v401] 화면: 답 바로 아래, 정한 안내 글 그대로, 권하는 말 없음, 배포·출처', () => {
  const h = rd('home.html'), at = s => { const i = h.indexOf(s); assert.ok(i > 0, s); return i; }; assert.ok(at('id="rows"') < at('id="past"') && at('id="past"') < at('id="etc"') && at('id="etc"') < at('id="asks"'));
  assert.ok(P.includes("'값은 국토교통부 실거래가 평균(지금 = 2026년 6~11월).'") && P.includes("'2031년은 계획대로 열렸을 때의 추정. 값이 오르거나 내린다는 뜻이 아닙니다.'")); assert.match(P, /FIRST = \{ name: '쌍용', dong: '창동', dest: '강남' \}/);
  assert.doesNotMatch(rd('js/home-pair.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), /오른다|오를|사세요|추천|저평가/); assert.match(h, /id="past2">새 노선이 열릴 동네, 집값은\?</); assert.match(h, /id="ladder" href="ladder\.html"/);
  assert.ok(rd('tools/build_public.js').includes("'data/pair.json'") && rd('sw.js').includes("'./js/home-pair.js'") && rd('data/sources.json').includes('"data/pair.json"'));
});
test('[v401] 카드가 떴으면 「새 노선이 열릴 동네」는 질문에서 빠지고, 짝이 없는 서울 집에서는 접힌 묶음에 남는다', () => {
  const Q = createRequire(import.meta.url)(join(ROOT, 'js/home-asks.js')), f = { card: null, kind: 'time', when: 'then', bus: 0, dest: '강남역', apt: true, seoul: true, carOk: true, min: 38, walk: 3, tf: 0, other: 38, seen: [] };
  const all = o => { const r = Q.asks({ ...f, ...o }); return [r.top.map(q => q.k), r.rest.map(q => q.k)]; }; assert.ok(!all({ past: true }).flat().includes('insight')); const [t, r] = all({ past: false }); assert.ok(!t.includes('insight') && r.includes('insight'));
});
test('[v401] 집 앞 버스 목록의 노선은 모두 정말 타고 내릴 수 있고, 타는 정류장은 그 길에서 탄 곳이다', () => {
  const s = rd('js/bus-time.js'); assert.match(s, /function boards\(r, p\)/); assert.match(s, /stop: at\[T\.on\[s\]\]/); assert.match(P, /stop: q\.stop, walk: h\.P\.H\[q\.stop\]/);
});
