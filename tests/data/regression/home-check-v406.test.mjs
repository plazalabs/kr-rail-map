/* v406 로컬 검사 v405 지적 셋 */
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = f => readFileSync(join(ROOT, f), 'utf8'), req = createRequire(import.meta.url), V = req(join(ROOT, 'js/home-price.js')), Q = req(join(ROOT, 'js/home-asks.js')), page = rd('js/home-page.js').replace(/\r/g, '');
test('[v406-1] 맞대결 표: 갈아타기와 10분씩 얹은 분은 위의 「까지」 줄과 같은 길로 센다', () => {
  const i = page.indexOf('  function turns(r, w)'), j = page.indexOf('  showPast.my = 0;', i); assert.ok(i > 0 && j > i);
  const turns = new Function('W', 'rail', 'railLeg', page.slice(i, j) + 'return turns;')({ path: (t, r) => r.p }, () => null, g => g.p), legs = n => ({ legs: Array(n).fill(0) }), bus = { k: 'bus' }, walk = { k: 'walk' };
  assert.deepEqual([turns({ foot: true }), turns({ p: legs(1) }), turns({ p: legs(3) }), turns({ p: null })], [0, 0, 2, 0]);
  assert.deepEqual([[walk, bus, walk], [bus, walk, bus], [walk, bus, { k: 'rail', p: legs(2) }], [bus, { k: 'rail', p: null }]].map(L => turns({ bus: true, legs: L })), [0, 1, 2, 1]);
  assert.match(page, /var r = answer\(w\); return r && \{ min: r\.min, tf: turns\(r, w\) \};/); assert.doesNotMatch(page, /var rl = both\(function \(\) \{ return withBus/);
});
test('[v406-2] 집값 목록: 부호 달린 %만 적지 않고, 무엇보다 낮은지를 같이 적는다', () => {
  assert.deepEqual(V.gapText({ now: 608, exp: 970 }), ['37.3% 낮음', '비슷했던 단지들보다']); assert.deepEqual(V.gapText({ now: 110, exp: 100 }), ['10% 높음', '비슷했던 단지들보다']); assert.deepEqual(V.gapText({ now: 100, exp: 100 }), ['비슷함', '비슷했던 단지들과']);
});
test('[v406-3] GTX 입구: 지금은 30분 안에 없고 2031년에 생기면 그 분을 적는다', () => {
  const f = { card: null, kind: 'time', when: 'now', bus: 0, dest: '강남역', apt: true, seoul: true, min: 67, walk: 15, tf: 2, other: 47, seen: [] }, a = o => { const r = Q.asks({ ...f, ...o }); return r.top.concat(r.rest).find(q => /^gate/.test(q.k)); };
  assert.equal(a({ gate: null, gateThen: 16 }).a, '2031년 16분'); assert.equal(a({ gate: null, gateThen: null }).a, '30분 넘음'); assert.equal(a({ gate: 20, gateThen: 16 }).a, '20분'); assert.equal(a({ gate: null, gateThen: 12 }).k, 'gate31'); assert.equal(a({ when: 'then', gate: 9, gateThen: null }).a, '30분 넘음');
});
