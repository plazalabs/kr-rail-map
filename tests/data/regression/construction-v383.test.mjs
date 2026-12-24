// 회귀(v383, 2026-12-25): 공사 중 노선이 기본 속도 33 으로 계산돼 발표보다 1.5배 길었고(인덕원~동탄 71분/발표 45), 역 33곳이 빠져 있었다.
// 새 역을 넣을 때 GTX-D·E 구상역 '대장'·'청라국제업무단지' 를 하나 더 찍는 실수도 있었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const J = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const lines = J('data/lines.geojson').features, stations = J('data/stations.geojson').features;
const ctx = vm.createContext({ console, Math, Map, Set, Array, Object, JSON, Infinity });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/route.js'), 'utf8').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder;
RF.buildGraph(lines, stations);
const minutes = lid => {
  const m = new Map();
  for (const [u, es] of RF.adjacency()) for (const e of es) if (!e.walk && e.lineId === lid) m.set([u, e.to].sort().join(), RF.edgeMinutes(e));
  return [...m.values()].reduce((a, b) => a + b, 0);
};
for (const [lid, want, what] of [
  ['indeogwon-dongtan-line', 45, '인덕원~동탄 완행'],
  ['daejang-hongdae-line', 27, '대장~홍대입구'],
  ['dobongsan-okjeong-line', 13, '장암~고읍·옥정 (도봉산부터 15분 10초)'],
  ['okjeong-pocheon-line', 22.8, '고읍·옥정~포천 (도봉산부터 38분)'],
]) test(`[v383] ${what} = 발표 ${want}분 안팎`, () => assert.ok(Math.abs(minutes(lid) - want) <= 1.5, `${minutes(lid).toFixed(1)}분`));

const line = id => lines.find(f => f.properties.id === id).properties;
test('[v383] 공사 중 노선의 stops 가 비지 않고, stops 의 역마다 그 노선에 이어진 역이 딱 하나', () => {
  for (const [id, n] of [['sinansan-line', 16], ['indeogwon-dongtan-line', 17], ['daejang-hongdae-line', 12], ['seoul-subway-line-7-cheongna', 9], ['okjeong-pocheon-line', 5]]) {
    const stops = line(id).stops;
    assert.equal(stops.length, n, `${id}: ${stops}`);
    for (const s of stops) assert.equal(stations.filter(f => f.properties.name_ko === s && f.properties.lines.includes(id)).length, 1, `${id} ${s}`);
  }
});
test('[v383] 추정 자리 역은 표시가 있고, 같은 이름 역을 2km 안에 두 번 찍지 않는다', () => {
  const est = stations.filter(f => f.properties.pos_estimated);
  assert.ok(est.length >= 31, String(est.length));
  for (const a of est) for (const b of stations) {
    if (a === b || a.properties.name_ko !== b.properties.name_ko) continue;
    const [x, y] = a.geometry.coordinates, [u, v] = b.geometry.coordinates;
    assert.ok(Math.hypot((x - u) * 88.3, (y - v) * 110.95) > 2, `${a.properties.name_ko}: ${a.properties.id} / ${b.properties.id}`);
  }
});
test('[v383] 개통 연도: 월곶판교·인덕원동탄·도봉산옥정·청라 = 2029', () => {
  for (const id of ['wolgot-pangyo-line', 'indeogwon-dongtan-line', 'dobongsan-okjeong-line', 'seoul-subway-line-7-cheongna']) assert.equal(line(id).open_year, 2029, id);
});
test('[v383] 청라국제도시역은 2단계 — 2029년 계산에는 안 서고 전체 계산에만 선다', () => {
  const y = J('data/_access_years.json').year_stages || {};
  for (const k of Object.keys(y)) assert.ok(!y[k].includes('cheongna-stage2'), k);
  assert.ok(RF.stopStages().some(s => s.by === 'cheongna-stage2' && s.year === null));
});
test('[v383] 전체 노선 개통 값이 2031년·2035년 값보다 길지 않다 (천마산→판교 60분 → 68분이던 것)', () => {
  const a = J('data/access.json').stations, bad = [];
  for (const [id, s] of Object.entries(a)) s.a31.forEach((v, i) => { if (v != null && !(s.after[i] <= v)) bad.push(`${id} ${i}: ${v} → ${s.after[i]}`); });
  for (const r of J('data/rank.json').rows) for (const [y, f] of [[r.y, r.aft], [r.y_w, r.aft_w]]) (y['2035'] || []).forEach((v, i) => { if (v != null && !(f[i] <= v)) bad.push(`${r.n} ${i}: ${v} → ${f[i]}`); });
  assert.deepEqual(bad, []);
});
