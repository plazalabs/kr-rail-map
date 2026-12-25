// v388 「GTX 입구」·「환승 0번」 지도 — 자료가 만드는 코드와 같은지, 안 갈아타는 길이 길찾기와 맞는지, 화면·배포 목록에 빠진 것이 없는지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd(), req = createRequire(import.meta.url);
const rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
const doc = J('data/centers.json'), cells = J('data/walk-cells.json'), gg = J('data/walk-gg.json');
const W = req(join(ROOT, 'js/walk-time.js')).create({ RF: {}, lines: J('data/lines.geojson').features, doc: cells, bin: readFileSync(join(ROOT, 'data/walk-cells.bin')), more: { doc: gg, bin: readFileSync(join(ROOT, 'data/walk-gg.bin')) }, stops: new Map() });
const L = req(join(ROOT, 'js/home-layers.js')).create(W, doc), N = 255;

test('[v388] centers.json = 지금 자료로 새로 만든 값', () => {
  assert.deepEqual(doc, JSON.parse(JSON.stringify(req(join(ROOT, 'data/build_centers.js')).build())));
  assert.equal(doc.best.length, cells.stations.length + gg.stations.length); assert.equal(doc.zero.length, doc.best.length);
});
test('[v388] 안 갈아타는 길은 가장 빠른 길보다 빠를 수 없고, GTX 자리는 지금 ⊂ 2031년', () => {
  const bad = []; doc.best.forEach((b, i) => b.forEach((v, k) => { const z = doc.zero[i][k]; if (z !== N && z < v - 1) bad.push([i, k, v, z]); })); assert.deepEqual(bad, []);
  for (const g of doc.gates) assert.ok([...g.now].every(c => g.then.includes(c)), g.name);
  assert.equal(doc.gates.filter(g => g.now).length, 9);
});
test('[v388] 칸 값의 규칙: 걷기 10분 안 역만(도심 역은 15분), 10분 넘게 돌면 안 셈, 땅 전체 값 = 한 칸씩 셈한 값', () => {
  for (const w of ['now', 'then']) { const m = L.maps(w), k = w === 'now' ? 0 : 3;
    for (let c = 7; c < W.n; c += 977) {
      const e = W.ends(c); if (!e.length) { assert.equal(m.zero[c], N); assert.equal(m.gate[c], N); continue; }
      let n = 0, any = false; const was = w === 'then' ? L.hubs(e, 'now') : null; for (let h = 0; h < 3; h++) { let b = Infinity, z = Infinity; for (const [i, t] of e) { if (doc.best[i][k + h] !== N) b = Math.min(b, t + doc.best[i][k + h]); if (Math.round(t) <= (doc.zero[i][k + h] ? 10 : 15) && doc.zero[i][k + h] !== N) z = Math.min(z, t + doc.zero[i][k + h]); } if (b < Infinity) any = true; if (z < Infinity && (z <= b + 10 || (was && was[h].zero != null))) n++; }
      assert.equal(m.zero[c], any ? n : N, '환승 ' + c);   // 아직 안 연 역만 있으면 역 없음
      const at = new Set(doc.gates.filter(g => g[w]).map(g => g.i)), t = Math.min(Infinity, ...e.filter(x => at.has(x[0])).map(x => x[1])); assert.equal(m.gate[c], Math.round(t) <= 30 ? Math.round(t) : N, '입구 ' + c);
    } }
});
test('[v388] 2031년에 안 갈아타는 도심이 줄어드는 칸이 없고 GTX 입구도 멀어지지 않는다', () => {
  const a = L.maps('now'), b = L.maps('then'); let less = 0; for (let c = 0; c < W.n; c++) { if (a.zero[c] === N) continue; if (b.zero[c] < a.zero[c]) less++; assert.ok(b.gate[c] <= a.gate[c], 'GTX 입구가 멀어짐 ' + c); }
  assert.equal(less, 0);
});
test('[v388] 3도심 안의 GTX 승강장은 연 뒤 자기 도심까지 0분, 안 열었으면 0분이 아니다 (비판 12-25)', () => {
  const hub = { 서울: 0, 여의도: 1, 삼성: 2 }; let n = 0;
  for (const g of doc.gates) { if (!(g.name in hub)) continue; const h = hub[g.name]; n++; assert.equal(doc.best[g.i][3 + h], 0, g.name + g.then); assert.equal(doc.zero[g.i][3 + h], 0); if (!g.now) assert.equal(doc.best[g.i][h], N, g.name + ' 아직 안 열림'); else assert.equal(doc.best[g.i][h], 0); }
  assert.equal(n, 5);
});
test('[v388] 9호선 일반 역은 같은 승강장에서 급행으로 바꿔 타면 강남까지 바로 간다', () => {
  const st = J('data/stations.geojson').features, ids = cells.stations.concat(gg.stations);
  for (const name of ['신방화', '공항시장']) { const f = st.find(x => x.properties.name_ko === name), i = ids.findIndex(s => s.includes(f.properties.id)); assert.ok(doc.zero[i][2] <= doc.best[i][2] + 1, name + ' ' + doc.zero[i][2]); }
});
test('[v388] GTX역 목록에는 같은 역이 한 번만, 땅의 몫은 걸어갈 역이 있는 건물 땅 가운데', () => {
  const T = L.stations('then'), names = T.map(r => r.g.name); assert.equal(new Set(names).size, names.length);
  assert.equal(T.find(r => r.g.name === '삼성').lines, 'AC'); assert.equal(T.find(r => r.g.name === '서울').lines, 'AB');
  let t = 0; for (let c = 0; c < W.seoul; c++) if (!W.bare[c] && W.ends(c).length) t++; let k = 0; const s = L.share(c => { if (c < W.seoul) k++; return true; }); assert.equal(s.seoul, 100); assert.equal(k, t);
});
test('[v388] 단지에서 고른 역은 그 자리 칸이 아는 역을 다 안다', () => {
  const A = J('data/walk-apts.json'), rows = A.apts || A.rows || A.list; let more = 0;
  for (let j = 0; j < rows.length; j += 37) { const a = rows[j], c = W.near(a[6], a[7], 2); if (c < 0) continue; const m = new Map(W.aptPlace(a).ends); if ((a.length - 8) / 2 < 3) continue; const reg = a.filter((_, p) => p >= 8 && p % 2 === 0).filter(i => !cells.only[i] && !gg.only[i]).length; if (reg < 3) continue; for (const e of W.ends(c)) assert.ok(m.has(e[0]), a[1] + ' ' + e[0]); if (m.size > (a.length - 8) / 2) more++; }
  assert.ok(more > 0);
});
test('[v388] GTX 입구가 걸어서 30분을 넘는 단지는 「없음」이다 (비판 2차 12-25, 화면이 멈추던 단지 1,595곳)', () => {
  const A = J('data/walk-apts.json').apts; let far = 0;
  for (const w of ['now', 'then']) { const at = new Set(doc.gates.filter(g => g[w]).map(g => g.i)); for (const a of A) { const e = W.aptPlace(a).ends, t = Math.min(Infinity, ...e.filter(x => at.has(x[0])).map(x => x[1])), g = L.gate(e, w); if (Math.round(t) > 30) { assert.equal(g, null, a[1]); if (t < Infinity) far++; } else assert.equal(g.min, t); } }
  assert.ok(far > 1000);
});
test('[v388] 화면: 지도 셋, 집은 그대로, 배포·오프라인 목록', () => {
  const h = rd('home.html'), j = rd('js/home-page.js');
  for (const v of ['time', 'gate', 'zero']) assert.match(j, new RegExp("t\\.kind = [^;]*'" + v + "'"), v);   // v390: 단추 대신 질문이 지도를 바꾼다
  assert.ok(h.indexOf('js/home-layers.js') > 0 && h.indexOf('js/home-layers.js') < h.indexOf('js/home-page.js'));
  assert.match(rd('tools/build_public.js'), /'data\/centers\.json'/); assert.match(rd('sw.js'), /'\.\/js\/home-layers\.js'/);
  assert.match(j, /kind: 'time', pick: 'to'/);
});
