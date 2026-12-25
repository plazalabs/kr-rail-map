// v398 '집 앞 버스는 어디로 가?' (js/bus-time.js here·once·direct·paint·towns): 노선마다 짝을 다 따져 본 값과 같은지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p)), req = createRequire(import.meta.url), ab = p => { const b = readFileSync(join(ROOT, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const lines = J('data/lines.geojson').features, st = J('data/stations.geojson').features, ctx = vm.createContext({ console }); vm.runInContext(rd('js/route.js').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder; RF.buildGraph(lines, st); RF.loadTransfers(J('data/transfer-times.json')); RF.loadHeadways(J('data/headways.json'));
const W = req(join(ROOT, 'js/walk-time.js')).create({ RF, lines, doc: J('data/walk-cells.json'), bin: readFileSync(join(ROOT, 'data/walk-cells.bin')), more: { doc: J('data/walk-gg.json'), bin: readFileSync(join(ROOT, 'data/walk-gg.bin')) }, stops: new Map(st.map(f => [f.properties.id, f.properties.lines || []])) });
const B = req(join(ROOT, 'js/bus-time.js')).create({ W, stops: ab('data/bus-stops.bin'), sets: ['bus-main', 'bus-town'].map(f => ({ doc: J(`data/${f}.json`), bin: ab(`data/${f}.bin`) })) }), I = B._, apts = J('data/walk-apts.json').apts;
const HOMES = [['서울 단지', W.aptPlace(apts[1050])], ['경기 성남', W.cellPlace(W.near(...W.toCell(127.1267, 37.4201), 5))], ['서울 단지 2', W.aptPlace(apts[3000])]], station = n => ({ ids: st.filter(f => f.properties.name_ko === n && f.geometry.coordinates[1] > 37 && f.geometry.coordinates[1] < 38.2).map(f => f.properties.id) });
// 노선 하나를 타고 내리는 모든 짝
function pairs(r, H) { const o = new Map(), cut = r.turn; for (let a = r.a; a < r.z; a++) { if (I.skip[a] || !(H[I.at[a]] < Infinity)) continue; let t = H[I.at[a]] + r.wait; for (let b = a + 1; b < r.z; b++) { t += I.run[b]; if (!I.skip[b] && !(r.kind === 4 && I.seoul[I.at[a]] && I.seoul[I.at[b]])) { const s = I.at[b]; if (t < (o.get(s) ?? Infinity)) o.set(s, t); } if (b === cut) break; } } return o; }
for (const [nm, pl] of HOMES) test(`[v398] 노선마다 정류장까지의 분이 다 따져 본 값과 같다: ${nm}`, () => {
  const h = B.here(pl), feet = new Map(I.feet(pl, 'now')); assert.ok(h.list.length > 3, nm);
  const want = B.routes.map((r, k) => { let m = Infinity; for (let p = r.a; p < r.z - 1; p++) if (!I.skip[p] && feet.has(I.at[p])) m = Math.min(m, feet.get(I.at[p])); return [k, m]; }).filter(x => x[1] < Infinity);
  assert.deepEqual(h.list.map(o => o.k).sort((a, b) => a - b), want.map(x => x[0])); h.list.forEach(o => { assert.equal(o.walk, want.find(x => x[0] === o.k)[1]); assert.ok(o.walk <= 10 && o.every > 0 && o.every <= 60, o.name); });
  const all = B.once(h).t, best = new Float64Array(B.n).fill(Infinity);
  for (const o of h.list) { const T = B.once(h, o.k).t, P = pairs(B.routes[o.k], h.H); for (let s = 0; s < B.n; s++) { const w = P.get(s) ?? Infinity; assert.ok(T[s] === w || Math.abs(T[s] - w) < 1e-6, o.name + ' ' + s); if (w < best[s]) best[s] = w; } assert.ok(B.towns(o.k).length > 0 && B.whole(o.k).length > 1, o.name); }
  for (let s = 0; s < B.n; s++) assert.ok(all[s] === best[s] || Math.abs(all[s] - best[s]) < 1e-6);
});
test('[v398] 가는 곳의 분: 내려서 걷는 것까지 더하고, 알려 준 노선이 그 값을 낸다. 지도 색과도 같다', () => {
  let hits = 0;
  for (const [, pl] of HOMES) { const h = B.here(pl), T = B.once(h), o = B.paint(T); for (const q of [station('강남역'), station('강남'), W.aptPlace(apts[900]), W.aptPlace(apts[1100]), W.cellPlace(20000)]) { const d = B.direct(T, q); if (!d) continue; hits++; assert.equal(B.direct(B.once(h, d.k), q).min, d.min); assert.ok(h.list.some(x => x.k === d.k)); } assert.ok(o.some(v => v < 60)); }
  assert.ok(hits > 0);
});
test('[v398] 화면: 질문 하나로 붙고, 이미 그 카드면 안 묻는다. 때 단추는 감춘다', () => {
  const A = req(join(ROOT, 'js/home-asks.js')).asks, ks = x => { const r = A({ card: null, kind: 'time', when: 'now', bus: 0, car: 0, dest: '강남역', apt: true, min: 38, walk: 3, tf: 0, other: 38, ...x }); return r.top.concat(r.rest).map(q => q.k); };
  assert.ok(ks({}).includes('lines')); assert.ok(!ks({ kind: 'lines' }).includes('lines')); for (const kind of ['lines', 'land', 'insight']) for (const when of ['now', 'then']) assert.ok(!ks({ kind, when }).some(k => k === 'then' || k === 'now'), kind + '은 때가 없다'); assert.ok(rd('home.html').includes('body.still .when2')); assert.match(rd('js/home-page.js'), /lines: 'b'/);
});
