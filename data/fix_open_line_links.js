/* 개통(운행 중) 노선의 빠진 역 연결을 채운다 → data/stations.geojson (역의 lines 칸)
 *
 * 왜: 수도권 노선 전수 대조(12-04)에서 운행 중인 노선인데 그 역의 lines 에 노선이 빠진 것 4건을 찾았다.
 *     길찾기 그래프는 '역의 lines + 노선 선형'으로 이웃을 잇기 때문에, 빠지면 그 역에서 그 노선을 못 탄다.
 * 근거(공식 보도로 확인, 12-05):
 *   - 서해선 광역전철 김포공항 정차 (대곡~소사 2023-07-01 개통 구간)
 *   - 서해선 일반철도 홍성~서화성 7개 역(홍성·합덕·인주·안중·향남·화성시청·서화성), 2024-11-02 개통
 *   - 교외선 대곡~의정부 6개 역(대곡·원릉·일영·장흥·송추·의정부), 2025-01-11 재개통
 *   - 중부내륙선 KTX-이음 판교 출발 → 부발 → 가남 … 문경, 2024-11-30 문경 연장 (stops 는 fix_stop_segments.js)
 * 각 역은 그 노선 선형에서 0.3km 안(길찾기 귀속 기준 1.5km)인지 확인하고 넣는다 — 아니면 멈춘다.
 * 실행: node data/fix_open_line_links.js   (같은 값이면 바뀌는 것 없음)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const LP = path.join(__dirname, 'lines.geojson');
const SP = path.join(__dirname, 'stations.geojson');

const LINKS = [
  // [역 id, 역 이름(확인용), 노선 id]
  ['st-5772497241', '김포공항', 'seoul-metropolitan-subway-seohae-line'],
  ['st-9932899423', '안중', 'seohae-line-conv'],
  ['st-7777463060', '의정부', 'gyooe-line-mugunghwa-train'],
  ['st-5930638324', '부발', 'ktx-jungbunaeryuk-line'],
];
const MAX_KM = 0.5;

const hav = (a, b) => {
  const R = 6371, r = Math.PI / 180, dl = (b[1] - a[1]) * r, dg = (b[0] - a[0]) * r;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dg / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
const nearKm = (p, f) => {
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let m = Infinity;
  for (const q of parts) for (let i = 1; i < q.length; i++) {
    // 선분 위 가장 가까운 점 (짧은 선분이라 평면 근사)
    const [ax, ay] = q[i - 1], [bx, by] = q[i], dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy))) : 0;
    m = Math.min(m, hav(p, [ax + dx * t, ay + dy * t]));
  }
  return m;
};

const lines = JSON.parse(fs.readFileSync(LP, 'utf8'));
const raw = fs.readFileSync(SP, 'utf8');
const stations = JSON.parse(raw);
let changed = 0;
for (const [sid, name, lid] of LINKS) {
  const s = stations.features.find(x => x.properties.id === sid);
  const f = lines.features.find(x => x.properties.id === lid);
  if (!s || s.properties.name_ko !== name) throw new Error(`역 확인 실패: ${sid} ${name}`);
  if (!f) throw new Error(`노선 없음: ${lid}`);
  const d = nearKm(s.geometry.coordinates, f);
  if (d > MAX_KM) throw new Error(`${name} 이 ${lid} 선형에서 ${d.toFixed(2)}km — 넣지 않음`);
  const ls = s.properties.lines || (s.properties.lines = []);
  if (ls.includes(lid)) { console.log(`그대로  ${name} ← ${lid}`); continue; }
  ls.push(lid); changed++;
  console.log(`넣음    ${name} ← ${lid} (선형까지 ${d.toFixed(2)}km)`);
}
if (changed) fs.writeFileSync(SP, JSON.stringify(stations));   // 다른 data/fix_*.js 와 같은 한 줄 형식
console.log(`바뀐 역 ${changed}개`);
