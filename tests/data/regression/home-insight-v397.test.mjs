/* v397 교통과 집값 겹쳐 보기 (js/home-insight.js · data/insight.json) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url), rd = p => readFileSync(join(ROOT, p), 'utf8'), H = req(join(ROOT, 'js/home-insight.js')), doc = JSON.parse(rd('data/insight.json')), I = H.create(doc);
test('[v397] 무리 가르기: 범위가 없거나 0에 걸치면 집값이 앞섰다고 하지 않는다', () => {
  const T = H.create({ fast: 4, dear: 3, dongs: { 가: [50, 30, 10, 12, 5, 16], 나: [50, 30, 10, null, null, null], 다: [30, 30, -1, 9, 2, 12], 라: [30, 30, -1, 68, null, null], 마: [30, 30, 0, 5, -1, 9], 바: [null, null, null, null, null, null], 사: [null, null, null, 8, 4, 9] } });
  assert.deepEqual(T.list.map(r => r.group), [1, 2, 3, 4, 4, 0, 3]); assert.equal(T.order('price').at(-1).name, '라'); assert.ok(!T.order('gain').some(r => r.name === '바'));
  assert.deepEqual([...T.fill(4, 3, i => ['가', '바', '라'][i])], [1, 255, 4, 255]);
});
test('[v397] 자료: 지도의 서울 동 모두, 듀엣 표에서 확인한 값, 2031년이 지금보다 느리지 않다', () => {
  assert.deepEqual(Object.keys(doc.dongs).sort(), [...JSON.parse(rd('data/walk-cells.json')).dongs].filter(k => doc.dongs[k]).sort()); assert.ok(Object.keys(doc.dongs).length > 340);
  assert.deepEqual(['동작구 흑석동', '동대문구 전농동', '동대문구 청량리동', '도봉구 창동'].map(k => doc.dongs[k][3]), [13.9, 12.2, 6.6, 0.5]);
  for (const [k, v] of Object.entries(doc.dongs)) { if (v[0] != null) { assert.ok(v[1] <= v[0] + 0.1, k); assert.ok(Math.abs(doc.line[0] + doc.line[1] * v[0] - v[1] - v[2]) < 0.2, k); } if (v[4] != null) assert.ok(v[4] <= v[3] && v[3] <= v[5], k); }
  assert.equal(I.list.filter(r => r.dear).length, 47);
});
test('[v397] 화면: 까닭도 앞날도 말하지 않는다고 적고, 권하는 말이 없다', () => {
  const p = rd('js/home-page.js'), s = p.slice(p.indexOf('function showInsight'), p.indexOf('function middle')); assert.match(s, /교통 때문에 집값이 움직였다는 뜻도, 앞으로 오르거나 내린다는 뜻도 아닙니다/); assert.doesNotMatch(s, /추천|유망|저평가|투자|사세요|기회/);
  assert.ok(rd('tools/build_public.js').includes("'data/insight.json'")); assert.doesNotMatch(rd('home.html'), /home-insight\.js/);
  const A = req(join(ROOT, 'js/home-asks.js')).asks, ks = x => { const r = A({ card: null, kind: 'time', when: 'then', bus: 0, car: 0, dest: '강남역', apt: true, min: 38, walk: 3, tf: 0, other: 38, ...x }); return r.top.concat(r.rest).map(q => q.k); };
  assert.ok(ks({ seoul: true }).includes('insight')); assert.ok(!ks({ seoul: false }).includes('insight')); assert.ok(!ks({ seoul: true, kind: 'insight' }).includes('insight'));
});
