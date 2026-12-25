/* 교통 순위표 자료 — data/rank.json
 *
 * 실행: node data/build_access.js && node data/build_rank.js
 *
 * access.json 은 '노선별 역 ID' 단위다 (2호선 강남과 신분당선 강남이 따로).
 * 순위표는 사람이 읽는 표이므로 '같은 이름 + 가까운 자리(0.6km 안)' 역을 한 줄로 묶고,
 * 거점마다 묶음 안에서 가장 빠른 값을 쓴다. 지역(시·도, 시·군·구)을 붙여 서울/수도권/전국으로 거른다.
 *
 * 순위·점수 계산은 화면(rank.html)이 한다 — 기준(평균·CBD/YBD/GBD 중시)을 바꿀 때마다 다시 매겨야 해서.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const access = read('data/access.json');
// 연도별 CBD·YBD·GBD (build_access.js 가 따로 쓴다 — access.json 을 가볍게 두려고)
const yearsDoc = read('data/_access_years.json');
const stations = read('data/stations.geojson').features;
const lines = read('data/lines.geojson').features;
const dong = read('data/_station_dong.json');
const region = read('data/station-region.json');

const CORE = ['cbd', 'ybd', 'gbd'];
const idx = CORE.map(c => access.destinations.findIndex(d => d.id === c));
if (idx.some(i => i < 0)) throw new Error('access.json 에 CBD·YBD·GBD 가 없다');

const hav = (lng1, lat1, lng2, lat2) => {
  const R = 6371, r = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
const SIDO_SHORT = {
  '서울특별시': '서울', '경기도': '경기', '인천광역시': '인천', '부산광역시': '부산', '대구광역시': '대구',
  '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종',
  '강원특별자치도': '강원', '강원도': '강원', '충청북도': '충북', '충청남도': '충남', '전북특별자치도': '전북',
  '전라북도': '전북', '전라남도': '전남', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주',
};
const short = s => SIDO_SHORT[s] || (s ? s.slice(0, 2) : '');

// --- 역 → 지역 ----------------------------------------------------------
// 1) 동명역 지역 자료(역 ID 기준)  2) 역-법정동 자료에서 이름이 하나뿐인 역  3) 가장 가까운 '지역 아는 역'
const byId = new Map(stations.map(f => [f.properties.id, f]));
const regionOf = new Map();
for (const [id, v] of Object.entries(region.stations || {})) {
  if (v.sido) regionOf.set(id, { sido: short(v.sido), sgg: v.sgg || '' });
}
const dongByName = new Map();
for (const d of dong) {
  if (!d || !d.name || !d.sido) continue;
  if (!dongByName.has(d.name)) dongByName.set(d.name, []);
  dongByName.get(d.name).push(d);
}
for (const f of stations) {
  const id = f.properties.id;
  if (regionOf.has(id)) continue;
  const c = dongByName.get(f.properties.name_ko);
  if (!c) continue;
  const sidos = new Set(c.map(x => x.sido));
  if (sidos.size === 1) {
    const sggs = new Set(c.map(x => x.sgg));
    regionOf.set(id, { sido: short(c[0].sido), sgg: sggs.size === 1 ? c[0].sgg : '' });
  }
}
// 가까운 역으로 추정했을 때 시·도 경계에서 틀린 역 (2026-11-12 눈으로 확인) — 이름으로 바로잡는다
const FIX = {
  '까치울': ['경기', '부천시'], '대장': ['경기', '부천시'], '갈매': ['경기', '구리시'],
  '걸포북변': ['경기', '김포시'], '사우': ['경기', '김포시'], '풍무': ['경기', '김포시'],
};
for (const f of stations) {
  const fx = FIX[f.properties.name_ko];
  const [x, y] = f.geometry.coordinates;
  if (fx && y > 37.3 && y < 37.8 && x > 126.5 && x < 127.3) regionOf.set(f.properties.id, { sido: fx[0], sgg: fx[1] });
}
const known = stations.filter(f => regionOf.has(f.properties.id) && !FIX[f.properties.name_ko]);
let guessed = 0;
for (const f of stations) {
  const id = f.properties.id;
  if (regionOf.has(id)) continue;
  const [x, y] = f.geometry.coordinates;
  let best = null, bd = Infinity;
  for (const k of known) {
    const [kx, ky] = k.geometry.coordinates;
    const d = hav(x, y, kx, ky);
    if (d < bd) { bd = d; best = k; }
  }
  // 15km 넘게 떨어진 역만 있으면 모른다고 둔다 (멀리 있는 역의 시·도를 빌려 오면 틀린다)
  if (best && bd <= 15) { regionOf.set(id, { sido: regionOf.get(best.properties.id).sido, sgg: '', guess: true }); guessed++; }
}

// --- 같은 이름·같은 자리 묶기 -------------------------------------------
const ids = Object.keys(access.stations).filter(id => byId.has(id));
const groups = [];
for (const id of ids) {
  const f = byId.get(id);
  const [x, y] = f.geometry.coordinates;
  let g = groups.find(g => g.name === f.properties.name_ko && hav(x, y, g.lng, g.lat) <= 0.6);
  if (!g) { g = { name: f.properties.name_ko, lng: x, lat: y, ids: [] }; groups.push(g); }
  g.ids.push(id);
}

const lineMeta = new Map(lines.map(l => [l.properties.id, l.properties]));
const usedLines = new Set();
// 묶음 안 역들 중 가장 빠른 값 (CBD·YBD·GBD 셋)
const pick = (g, get) => [0, 1, 2].map(k => {
  let v = null;
  for (const id of g.ids) { const arr = get(yearsDoc.stations[id] || {}) || []; const t = arr[k]; if (t != null && (v == null || t < v)) v = t; }
  return v;
});
const rows = groups.map(g => {
  const best = key => idx.map(i => {
    let v = null;
    for (const id of g.ids) {
      const t = access.stations[id][key][i];
      if (t != null && (v == null || t < v)) v = t;
    }
    return v;
  });
  const ls = new Set();
  g.ids.forEach(id => (byId.get(id).properties.lines || []).forEach(l => { if (lineMeta.has(l)) ls.add(l); }));
  ls.forEach(l => usedLines.add(l));
  const rg = g.ids.map(id => regionOf.get(id)).find(Boolean) || { sido: '', sgg: '' };
  return {
    n: g.name,
    id: g.ids[0],
    r: rg.sido, g: rg.sgg,
    l: Array.from(ls),
    now: best('now'),
    aft: best('after'),
    // 연도별 CBD·YBD·GBD (access.json y) — 묶음 안 가장 빠른 값
    y: Object.fromEntries((yearsDoc.years || []).map(yr => [yr, pick(g, s => (s.y || {})[yr])])),
    // ⏱ 출퇴근 배차 포함 (지금 / 개통 후 / 연도별)
    now_w: pick(g, s => (s.w || {}).now),
    aft_w: pick(g, s => (s.w || {}).aft),
    y_w: Object.fromEntries((yearsDoc.years || []).map(yr => [yr, pick(g, s => ((s.w || {}).y || {})[yr])])),
  };
}).filter(r => r.aft.filter(v => v != null).length >= 2);

// 기본 시나리오(순위 기준)는 '2031년까지 개통' 하나 — 홈 카드·떡상 패널·순위표·타일 지도가 모두 이 값을 기본으로 쓴다.
// 전체 개통(시기 미정 포함)은 켜는 옵션. 바꾸려면 회장님 결정 (CLAUDE.md 3-1).
// 개통 연도는 lines.geojson open_year 하나뿐 (build_access.js openYear 와 같은 방식). 설명 글(opened)에서 뽑지 않는다.
function openYear(p) {
  if (!('open_year' in p)) throw new Error('open_year 없는 미개통 노선: ' + p.id + ' — node data/plan_status.js 먼저');
  return p.open_year == null ? null : +p.open_year;
}
const DEFAULT_YEAR = access.default_year;
if (DEFAULT_YEAR == null) throw new Error('access.json 에 default_year 없음 — node data/build_access.js 먼저');
if (!(yearsDoc.years || []).includes(DEFAULT_YEAR)) throw new Error('기본 시나리오 연도 ' + DEFAULT_YEAR + ' 가 연도 단계에 없음');
const doc = {
  updated: access.updated,
  default_year: DEFAULT_YEAR,
  basis: '역에서 CBD·YBD·GBD 까지 걸리는 시간(분)과 개통 연도별 값. 공개 자료를 바탕으로 한 추정값.',
  dest: ['CBD', 'YBD', 'GBD'],
  years: yearsDoc.years || [],
  year_lines: yearsDoc.year_lines || {},
  year_stages: yearsDoc.year_stages || {},
  undated_lines: yearsDoc.undated_lines || [],
  lines: Object.fromEntries(Array.from(usedLines).map(l => {
    const p = lineMeta.get(l);
    const open = !p.status || p.status === 'open';
    return [l, { n: p.name_ko, c: p.color, s: p.status, o: open ? undefined : (p.opened || ''), y: open ? undefined : openYear(p) }];
  })),
  rows,
};
// 노선이 아닌 '정차 단계'(js/route.js STOP_STAGES)도 연도 칩에 이름이 나오게 — 2028 '개통:' 줄이 비지 않게 (11-15)
// y(개통 연도)는 정차 단계 연도(_access_years.json year_stages)에서 채운다
const STAGE_META = { 'gtx-a-samseong-stop': { n: 'GTX-A 삼성역 정차', c: '#9A6292', s: 'construction', o: '2028년 10월 목표보다 늦어짐, 새 날짜 미정 (2027 개통 땐 무정차 통과)' } };
Object.entries(doc.year_stages).forEach(([yr, ids]) => ids.forEach(id => { if (!doc.lines[id] && STAGE_META[id]) doc.lines[id] = Object.assign({}, STAGE_META[id], { y: +yr }); }));
fs.writeFileSync(path.join(ROOT, 'data/rank.json'), JSON.stringify(doc));
const bySido = {};
rows.forEach(r => { bySido[r.r || '?'] = (bySido[r.r || '?'] || 0) + 1; });
console.log(`rank.json: ${rows.length}줄 (역 ID ${ids.length}개 묶음), 지역 추정 ${guessed}역, 노선 ${usedLines.size}개`);
console.log('지역별', JSON.stringify(bySido));
console.log('크기', (fs.statSync(path.join(ROOT, 'data/rank.json')).size / 1024).toFixed(0) + 'KB');

// 첫 화면 사이드바 'TOP 3' 용 작은 파일 (뮤즈 5-② 시안 C, 2026-11-13) — rank.json(약 470KB)을 첫 화면마다 받지 않으려고
// 떡상 패널과 같은 기준: 평균 기준 · 수도권 · 기본 연도(떡상 역의 80% 가 나오는 첫 해) · 많이 오르는 순(신규 역 제외)
{
  global.RankTable = require(path.join(ROOT, 'js/rank.js'));
  const RP = require(path.join(ROOT, 'js/rocket-panel.js'));
  const year = RP.Logic.defaultYear(doc);
  const res = global.RankTable.compute(doc, { weight: 'avg', region: 'capital', at: year });
  const top = global.RankTable.sortRows(res.rows.filter(r => !r.isNew && r.change > 0), 'rise').slice(0, 3).map(r => {
    const nl = (r.lines || []).filter(l => doc.lines[l] && doc.lines[l].s !== 'open');
    const meta = nl.length ? doc.lines[nl[0]] : null;
    return { id: r.id, n: r.name, ch: r.change, now: r.now.rank, aft: r.aft.rank, line: meta ? meta.n : '', c: meta ? meta.c : '', y: meta && meta.y != null ? meta.y : null };
  });
  const out = { updated: doc.updated, year, total: res.total, basis: '평균(도심·여의도·강남) 기준 수도권 순위가 개통 후 가장 많이 오르는 역 — 교통 접근성 순위이며 집값 예측이 아님', top };
  fs.writeFileSync(path.join(ROOT, 'data/rank-top.json'), JSON.stringify(out));
  console.log('rank-top.json:', year, top.map(t => t.n + '▲' + t.ch).join(' '));

  // 역 상세 순위 — 홈 카드·떡상 패널과 같은 기준(평균 · 기본 연도 · 배차 넣기 끔). 수도권 역은 수도권 안 순위, 그 밖은 전국 순위.
  // 역 상세가 rank.json(약 470KB)을 받지 않게 작은 파일로 따로 둔다. 묶음(같은 이름·같은 자리) 안 역 id 모두에 같은 값.
  const cap = global.RankTable.compute(doc, { weight: 'avg', region: 'capital', at: year });
  const nat = global.RankTable.compute(doc, { weight: 'avg', region: 'all', at: year });
  const idsOf = new Map(groups.map(g => [g.ids[0], g.ids]));
  const by = {};
  nat.rows.forEach(r => { if (r.aft.rank != null) (idsOf.get(r.id) || [r.id]).forEach(id => { by[id] = [r.aft.rank, 'n']; }); });
  cap.rows.forEach(r => { if (r.aft.rank != null) (idsOf.get(r.id) || [r.id]).forEach(id => { by[id] = [r.aft.rank, 'c']; }); });
  // 역 수(1,249 = stations.geojson 역 id)와 순위 역 수가 왜 다른지 화면이 밝히도록 — 순위 밖 역 수도 여기서 센다
  const unranked = stations.filter(f => !by[f.properties.id]).length;
  const rs = { updated: doc.updated, year, total: { c: cap.total, n: nat.total }, stations: stations.length, unranked,
    basis: '평균(도심·여의도·강남) 기준 개통 후 순위 — 수도권 역(c)은 수도권 안, 그 밖(n)은 전국. 홈 카드·떡상 패널과 같은 계산(js/rank.js)', by };
  fs.writeFileSync(path.join(ROOT, 'data/rank-station.json'), JSON.stringify(rs));
  console.log('rank-station.json:', Object.keys(by).length + '역, 수도권 ' + cap.total + ' · 전국 ' + nat.total);
}
