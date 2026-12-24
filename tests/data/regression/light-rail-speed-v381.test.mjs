// 회귀(v381, 2026-12-24): 경전철·트램(category urban)은 정차 시간이 따로 안 더해지는데 속도가 45km/h 라
// 동북선 왕십리~상계가 18분(발표 26분), 위례선이 두 배 빠르게 나왔다. 업무지구 묶음 넓힘(회장님 결정)·동북선 개통 2028 도 같이 본다.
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
const total = lid => {
  const m = new Map();
  for (const [u, es] of RF.adjacency()) for (const e of es) if (!e.walk && e.lineId === lid) m.set([u, e.to].sort().join(), e);
  let km = 0, min = 0;
  for (const e of m.values()) { km += e.distKm; min += RF.edgeMinutes(e); }
  return { km, min, kmh: km / min * 60 };
};

test('[v381] 동북선 왕십리~상계 전 구간 = 서울시 발표 26분 안팎', () => {
  const t = total('dongbuk-line');
  assert.ok(Math.abs(t.min - 26) <= 2, `${t.min.toFixed(1)}분 / ${t.km.toFixed(1)}km`);
});
test('[v381] 인천 2호선 전 구간 = 개통 때 발표 48분 안팎', () => {
  const t = total('incheon-subway-line-2');
  assert.ok(Math.abs(t.min - 48) <= 2, `${t.min.toFixed(1)}분`);
});
test('[v383] 위례선: stops 순서대로만 이어지고 마천~복정 = 서울시 발표 14분 안팎', () => {
  const P = new Map(stations.map(s => [s.properties.id, s.properties.name_ko]));
  const rows = lines.find(f => f.properties.id === 'wirye-line').properties.stops;
  assert.deepEqual(rows[1], ['위례역사공원', '위례트램스퀘어', '남위례']);   // 갈래는 위례역사공원에서 (선로 자리로 확인)
  const min = new Map();
  for (const [u, es] of RF.adjacency()) for (const e of es) if (!e.walk && e.lineId === 'wirye-line') min.set([P.get(u), P.get(e.to)].sort().join('|'), RF.edgeMinutes(e));
  const want = rows.flatMap(r => r.slice(1).map((n, i) => [r[i], n].sort().join('|')));
  assert.deepEqual([...min.keys()].sort(), want.slice().sort());   // 전엔 위례중앙광장→복정 직선 같은 가짜 길이 4개
  const main = rows[0].slice(1).reduce((t, n, i) => t + min.get([rows[0][i], n].sort().join('|')), 0);
  assert.ok(Math.abs(main - 14) <= 1, `${main.toFixed(1)}분`);
});
test('[v381] 수도권 경전철이 정차 시간 없이 시속 42km 를 넘지 않는다', () => {
  // 용인 경전철은 공식 전 구간 시간을 아직 못 찾음(지금 45) — 찾으면 여기서 뺀다
  const wait = new Set(['용인 경전철']);
  const bad = lines.filter(f => {
    const c = f.geometry.type === 'LineString' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    const p = f.properties;
    return p.category === 'urban' && c[1] > 36.85 && !/gtx|great-train|maglev|shuttle|wolmi/i.test(p.id) && !/자기부상|셔틀|월미/.test(p.name_ko) && !wait.has(p.name_ko);
  }).map(f => [f.properties.name_ko, total(f.properties.id).kmh]).filter(([, v]) => v > 42);
  assert.deepEqual(bad, []);
});
test('[v381] 업무지구 묶음: 도심 5역·여의도 4역·강남 7역 (2026-12-24 결정)', () => {
  const nm = id => stations.find(f => f.properties.id === id)?.properties.name_ko;
  const d = Object.fromEntries(J('data/access.json').destinations.map(x => [x.id, [...new Set(x.member_ids.map(nm))]]));
  assert.deepEqual(d.cbd.sort(), ['광화문', '서울', '시청', '을지로입구', '종각'].sort());
  assert.deepEqual(d.ybd.sort(), ['국회의사당', '샛강', '여의나루', '여의도'].sort());
  assert.deepEqual(d.gbd.sort(), ['강남', '삼성', '선릉', '선정릉', '신논현', '언주', '역삼'].sort());
});
test('[v381] 동북선 개통 연도 2028 (준공 목표 2028-08)', () => {
  assert.equal(lines.find(f => f.properties.id === 'dongbuk-line').properties.open_year, 2028);
});
test('[v381] 구 이름 오타(만악구·부편구) 없음', () => {
  for (const p of ['data/rank.json', 'data/gtx-card.json', 'data/_station_dong.json']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, p), 'utf8'), /만악구|부편구/, p);
});
