/* v392 「집 둘레는 어떤 땅?」 (js/home-land.js · data/land-*.json) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url), rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
const D = { zone: J('data/land-zone.json'), road: J('data/land-road.json'), redev: J('data/land-redev.json') }, H = req(join(ROOT, 'js/home-land.js')).create(D);
const seoul = J('data/walk-apts.json').apts, gg = J('data/walk-apts-gg.json').apts, at = id => { const a = seoul.concat(gg).find(x => x[0] === id); return H.at(a[6], a[7]); };

test('[v392] 중심지 수가 서울 도시기본계획과 같다: 도심 3 · 광역 7 · 지역 12 · 지구 53', () => {
  assert.deepEqual([0, 1, 2, 3].map(g => H.centers.filter(c => c.grade === g).length), [3, 7, 12, 53]);
  for (const c of H.centers) assert.equal(H.at(c.at[0] / H.scale, c.at[1] / H.scale).center.m, 0, c.name + ' 이름표가 제 경계 밖');
});
test('[v392] 점을 줄여도 넓이가 듀엣이 센 값과 1% 안에서 같다', () => {
  const want = { '일반상업지역': 23.480 + 48.43, '준주거지역': 14.908 + 59.12, '준공업지역': 19.957 + 26.01, '중심상업지역': 0.499 + 10.26, '근린상업지역': 0.921 + 4.11, '유통상업지역': 1.523 + 5.10 };
  const ring = a => { let s = 0; for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) s += a[j] * a[i + 1] - a[i] * a[j + 1]; return Math.abs(s / 2); }, got = {};
  for (const z of H._.zone) for (const p of z.polys) p.forEach((r, i) => { got[H.kinds[z.k]] = (got[H.kinds[z.k]] || 0) + (i ? -1 : 1) * ring(r) / H.scale ** 2 * 0.01; });
  for (const k in want) assert.ok(Math.abs(got[k] / want[k] - 1) < 0.01, k + ' ' + got[k]);
});
test('[v392] 아는 단지의 땅: 은마 = 재건축 구역 안, 의정부 = 일반상업지역 안', () => {
  const e = at(69); assert.equal(e.redev[0].name, '은마아파트'); assert.ok(e.redev[0].type.startsWith('재건축')); assert.equal(e.zone, null); assert.equal(H.grades[e.center.it.grade], '도심'); assert.ok(e.center.m > 0);
  assert.equal(at(7852).zone, '일반상업지역');
});
test('[v392] 가장 가까운 거리가 모든 구역을 다 재 본 값과 같다', () => {
  const near = (x, y, g) => { let m = Infinity; for (const z of H._.zone) { if ((z.k < 4 ? 0 : z.k - 3) !== g) continue; if (H._.inside(z, x, y)) return 0; for (const p of z.polys) for (const r of p) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const dx = r[i] - r[j], dy = r[i + 1] - r[j + 1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - r[j]) * dx + (y - r[j + 1]) * dy) / L)) : 0; m = Math.min(m, Math.hypot(r[j] + t * dx - x, r[j + 1] + t * dy - y)); } } return Math.round(m * 100 / H.scale / 10) * 10; };
  for (const a of [seoul[7], seoul[1500], seoul[3000], gg[40], gg[3333]]) { const r = H.at(a[6], a[7]); for (const g of [0, 1, 2]) assert.equal(r.near[g].m, near(a[6] * H.scale, a[7] * H.scale, g), a[1]); }
});
test('[v392] 정비구역: 미리내집은 없고 단계는 여섯 가지, 큰길은 폭 25m 부터', () => {
  assert.ok(!D.redev.types.includes('미리내집')); assert.deepEqual(D.redev.stages, ['준비', '구역 정함', '조합', '허가', '공사 중', '끝남']); assert.ok(D.redev.redev.length > 2000);
  assert.ok(D.road.road.every(r => r[1] === 0 || r[1] >= 25)); assert.equal(Object.keys(D.zone.cities).length, 27);
});
test('[v392] 화면: 누를 때만 받고, 참고용·출처·기준 날짜를 적고, 권유하지 않는다', () => {
  const h = rd('home.html'), p = rd('js/home-page.js'), s = J('data/sources.json').sources, pub = rd('tools/build_public.js');
  assert.doesNotMatch(h, /<script[^>]*home-land/); assert.match(p, /참고용이며/); assert.match(p, /토지이음에서 확인/); assert.match(p, /정해진 곳 아님/); assert.match(p, /© OpenStreetMap contributors/);
  for (const f of ['zone', 'road', 'redev']) { const n = 'data/land-' + f + '.json'; assert.ok(pub.includes("'" + n + "'")); assert.ok(s.some(x => x.feeds.includes(n)), n); }
  assert.match(p, /land: \[\[255, 7\]\]/, '땅 지도에 색 단계가 없으면 화면이 멈춘다');
  assert.doesNotMatch(p, /투자|유망|오를 곳/);
});
