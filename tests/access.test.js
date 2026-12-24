/* 도심 접근성 테스트 — 의존성 없이 실행: node tests/access.test.js
 *
 * data/access.json 은 route.js 로 만든 파생 데이터다. 원본(선형·역·환승시간)이
 * 바뀌면 조용히 낡는다. 그래서 여기서 '지금 계산한 값'과 '파일에 적힌 값'을
 * 대조한다 — 이게 이 파일의 핵심이다.
 *
 * 그리고 순위·단축폭이 말이 되는지, 실제 공표 소요시간과 크게 어긋나지 않는지도
 * 함께 고정한다. 시간 모델은 추정이므로 ±45% 를 허용하되, 그보다 벌어지면
 * 표정속도 표가 망가진 것으로 본다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const lines = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lines.geojson'), 'utf8'));
const stations = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stations.geojson'), 'utf8'));
const transfers = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/transfer-times.json'), 'utf8'));
const access = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/access.json'), 'utf8'));

const rsrc = fs.readFileSync(path.join(ROOT, 'js/route.js'), 'utf8')
  .replace('const RouteFinder', 'globalThis.RouteFinder');
const rctx = vm.createContext({ console, Math, Map, Set, Array, Object, JSON, Infinity });
vm.runInContext(rsrc, rctx);
const RF = rctx.RouteFinder;
RF.buildGraph(lines.features, stations.features);
RF.loadTransfers(transfers);
RF.loadHeadways(JSON.parse(fs.readFileSync(path.join(ROOT, "data/headways.json"), "utf8")));   // build_access.js 와 같게 (11-15: 드문 열차·방향별 배차)

let pass = 0, fail = 0;
const fails = [];
function check(name, ok, detail) {
  if (ok) { pass++; return; }
  fail++; fails.push(name + (detail ? '  (' + detail + ')' : ''));
}
function section(t) { console.log('\n[' + t + ']'); }

function hav(lng1, lat1, lng2, lat2) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lng2 - lng1) * r;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
// 이름 + 기준 좌표로 역을 고른다. '시청' 은 서울에도 부산에도 있다.
function idAt(name, lat, lng) {
  let best = null, bd = Infinity;
  for (const f of stations.features) {
    if (f.properties.name_ko !== name) continue;
    const [x, y] = f.geometry.coordinates;
    const d = hav(lng, lat, x, y);
    if (d < bd) { bd = d; best = f; }
  }
  return best ? best.properties.id : null;
}

// ── 1. 파일 모양 ────────────────────────────────────────────────
section('access.json 모양');
check('거점이 5곳', access.destinations.length === 5, String(access.destinations.length));
check('거점 id 가 겹치지 않는다',
  new Set(access.destinations.map(d => d.id)).size === access.destinations.length);
check('수록 역이 1,000개 이상', Object.keys(access.stations).length > 1000,
  String(Object.keys(access.stations).length));
check('기준(updated)이 적혀 있다', /^\d{4}-\d{2}-\d{2}$/.test(access.updated || ''), access.updated);
check('추정값이라는 설명이 있다', /추정/.test(access.basis || ''));

// 거점 역이 엉뚱한 도시로 잡히지 않았는지. '시청' 오매칭이 실제로 있었다.
const byId = new Map(stations.features.map(f => [f.properties.id, f]));
const EXPECT_CITY = { cbd: [37.56, 126.97], ybd: [37.52, 126.92], gbd: [37.49, 127.02],
  seoul: [37.55, 126.97], pangyo: [37.39, 127.11] };
for (const d of access.destinations) {
  const f = byId.get(d.station_id);
  check('거점 "' + d.id + '" 의 역이 데이터에 있다', !!f);
  if (!f) continue;
  const [x, y] = f.geometry.coordinates;
  const e = EXPECT_CITY[d.id];
  check('거점 "' + d.id + '" 이 수도권에 있다', hav(x, y, e[1], e[0]) < 15,
    hav(x, y, e[1], e[0]).toFixed(0) + 'km');
}

// ── 2. 값의 범위 ────────────────────────────────────────────────
section('값의 범위');
let neg = 0, weird = 0, worse = 0, allNull = 0, n = 0;
for (const id of Object.keys(access.stations)) {
  const r = access.stations[id];
  if (!Array.isArray(r.now) || !Array.isArray(r.after)) { weird++; continue; }
  if (r.now.length !== 5 || r.after.length !== 5) { weird++; continue; }
  if (r.after.every(v => v == null)) { allNull++; continue; }
  for (let i = 0; i < 5; i++) {
    const a = r.now[i], b = r.after[i];
    if ((a != null && (a < 0 || a > 600)) || (b != null && (b < 0 || b > 600))) neg++;
    // 개통으로 느려지는 일은 없어야 한다. 있으면 선형·속도표가 깨진 신호다.
    // 새 역 정차(창릉·삼성)가 생기면 그 구간을 지나던 열차가 서므로 정차 손실(1.79분 → 반올림 2분)만큼은 느려질 수 있다 (11-15)
    if (a != null && b != null && b > a + 2) worse++;
    if (a != null && !Number.isInteger(a)) weird++;
    n++;
  }
}
check('배열 길이가 5로 맞는다', weird === 0, weird + '건');
check('값이 0~600분 정수다', neg === 0, neg + '건');
check('도달 불가(null)만 있는 역은 싣지 않는다', allNull === 0, allNull + '건');
check('개통 후가 지금보다 정차 손실(2분) 넘게 느린 역이 없다', worse === 0, worse + '건');

// ── 3. 원본과 같은가 (낡음 방지) ────────────────────────────────
section('route.js 로 다시 계산한 값과 같은가');
// 표본 24역 — 무작위 대신 전국에 고루 퍼지도록 손으로 고른다.
const SAMPLE = [
  ['강남', 37.4979, 127.0276], ['여의도', 37.5219, 126.9245], ['시청', 37.5657, 126.9770],
  ['서울', 37.5547, 126.9707], ['판교', 37.3948, 127.1112], ['수원', 37.2660, 127.0000],
  ['인천', 37.4700, 126.7000], ['부산', 35.1160, 129.0400], ['동탄', 37.2000, 127.0960],
  ['일산', 37.6600, 126.7700], ['노원', 37.6550, 127.0610], ['춘천', 37.8850, 127.7170],
  ['강릉', 37.7650, 128.8990], ['대구', 35.8760, 128.5960], ['광주송정', 35.1370, 126.7900],
  ['대전', 36.3320, 127.4340], ['청량리', 37.5800, 127.0470], ['영등포', 37.5150, 126.9070],
  ['김포공항', 37.5620, 126.8010], ['의정부', 37.7380, 127.0460], ['평택', 36.9910, 127.0850],
  ['천안', 36.8100, 127.1470], ['원주', 37.3160, 127.9230], ['목포', 34.7920, 126.3880],
];
let stale = 0, checked = 0;
// v383 규칙: '전체' 값은 마지막 정차 단계 뒤 연도(2031·2032·2035) 값보다 길 수 없다 — 연도별로 직접 다시 계산해 맞댄다
const lineFeats = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/lines.geojson'), 'utf8')).features;
const lateAllows = [2031, 2032, 2035].map(y => new Set(lineFeats.filter(f => f.properties.status !== 'open' && f.properties.open_year != null && +f.properties.open_year <= y).map(f => f.properties.id)
  .concat(RF.stopStages().filter(s => s.year != null && s.year <= y).map(s => s.by))));
for (const [name, lat, lng] of SAMPLE) {
  const id = idAt(name, lat, lng);
  if (!id || !access.stations[id]) continue;
  const nowMap = RF.allTimesFrom(id, { openOnly: true, noWait: false });
  const aftMap = RF.allTimesFrom(id, { openOnly: false, noWait: false });
  // 바닥값 = 개통 후에도 남는 지금 길 (정차 단계를 모두 넣은 지금 노선) — build_access.js 와 같은 규칙 (11-15)
  const stages = new Set(RF.stageIds ? RF.stageIds() : []);
  const baseMap = stages.size ? RF.allTimesFrom(id, { openOnly: true, allow: stages, noWait: false }) : nowMap;
  const lateMaps = lateAllows.map(allow => RF.allTimesFrom(id, { openOnly: true, allow, noWait: false }));
  access.destinations.forEach((d, i) => {
    // 업무지구 묶음(member_ids) 안 가장 빠른 값, 개통 후는 지금보다 길지 않게 — build_access.js 와 같은 규칙
    const best = m => { let v = null; for (const x of (d.member_ids || [d.station_id])) { const t = m.get(x); if (t != null && (v == null || t < v)) v = t; } return v; };
    const wantNow = best(nowMap);
    const wantAft0 = best(aftMap);
    const f0 = best(baseMap), cap = wantNow == null ? null : wantNow + 2 * stages.size;   // 정차 손실 상한 (build_access STAGE_LOSS)
    const floor = f0 == null ? cap : (cap == null ? f0 : Math.min(f0, cap));
    const all = [wantAft0, floor].concat(lateMaps.map(best)).filter(v => v != null);
    const wantAft = all.length ? Math.min(...all) : null;
    const got = access.stations[id];
    if (got.now[i] !== wantNow || got.after[i] !== wantAft) {
      stale++;
      if (stale <= 3) {
        console.log('    불일치 ' + name + ' → ' + d.id +
          ': 파일 ' + got.now[i] + '/' + got.after[i] +
          ' vs 계산 ' + wantNow + '/' + wantAft);
      }
    }
    checked++;
  });
}
check('표본 ' + checked + '쌍이 모두 일치', stale === 0,
  stale + '건 — node data/build_access.js 로 다시 만들 것');

// ── 4. 실제 공표 소요시간과의 오차 ──────────────────────────────
section('공표 소요시간과의 오차 (±45% 이내)');
// [출발, 도착, 공표 소요시간(분)] — 수도권 통근 + KTX 장거리
const TRUTH = [
  ['강남', 37.4979, 127.0276, '시청', 37.5657, 126.9770, 25],
  ['수원', 37.2660, 127.0000, '강남', 37.4979, 127.0276, 48],
  ['춘천', 37.8850, 127.7170, '서울', 37.5547, 126.9707, 78],
  ['강릉', 37.7650, 128.8990, '서울', 37.5547, 126.9707, 114],
  ['부산', 35.1160, 129.0400, '서울', 37.5547, 126.9707, 160],
  ['목포', 34.7920, 126.3880, '서울', 37.5547, 126.9707, 145],
  ['인천', 37.4700, 126.7000, '서울', 37.5547, 126.9707, 68],
  ['동탄', 37.2000, 127.0960, '강남', 37.4979, 127.0276, 35],
  ['판교', 37.3948, 127.1112, '강남', 37.4979, 127.0276, 17],
  ['천안', 36.8100, 127.1470, '서울', 37.5547, 126.9707, 95],
  ['노원', 37.6550, 127.0610, '시청', 37.5657, 126.9770, 32],
];
let worst = 0, worstName = '';
for (const [an, alat, alng, bn, blat, blng, truth] of TRUTH) {
  const a = idAt(an, alat, alng), b = idAt(bn, blat, blng);
  if (!a || !b) { check(an + '→' + bn + ' 역을 찾음', false); continue; }
  // 앱이 보여 주는 후보 중 가장 빠른 값 — '최적'은 환승마다 4분을 더 얹어 고르므로(환승 피하기) 더 빠른 길이 있으면
  // 그 탭에 '최단' 표시가 붙는다(R6). 2026-11-14 2호선 왕십리–한양대·신당–상왕십리 연결을 공식 자료대로 고친 뒤
  // 강남→시청 '최적'은 2호선 직통 40분, 더 빠른 신분당·3호선 34분은 '최단' 후보로 나온다.
  const r = RF.findRoute(a, b, { openOnly: true });
  const r0 = RF.findRoute(a, b, { openOnly: true, transferPenalty: 0 });
  const m = [r, r0].filter(Boolean).reduce((x, y) => Math.min(x, y.minutes), Infinity);
  const err = m == null ? 1 : Math.abs(m / truth - 1);
  if (err > worst) { worst = err; worstName = an + '→' + bn; }
  check(an + '→' + bn + ' 오차 45% 이내 (' + m + '분 / 실제 ' + truth + '분)', err <= 0.45,
    Math.round(err * 100) + '%');
}
console.log('    최대 오차 ' + Math.round(worst * 100) + '% (' + worstName + ')');

// ── 5. 순위·단축 계산 (js/access.js) ────────────────────────────
section('js/access.js 계산');
const asrc = fs.readFileSync(path.join(ROOT, 'js/access.js'), 'utf8')
  .replace('const StationAccess', 'globalThis.StationAccess');
const actx = vm.createContext({ console, Math, Map, Set, Array, Object, JSON, Infinity });
vm.runInContext(asrc, actx);
const SA = actx.StationAccess;
check('파일을 읽어들인다', SA.setDoc(access) === true);

const gangnam = idAt('강남', 37.4979, 127.0276);
const g = SA.of(gangnam);
check('강남 기록이 나온다', !!g);
check('강남→강남은 0분', g && g.rows.find(r => r.id === 'gbd').after === 0);
check('순위 자료 없으면 순위 없음 (화면이 따로 세지 않음)', g && g.rank === null, g && JSON.stringify(g.rank));
const rankDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/rank-station.json'), 'utf8'));
check('순위 자료(rank-station.json)를 읽어들인다', SA.setRanks(rankDoc) === true);
const g2 = SA.of(gangnam);
check('순위가 매겨진다 (수도권 · 기본 연도)', !!(g2 && g2.rank && g2.rank.scope === 'c' && g2.rank.year === rankDoc.year), g2 && JSON.stringify(g2.rank));
check('순위는 전체 수보다 작거나 같다', g2 && g2.rank.rank <= g2.rank.total);
// 수도권 675역 중 2031년 기준 — 강남은 상위 10% 안 (11-18: 62위)
check('강남이 수도권 상위 10% 안에 든다', g2 && g2.rank.rank / g2.rank.total <= 0.1, g2 && g2.rank.rank + '/' + g2.rank.total);
check('3대 업무지구 평균이 계산된다', g && g.score.after != null && g.score.after < 40,
  g && g.score.after);

// 2026-11-11: 선 조각 끝에 이웃 역이 붙어 생긴 0km 연결(142개)이 다시 생기지 않게.
{
  const adjm = RF.adjacency();
  const co = id => RF.stationById(id).geometry.coordinates;
  const R = 6371, rad = x => x * Math.PI / 180;
  const hv = (a, b) => { const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  let bad = 0, ex = '';
  for (const [u, es] of adjm) for (const e of es) {
    if (e.walk || !e.lineId || e.officialMin != null) continue;
    if (e.distKm < hv(co(u), co(e.to)) - 1e-6) { bad++; if (!ex) ex = e.lineId + ' ' + u + '→' + e.to + ' ' + e.distKm.toFixed(2) + 'km'; }
  }
  check('노선 연결 거리가 두 역 직선거리보다 짧은 것 0개', bad === 0, bad + '개 ' + ex);
  const hd = stations.features.find(f => f.properties.name_ko === '홍대입구' && f.properties.lines.includes('seoul-subway-line-2'));
  const gn = stations.features.find(f => f.properties.name_ko === '강남' && f.properties.lines.includes('seoul-subway-line-2'));
  const hr = RF.findRoute(hd.properties.id, gn.properties.id, { openOnly: true });
  // 회장님 실측(2026-11-11): 광운대→시청 1호선 27분, 광운대→서울역 30분. 공식 역간 시간(서울교통공사) 적용 후 ±2분
  const L1 = 'seoul-metropolitan-subway-line-1';
  const kw = stations.features.find(f => f.properties.name_ko === '광운대' && f.properties.lines.includes(L1));
  for (const [nm, truth] of [['시청', 27], ['서울', 30]]) {
    const to = stations.features.find(f => f.properties.name_ko === nm && f.properties.lines.includes(L1));
    const rr = RF.findRoute(kw.properties.id, to.properties.id, { openOnly: true });
    check('광운대→' + nm + ' 실측 ' + truth + '분 ±2', rr && Math.abs(rr.minutes - truth) <= 2, rr && rr.minutes + '분');
  }
  check('홍대입구→강남 최단시간 = 2호선 직행 (경의중앙 우회 아님)', hr && hr.legs.length === 1 && hr.legs[0].lineId === 'seoul-subway-line-2',
    hr && hr.minutes + '분 ' + hr.legs.map(l => l.lineId).join(','));
}

// 강남은 개통 후에도 크게 안 줄어야 한다(이미 최고 접근성).
check('강남의 개통 단축폭은 작다', g && g.score.now - g.score.after <= 8,
  g && (g.score.now - g.score.after).toFixed(1) + '분');
// 수원은 GTX-C 로 크게 줄어야 한다.
const suwon = idAt('수원', 37.2660, 127.0000);
const s = SA.of(suwon);
check('수원의 개통 단축폭은 크다', s && s.score.now - s.score.after >= 10,
  s && (s.score.now - s.score.after).toFixed(1) + '분');
// 2026-11-11: route.js 의 0km '순간이동' 연결 142개를 바로잡자(홍대입구→강남 경의중앙 우회 원인) 수원의 '지금' 시간이
// 더 정확해졌고(여의도 62→54분), 순위가 458/1199(38.2%) → 484/1231(39.3%)로 거의 그대로가 됐다.
// '개통 후'에는 GTX-A·B·C·계획 노선이 다 들어가 다른 역들도 함께 빨라지기 때문 — 수원 자체는 20분 단축(위), 단축 순위 상위 20%(아래).
// 그래서 '순위가 오른다' 대신 '전체 대비 위치(백분율)가 2%p 넘게 나빠지지 않는다'로 본다.
// 지금→개통 후 순위 변화·단축 순위는 축지법 랭킹(js/rank.js, tests/rank.test.js)이 본다 — 역 상세는 기본 연도 순위 하나만
check('수원도 수도권 순위가 있다', s && s.rank && s.rank.scope === 'c', s && JSON.stringify(s.rank));
// 강남은 이미 최고 접근성이라 개통으로 줄어들 여지가 거의 없다.
// 2026-11-11: 업무지구를 묶음으로 바꾸자 강남의 3도심 단축이 0분 — 0분인 역이 많아 동점 순서에 따라 순위가 흔들린다.
// '강남보다 더 많이 줄어드는 역'의 비율로 본다(동점은 같은 자리).
{
  const gains = Object.values(access.stations).filter(v => v.now && v.after && v.now.slice(0, 3).every(x => x != null) && v.after.slice(0, 3).every(x => x != null))
    .map(v => (v.now[0] + v.now[1] + v.now[2] - v.after[0] - v.after[1] - v.after[2]) / 3);
  const gg = g ? g.score.now - g.score.after : null;
  const more = gains.filter(x => x > gg + 1e-9).length / gains.length;
  check('강남은 개통 단축 순위가 하위권 (더 많이 줄어드는 역이 50% 이상)', g && more >= 0.5, (gg != null ? gg.toFixed(1) : '') + '분, 더 많이 줄어드는 역 ' + Math.round(more * 100) + '%');
}

// 자료 없는 역은 null — 0분으로 보이면 안 된다.
check('수록되지 않은 역은 null', SA.of('st-does-not-exist') === null);

// 가장 크게 좋아지는 방향을 한 곳만 짚는다.
const gain = SA.biggestGain(suwon);
check('단축폭 최대 거점을 고른다', gain && gain.save >= 10, gain && gain.label + ' ' + gain.save);

// HTML: 표·요약·면책이 다 들어가고, 값이 없으면 없다고 말한다.
const html = SA.sectionHtml(gangnam);
check('표 머리에 지금/개통 후가 있다', /지금/.test(html) && /개통 후/.test(html));
check('추정값이라고 밝힌다', /추정/.test(html));
check('자료 없는 역은 그렇다고 말한다', /계산하지 못했습니다/.test(SA.sectionHtml('st-nope')));

// 감사 이전1 (2026-11-13): '강남까지'는 강남·역삼·선릉·삼성 중 가장 빠른 역 — 어느 역인지(g)를 자료에 남기고 화면은 '강남권'
{
  const gd = access.destinations.find(d => d.id === 'gbd');
  const nm = id => (stations.features.find(f => f.properties.id === id) || { properties: {} }).properties.name_ko;
  const withG = Object.values(access.stations).filter(r => Array.isArray(r.g)).length;
  check('모든 역에 강남권 기준 역 번호(g)가 있다', withG === Object.keys(access.stations).length, withG);
  const kw = access.stations['st-355172776'];
  check('광운대: 지금은 선정릉, 개통 후는 삼성 기준 (38→9분 — 2026-12-24 강남권에 신논현·언주·선정릉을 넣어 40→38)', kw && nm(gd.member_ids[kw.g[0]]) === '선정릉' && nm(gd.member_ids[kw.g[1]]) === '삼성' && kw.now[2] === 38 && kw.after[2] === 9, kw && kw.g);
  const sd = fs.readFileSync(path.join(ROOT, 'js/station-detail.js'), 'utf8');
  check("역 상세 칩은 '강남권까지' + 기준 역 안내", /'강남권까지'/.test(sd) && /강남·역삼·선릉·삼성·신논현·언주·선정릉 중 가장 빠른 역/.test(sd) && !/\['강남까지'/.test(sd));
}

section('개통 후 느려지는 역 — +N분과 이유 (숙제 9, D-40)');
{
  const slow = Object.entries(access.stations).filter(([, v]) => v.now.some((n, i) => n != null && v.after[i] != null && v.after[i] > n));
  check('느려지는 역마다 이유가 자료에 있다', slow.length > 0 && slow.every(([id]) => access.slower_reasons && access.slower_reasons[id]), slow.filter(([id]) => !(access.slower_reasons || {})[id]).length + '역 이유 없음');
  if (slow.length && typeof SA.sectionHtml === 'function') {
    const h = SA.sectionHtml(slow[0][0]);
    check('화면: +N분으로 보인다', /sa-slow">\+\d+분/.test(h), h.slice(0, 200));
    check('화면: 이유를 같이 적는다', /개통 후 더 걸림: /.test(h) && !!access.slower_reasons && h.includes(String(access.slower_reasons[slow[0][0]] || '').split(' · ')[0].slice(0, 10)));
  }
}

console.log('\n결과: ' + pass + '개 통과, ' + fail + '개 실패');
if (fail) {
  console.log('\n실패 목록');
  fails.forEach(f => console.log('  ✗ ' + f));
  process.exit(1);
}
