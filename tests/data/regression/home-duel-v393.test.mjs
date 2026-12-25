/* v393 맞대결 (js/home-duel.js) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url), rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
const D = req(join(ROOT, 'js/home-duel.js')), A = J('data/walk-apts.json').apts, list = A.map(a => ({ a })), home = a => ({ apt: a, x: a[6], y: a[7] });

test('[v393] 칸 색: 3분 안쪽은 비슷, 10분부터 진하게, 한쪽만 닿으면 그쪽', () => {
  assert.deepEqual([[20, 30], [20, 23], [20, 22], [20, 20], [22, 20], [23, 20], [30, 20], [255, 20], [20, 255], [255, 255]].map(([a, b]) => D.side(a, b)), [0, 1, 2, 2, 2, 3, 4, 4, 0, 255]);
});
test('[v393] 두 집을 바꾸면 지도와 몫이 거울처럼 뒤집힌다', () => {
  const n = 5000, a = Uint8Array.from({ length: n }, (_, i) => i % 97 === 0 ? 255 : 5 + i * 7 % 60), b = Uint8Array.from({ length: n }, (_, i) => i % 89 === 0 ? 255 : 5 + i * 11 % 60), m = D.map(a, b), w = D.map(b, a), bare = Uint8Array.from({ length: n }, (_, i) => i % 5 ? 0 : 1);
  m.forEach((v, i) => assert.equal(w[i], v === 255 ? 255 : 4 - v)); const s = D.share(m, n, bare), t = D.share(w, n, bare); assert.equal(s.a, t.b); assert.equal(s.b, t.a); assert.equal(s.a + s.b + s.same, 100); assert.equal(D.share(m, 0, bare), null);
});
test('[v393] 처음 견줄 집: 3km 밖 · 세대수 0.7~1.4배 · 가장 가까운 곳', () => {
  for (const a of [A[0], A[900], A[2500], A[5000]]) { const r = D.rival(list, home(a)); if (!r) continue; const d = x => Math.hypot(x[6] - a[6], x[7] - a[7]) / 10; assert.ok(d(r) >= 3 && r !== a); if (a[4]) assert.ok(r[4] >= a[4] * 0.7 && r[4] <= a[4] * 1.4); assert.ok(!A.some(x => d(x) >= 3 && d(x) < d(r) && (a[4] ? x[4] >= a[4] * 0.7 && x[4] <= a[4] * 1.4 : x[4] >= 300))); }
  assert.ok(D.rival(list, { x: A[0][6], y: A[0][7] })[4] >= 300);
});
test('[v393] 나은 쪽 가리기', () => { assert.deepEqual([D.better(20, 25, 1), D.better(25, 20, 1), D.better(20, 20, 1), D.better(null, 20, 1), D.better(20, null, 1), D.better(null, null, 1), D.better(1, 3, 1, true)], [-1, 1, 0, 1, -1, 0, 1]); });
test('[v393] 화면: 파일이 실리고 저장본·질문에 들어 있다, 이름에 조사를 붙이지 않는다', () => {
  assert.match(rd('home.html'), /js\/home-duel\.js/); assert.ok(rd('sw.js').includes("'./js/home-duel.js'")); const p = rd('js/home-page.js'); assert.match(p, /' 쪽이 '/); assert.match(p, /duel: 'd'/);
  const H = req(join(ROOT, 'js/home-asks.js')), base = { card: null, kind: 'time', when: 'now', bus: 0, car: 0, dest: '강남역', apt: true, min: 38, walk: 3, tf: 0, other: 38 }, ks = f => { const r = H.asks({ ...base, ...f }); return r.top.concat(r.rest).map(q => q.k); };
  assert.ok(ks({}).includes('duel')); const k = ks({ kind: 'duel' }); assert.ok(k.includes('swap') && !k.includes('duel') && k[0] === 'time');
});
