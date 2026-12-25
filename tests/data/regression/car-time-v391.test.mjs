/* v391 「차로 가면?」: 찻길 그물 계산 (js/car-time.js · data/car-road.*) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url), rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
const doc = J('data/walk-cells.json'), road = J('data/car-road.json'), b = readFileSync(join(ROOT, 'data/car-road.bin'));
const C = req(join(ROOT, 'js/car-time.js')).create({ doc: road, bin: b.buffer.slice(b.byteOffset, b.byteOffset + b.length), W: { n: doc.n + 100 } }), G = C._;
const pick = Array.from({ length: 12 }, (_, i) => (i * 3307 + 511) % doc.n);

test('[v391] 가장 짧은 시간이 맞다: 어느 길로도 더 줄지 않고, 적힌 길을 따라가면 그 시간이 나온다', () => {
  for (const [i, c] of pick.slice(0, 6).entries()) for (const dir of [1, -1]) {
    const slot = i % 3, tn = i % 2 === 1, t = C[dir > 0 ? 'from' : 'to'](c, slot, tn), S = G.sec[slot]; let seen = 0;
    for (let k = 0; k < G.e; k++) { if (G.under[k] && !tn) continue; const a = dir > 0 ? G.from[k] : G.to[k], z = dir > 0 ? G.to[k] : G.from[k]; assert.ok(t.D[z] <= t.D[a] + S[k], '더 빠른 길이 있음 ' + k); }
    for (let v = 0; v < G.n; v += 37) { const r = t.via[v]; if (r < 0) continue; seen++; const a = dir > 0 ? G.from[r] : G.to[r]; assert.equal(t.D[v], t.D[a] + S[r]); assert.ok(tn || !G.under[r], '지금인데 지하도로를 탐'); }
    assert.ok(seen > 1000);
  }
});
test('[v391] 두 방향 표가 같은 분을 낸다 · 지하도로가 열려도 느려지지 않는다 · 서울 밖은 모른다', () => {
  for (const a of pick) { const F = [0, 1, 2].map(s => C.from(a, s, false)), T = C.from(a, 0, true); for (const z of pick) { if (a === z) continue; for (const s of [0, 1, 2]) assert.equal(C.min(F[s], z), C.min(C.to(z, s, false), a)); assert.ok(C.min(T, z) <= C.min(F[0], z)); } }
  const t = C.from(pick[0], 0, false); assert.equal(C.min(t, doc.n), null); assert.equal(C.min(t, -1), null); assert.equal(C.from(doc.n + 3, 0, false), null); assert.equal(C.min(t, pick[0]), 1);
  const f = C.fill(t); assert.equal(f.length, doc.n + 100); assert.ok(f.slice(doc.n).every(v => v === 255)); for (const z of pick) assert.equal(f[z], C.min(t, z)); assert.ok(f.slice(0, doc.n).filter(v => v === 255).length < 20, '서울에서 못 가는 칸');
});
test('[v391] 듀엣이 원자료로 센 값과 맞다: 아남1 → 강남역 27.5·34.1·35.7분', () => {
  const st = J('data/stations.geojson').features.filter(f => f.properties.name_ko === '강남'), v = (g, l) => [1, g, l, g * l, l * l, g * g, g * g * l, g * l * l, l * l * l, g * g * g], cell = ([x, y]) => { let k = 0, best = 1e9, i = 0; for (let r = 0; r < doc.runs.length; r += 4) for (let j = 0; j < doc.runs[r + 2]; j++, i++) { const d = Math.hypot(doc.runs[r + 1] + j - x, doc.runs[r] - y); if (d < best) { best = d; k = i; } } return k; };
  const at = c => ['x', 'y'].map(k => doc.fit[k].reduce((s, a, i) => s + a * v(c[0] - 127, c[1] - 37.55)[i], 0)), a = J('data/walk-apts.json').apts.find(x => x[0] === 3696), h = cell([a[6], a[7]]), g = cell(at(st[0].geometry.coordinates));
  [27.5, 34.1, 35.7].forEach((want, s) => assert.ok(Math.abs(C.min(C.from(h, s, false), g) - want) <= 1.5, s + ' ' + C.min(C.from(h, s, false), g)));
});
test('[v391] 그릴 길은 집에서 가는 곳 차례로 이어진다', () => {
  for (const dir of [1, -1]) { const h = pick[2], g = pick[7], q = C.path(dir > 0 ? C.from(h, 0, false) : C.to(g, 0, false), dir > 0 ? g : h); assert.ok(q.pts.length > 5); assert.equal(q.tunnel, false);
    for (let i = 1; i < q.pts.length; i++) assert.ok(Math.hypot(q.pts[i][0] - q.pts[i - 1][0], q.pts[i][1] - q.pts[i - 1][1]) < 40); globalThis.ends = globalThis.ends || q.pts; assert.ok(Math.hypot(q.pts[0][0] - globalThis.ends[0][0], q.pts[0][1] - globalThis.ends[0][1]) < 8, '방향이 거꾸로'); }
});
test('[v391] 화면: 차 자료는 나중에 받고, 배포·출처·내려받기 안내가 있다', () => {
  const h = rd('home.html'), p = rd('js/home-page.js'), s = J('data/sources.json').sources, d = rd('data.html'), pub = rd('tools/build_public.js');
  assert.doesNotMatch(h, /<script[^>]*car-time/); assert.match(p, /script\('js\/car-time\.js'\)/); assert.match(p, /saveData/);
  for (const f of ['data/car-road.json', 'data/car-road.bin']) { assert.ok(pub.includes("'" + f + "'")); assert.ok(s.some(x => x.feeds.includes(f)), f); assert.ok(d.includes('href="' + f + '"'), 'ODbL: 자료를 받을 수 있게 ' + f); }
  assert.match(p, /주차하는 시간은 빠짐/); assert.match(p, /2029년 9월 목표였지만/);
});
test('[v391] 질문: 차가 10분 넘게 빠르면 맨 앞, 서울 밖이면 안 묻는다', () => {
  const A = req(join(ROOT, 'js/home-asks.js')), base = { card: null, kind: 'time', when: 'now', bus: 0, car: 0, dest: '강남역', apt: true, min: 38, walk: 3, tf: 0, other: 38, gate: null, gateThen: null, zero: [], zeroThen: [], like: 32, reach: 1200, info: 'x', carOk: true }, all = r => r.top.concat(r.rest);
  assert.equal(A.asks({ ...base, carMin: [27, 34, 35] }).top[0].k, 'car'); assert.notEqual(A.asks({ ...base, carMin: [30, 34, 35] }).top[0].k, 'car'); assert.ok(!all(A.asks({ ...base, carOk: false })).some(q => q.k === 'car'));
  const on = all(A.asks({ ...base, car: 1, min: 27, railMin: 38, carMin: [27, 34, 35], other: 27 })); assert.ok(!on.some(q => q.k === 'car')); assert.equal(on.find(q => q.k === 'rail').a, '38분'); assert.equal(on.find(q => q.k === 'eve').a, '35분'); assert.ok(on.find(q => q.k === 'then').q.includes('지하도로'));
});
