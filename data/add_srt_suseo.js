/* SRT(수서고속선) 수도권 구간(수서~동탄~평택지제) 추가 — 한 번 돌리는 자료 정리 스크립트
 *
 * 왜: 운행 중인 SRT 수서~평택지제 구간을 수도권 먼저 반영(지방 경부·호남고속선 구간은 다음 묶음).
 * 선: 새로 받지 않고 이미 data/lines.geojson 에 있는 수서평택고속선 OSM 선로를 재사용한다
 *     (GTX-A 의 '수서~동탄' 조각 + gtx-a-pyeongtaek 의 '동탄~평택지제' 조각을 동탄에서 이어 한 LineString 으로).
 * 역: 수서·동탄·평택지제 기존 역의 lines 에만 추가하고 좌표·이름은 바꾸지 않는다.
 * 실행: node data/add_srt_suseo.js   (이미 있으면 아무것도 안 한다)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LP = path.join(ROOT, 'data/lines.geojson');
const SP = path.join(ROOT, 'data/stations.geojson');
const MP = path.join(ROOT, 'data/line-membership.json');

const ID = 'srt-suseo-pyeongtaek';
const NAME_KO = 'SRT(수서고속선)';
const NAME_EN = 'SRT (Suseo High-Speed Railway)';
// SR 공식 색 미확인 — 임시 자주색(GTX-A #9A6292 · KTX #C62828 와 구분), note 에 '색 임시' 명시
const COLOR = '#7B2D5B';
const STOP_SPECS = [
  ['st-2346858840', '수서'],
  ['st-5535381367', '동탄'],
  ['st-3406450397', '평택지제'],
];

const hav = (a, b) => {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, x)));
};

const nearKm = (p, coords) => {
  let best = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1];
    const [bx, by] = coords[i];
    const dx = bx - ax;
    const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, hav(p, [ax + dx * t, ay + dy * t]));
  }
  return best;
};

const lengthKm = coords => {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += hav(coords[i - 1], coords[i]);
  return s;
};

const lines = JSON.parse(fs.readFileSync(LP, 'utf8'));
if (lines.features.some(f => f.properties.id === ID)) {
  console.log('이미 있음:', ID);
  process.exit(0);
}

const stations = JSON.parse(fs.readFileSync(SP, 'utf8'));
const resolved = STOP_SPECS.map(([sid, name]) => {
  const f = stations.features.find(s => s.properties.id === sid);
  if (!f || f.properties.name_ko !== name) throw new Error(`역 확인 실패: ${sid} (${name})`);
  return f;
});
const [suseo, dongtan, jije] = resolved;
const pSuseo = suseo.geometry.coordinates;
const pDongtan = dongtan.geometry.coordinates;
const pJije = jije.geometry.coordinates;

// 1) GTX-A 에서 수서~동탄 조각 선택 및 방향 정렬(수서 → 동탄)
const gtxA = lines.features.find(f => f.properties.id === 'great-train-express-line-a');
const gtxP = lines.features.find(f => f.properties.id === 'gtx-a-pyeongtaek');
if (!gtxA || !gtxP) throw new Error('수서평택고속선 원본 노선(great-train-express-line-a / gtx-a-pyeongtaek)을 못 찾음');

const aParts = gtxA.geometry.type === 'LineString' ? [gtxA.geometry.coordinates] : gtxA.geometry.coordinates;
let seg1 = aParts
  .map(c => ({ c, score: Math.min(hav(c[0], pSuseo), hav(c[c.length - 1], pSuseo)) + Math.min(hav(c[0], pDongtan), hav(c[c.length - 1], pDongtan)) }))
  .sort((x, y) => x.score - y.score)[0].c.map(pt => pt.slice(0, 2));
if (hav(seg1[0], pSuseo) > hav(seg1[seg1.length - 1], pSuseo)) seg1.reverse();

// 2) GTX-A 평택 연장에서 동탄~평택지제 조각 선택 및 방향 정렬(동탄 → 평택지제)
const pParts = gtxP.geometry.type === 'LineString' ? [gtxP.geometry.coordinates] : gtxP.geometry.coordinates;
let seg2 = pParts[0].map(pt => pt.slice(0, 2));
if (hav(seg2[0], pDongtan) > hav(seg2[seg2.length - 1], pDongtan)) seg2.reverse();

const joinGap = hav(seg1[seg1.length - 1], seg2[0]);
if (joinGap > 1.0) throw new Error(`동탄 접속 간격이 너무 큼: ${joinGap.toFixed(2)}km`);
const coords = joinGap < 0.001 ? seg1.concat(seg2.slice(1)) : seg1.concat(seg2);

for (const st of resolved) {
  const d = nearKm(st.geometry.coordinates, coords);
  if (d > 0.5) throw new Error(`${st.properties.name_ko} 이 선형에서 ${d.toFixed(2)}km 떨어짐`);
}

lines.features.push({
  type: 'Feature',
  properties: {
    id: ID,
    name_ko: NAME_KO,
    name_en: NAME_EN,
    color: COLOR,
    category: 'ktx',
    status: 'open',
    variants: 1,
    opened: '2016-12-09 (수서~평택지제)',
    operator: '에스알(SR)',
    stops: [resolved.map(f => f.properties.name_ko)],
    stops_source: 'official',
    note: '수서~평택지제 고속선 구간 · 평택지제 뒤는 경부·호남고속선으로 부산·목포까지(지방 구간은 다음 묶음) · 색 임시 · 선형: OpenStreetMap(ODbL) 수서평택고속선 선로 재사용(GTX-A 수서~동탄 + GTX-A 평택 연장)',
    coord_source: 'osm',
    coord_method: 'own-align',
  },
  geometry: { type: 'LineString', coordinates: coords },
});

for (const st of resolved) {
  const ls = st.properties.lines || (st.properties.lines = []);
  if (!ls.includes(ID)) ls.push(ID);
}

fs.writeFileSync(LP, JSON.stringify(lines));
fs.writeFileSync(SP, JSON.stringify(stations));

// data/line-membership.json 갱신 (개통 노선 요약 수치 재계산 포함 — tests/membership.test.js 일치)
const raw = fs.readFileSync(MP, 'utf8');
const crlf = raw.includes('\r\n');
const m = JSON.parse(raw);
const ind = (raw.replace(/\r/g, '').match(/\n( +)"/) || [, ''])[1].length;
m.lines[ID] = {
  name: NAME_KO,
  status: 'open',
  stations: resolved.length,
  confirmed: resolved.length,
  sources: ['osm-geometry'],
  unconfirmed: [],
  provisional: false,
  partial: false,
  gap_reason: '',
};
const all = Object.values(m.lines);
const open = all.filter(v => v.status === 'open');
const openPairs = open.reduce((a, v) => a + v.stations, 0);
const openConf = open.reduce((a, v) => a + v.confirmed, 0);
m.summary = {
  lines: all.length,
  open_lines: open.length,
  open_pairs: openPairs,
  open_confirmed: openConf,
  open_confirmed_pct: openPairs ? Math.round((openConf / openPairs) * 1000) / 10 : 0,
  open_lines_all_confirmed: open.filter(v => v.confirmed === v.stations).length,
};
let txt = JSON.stringify(m, null, ind);
if (raw.replace(/\r/g, '').endsWith('\n')) txt += '\n';
if (crlf) txt = txt.replace(/\n/g, '\r\n');
fs.writeFileSync(MP, txt);

console.log(`추가: ${ID} (${NAME_KO}) · 역 ${resolved.length}곳 · 선 길이 ${lengthKm(coords).toFixed(1)}km · 동탄 접속 ${(joinGap * 1000).toFixed(0)}m`);
console.log(`노선 ${lines.features.length}개, 역 ${stations.features.length}개`);
