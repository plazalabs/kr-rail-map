/* 역별 '도심 접근성' 생성 — data/access.json
 *
 * 실행: node data/build_access.js          (혼자 다 계산 — 10분 넘게 걸림)
 *   빠르게: SHARD=0/3, 1/3, 2/3 을 동시에 돌린 뒤 MERGE=3 (역마다 따로 재는 계산이라 값은 같다. 2026-12-24)
 *
 * 왜 만드나
 *   이 사이트는 시세는 보여주지만 '그 역이 어디로 얼마나 빨리 닿는가'는
 *   길찾기 탭을 열어 두 역을 직접 찍어야만 알 수 있었다. 부동산에서 실제로
 *   비교하는 값은 "강남까지 몇 분"이고, 그 값이 개통으로 얼마나 줄어드는지다.
 *   역마다 미리 계산해 두면 상세 패널에서 바로 보여줄 수 있다.
 *
 * 무엇을 재나
 *   역 → 5개 거점 최단 소요시간을 두 번 잰다.
 *     now   : 지금 운행 중인 노선만 (openOnly)
 *     after : 착공·계획·구상 노선까지 전부
 *   시간 모델은 js/route.js 하나만 쓴다. 여기서 따로 구현하면 길찾기 탭의
 *   값과 상세 패널의 값이 갈라진다 (예전에 route-compare 가 그래서 갈라졌다).
 *
 * 거점은 이름으로 찾지 않고 좌표로 찾는다. '시청'은 서울에도 부산에도 있다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const lines = read('data/lines.geojson');
const stations = read('data/stations.geojson');
let transfers = null;
try { transfers = read('data/transfer-times.json'); } catch (e) { transfers = null; }

// --- route.js 를 그대로 불러 쓴다 (시간 모델의 유일한 출처) ---------------
const rsrc = fs.readFileSync(path.join(ROOT, 'js/route.js'), 'utf8')
  .replace('const RouteFinder', 'globalThis.RouteFinder');
const rctx = vm.createContext({ console, Math, Map, Set, Array, Object, JSON, Infinity });
vm.runInContext(rsrc, rctx);
const RF = rctx.RouteFinder;
const info = RF.buildGraph(lines.features, stations.features);
if (transfers) RF.loadTransfers(transfers);
// 출퇴근 배차 (data/build_headways.py — 공식 시간표로 센 값) — 떡상 랭킹 '⏱ 배차 포함' 용
RF.loadHeadways(read('data/headways.json'));

/* 거점 정의.
 * label 은 화면에 쓰는 이름, name 은 stations.geojson 의 역명.
 * lat/lng 는 '어느 도시의 동명 역인지' 를 가르는 기준점이다. */
const DESTS = [
  // 업무지구는 역 하나가 아니라 묶음이다 (2026-11-11 회장님 결정). 묶음 안에서 '가장 빨리 가는 역'의 시간을 쓴다.
  //   도심 = 시청·광화문·종각·서울역(2026-11-12 회장님 결정), 여의도 = 여의도·여의나루, 강남(테헤란로) = 강남·역삼·선릉·삼성
  //   2026-12-24 회장님 결정: 여의도에 국회의사당·샛강, 강남에 신논현·언주·선정릉을, 도심에 을지로입구를 더 넣는다. 새 역은 맨 뒤에 — g 번호가 안 밀리게
  { id: 'cbd',   name: '시청', label: 'CBD 도심(시청·광화문·종각·서울역·을지로입구)', lat: 37.5657, lng: 126.9770,
    members: [['광화문', 37.5710, 126.9768], ['종각', 37.5702, 126.9831], ['서울', 37.5547, 126.9707], ['을지로입구', 37.5660, 126.9826]] },
  { id: 'ybd',   name: '여의도', label: 'YBD 여의도(여의도·여의나루·국회의사당·샛강)', lat: 37.5219, lng: 126.9245,
    members: [['여의나루', 37.5271, 126.9329], ['국회의사당', 37.5280, 126.9180], ['샛강', 37.5174, 126.9283]] },
  { id: 'gbd',   name: '강남',  label: 'GBD 강남(강남·역삼·선릉·삼성·신논현·언주·선정릉)', lat: 37.4979, lng: 127.0276,
    members: [['역삼', 37.5006, 127.0364], ['선릉', 37.5045, 127.0490], ['삼성', 37.5089, 127.0631],
      ['신논현', 37.5043, 127.0245], ['언주', 37.5073, 127.0339], ['선정릉', 37.5102, 127.0439]] },
  { id: 'seoul', name: '서울',  label: '서울역',    lat: 37.5547, lng: 126.9707 },
  { id: 'pangyo', name: '판교', label: '판교',      lat: 37.3948, lng: 127.1112 },
];

function hav(a, b, c, d) {
  const r = Math.PI / 180;
  const dLat = (d - b) * r, dLon = (c - a) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(b * r) * Math.cos(d * r) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// 같은 이름의 역 중 기준점에 가장 가까운 것을 고른다.
function resolveStation(name, lat, lng) {
  let best = null, bestD = Infinity;
  for (const f of stations.features) {
    if (f.properties.name_ko !== name) continue;
    const [x, y] = f.geometry.coordinates;
    const d = hav(lng, lat, x, y);
    if (d < bestD) { bestD = d; best = f; }
  }
  if (!best) throw new Error('거점 역을 찾을 수 없음: ' + name);
  if (bestD > 2) throw new Error('거점 역이 2km 넘게 떨어짐: ' + name + ' (' + bestD.toFixed(1) + 'km)');
  return { id: best.properties.id, dist: bestD };
}

const dests = DESTS.map(d => {
  const s = resolveStation(d.name, d.lat, d.lng);
  // 묶음의 모든 역 ID (같은 자리 다른 노선 역도 넣는다 — 예: 2호선 강남과 신분당선 강남)
  const pts = [[d.name, d.lat, d.lng]].concat(d.members || []);
  const member_ids = [];
  for (const [n, la, ln] of pts) {
    for (const f of stations.features) {
      if (f.properties.name_ko !== n) continue;
      const [x, y] = f.geometry.coordinates;
      if (hav(ln, la, x, y) <= 1) member_ids.push(f.properties.id);
    }
  }
  return Object.assign({}, d, { station_id: s.id, member_ids });
});
// 묶음 안 가장 빠른 시간
const bestOf = (m, d) => { let v = null; for (const id of d.member_ids) { const t = m.get(id); if (t != null && (v == null || t < v)) v = t; } return v; };
// 묶음 안 어느 역이 가장 빨랐나 (member_ids 의 번호) — 화면에 '강남권(삼성) 9분'처럼 기준 역을 밝히려고 (감사 이전1, 2026-11-13)
const bestIdx = (m, d) => { let v = null, k = null; d.member_ids.forEach((id, i) => { const t = m.get(id); if (t != null && (v == null || t < v)) { v = t; k = i; } }); return k; };
const GBD_I = dests.findIndex(d => d.id === 'gbd');

// --- 연도별 개통 (2026-11-12) -------------------------------------------
// 개통 연도는 lines.geojson 의 open_year(숫자 또는 null) 하나뿐이다 (data/plan_status.js 가 정함).
// null = 시기 미정 → 연도별 단계에는 넣지 않고 '개통 후(전체)' 에만.
// 그 해까지 개통한 노선만 타고 CBD·YBD·GBD 까지 몇 분인지 — 떡상 랭킹 연도 슬라이더(rank.html)가 쓴다.
function openYear(p) {
  if (!('open_year' in p)) throw new Error('open_year 없는 미개통 노선: ' + p.id + ' — node data/plan_status.js 먼저');
  return p.open_year == null ? null : +p.open_year;
}
const unopened = lines.features.filter(f => f.properties.status && f.properties.status !== 'open');
const lineYear = {};
// 연도 단계는 수도권(서울·경기·인천 대략 범위)에 역이 있는 노선만 — 거점이 모두 수도권이라 지방 노선 개통(예: 양산선 2026)은
// 순위에 영향이 없는데도 빈 연도 단추를 만든다 (2026-11-13). 지방 노선은 '개통 후(전체)' 계산에만 들어간다.
const inCapital = c => c[0] > 126.3 && c[0] < 127.9 && c[1] > 36.85 && c[1] < 38.3;
const capitalLines = new Set();
stations.features.forEach(s => { if (inCapital(s.geometry.coordinates)) (s.properties.lines || []).forEach(l => capitalLines.add(l)); });
unopened.forEach(f => { if (capitalLines.has(f.properties.id)) lineYear[f.properties.id] = openYear(f.properties); });
// 노선은 열렸어도 역 정차가 늦는 단계 (삼성역 2028 — js/route.js STOP_STAGES). 노선 연도표에 같이 넣어야 2027 계산이 삼성 무정차가 된다.
const stageYear = {};
(RF.stopStages ? RF.stopStages() : []).forEach(s => { if (s.lid in lineYear) { lineYear[s.by] = s.year; stageYear[s.by] = s.year; } });
const YEARS = Array.from(new Set(Object.values(lineYear).filter(y => y != null))).sort((a, b) => a - b);
const DEFAULT_YEAR = 2031;
if (!YEARS.includes(DEFAULT_YEAR)) throw new Error('기본 시나리오 연도 ' + DEFAULT_YEAR + ' 가 연도 단계에 없음');
const allowOf = y => new Set(Object.keys(lineYear).filter(id => lineYear[id] != null && lineYear[id] <= y));
const CORE_IDX = ['cbd', 'ybd', 'gbd'].map(c => dests.findIndex(d => d.id === c));
// 지금 길을 없애는 정차 단계 (창릉 2030·삼성 2028 — js/route.js). 연도 계산의 바닥값을 단계가 바뀔 때 다시 잡는 데 쓴다
const STAGE_IDS = RF.stageIds ? RF.stageIds() : [];
const ALL_STAGES = new Set(STAGE_IDS);
const stagesAt = y => new Set([...allowOf(y)].filter(i => ALL_STAGES.has(i)));
const stageKey = y => [...stagesAt(y)].sort().join(',');
// 정차역 하나가 생길 때 어떤 길이든 늘 수 있는 최대치 = 정차 손실 1.79분(창릉과 같은 값, js/route.js) → 정수 분이라 2.
// 앞 해에 갈 수 있던 길은 다음 해에도 (그 역에 서느라 이만큼 늦을 뿐) 남는다 — 탐색 오차가 이보다 크게 늘리는 걸 막는다.
const STAGE_LOSS = 2;

// --- 계산 ---------------------------------------------------------------
const ids = stations.features.map(f => f.properties.id);
const out = {};
ids.forEach(id => { out[id] = { now: [], after: [] }; });

// 개통 후가 지금보다 느린 값은 새 정차(창릉·삼성) 때문일 수밖에 없다(개통은 길을 더할 뿐, 바닥값 = 정차 단계만 넣은 지금 길).
// 어느 정차 때문인지 단계 하나씩 넣어 다시 재고 그 이유를 slower_reasons 에 적는다 (D-40). 화면은 '+N분'과 이 이유를 보여 준다.
const STAGE_REASON = {
  'gtx-a-changneung': 'GTX-A 창릉역 정차 추가 — 대곡~연신내 사이에 역이 하나 늘어 그만큼 더 걸림',
  'gtx-a-samseong-stop': 'GTX-A 삼성역 정차 — 서울역~수서 사이에 역이 하나 늘어 그만큼 더 걸림',
};
const slowerReasons = {};
const slowerReasons31 = {};
const t0 = Date.now();
// SHARD=k/n: 역을 n 묶음으로 나눠 k 번째만 재고 조각 파일로 남긴다 · MERGE=n: 조각을 모아 아래 저장만 한다
const SH = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
const MERGE = +process.env.MERGE || 0;
const partFile = (k, n) => path.join(require('os').tmpdir(), `kr-access-part-${k}-of-${n}.json`);
const inputMark = require('crypto').createHash('sha1').update(['data/lines.geojson', 'data/stations.geojson', 'data/transfer-times.json', 'data/headways.json', 'js/route.js', 'data/build_access.js']
  .map(p => fs.readFileSync(path.join(ROOT, p))).join('|')).digest('hex');   // 자료·코드가 다른 옛 조각을 섞지 않게
if (MERGE) {
  const a = {}, b = {};
  for (let k = 0; k < MERGE; k++) {
    const p = JSON.parse(fs.readFileSync(partFile(k, MERGE), 'utf8'));
    if (p.mark !== inputMark) throw new Error('조각 ' + k + ' 이 지금 자료·코드로 만든 것이 아님 — SHARD 부터 다시');
    Object.assign(out, p.out); Object.assign(a, p.slower); Object.assign(b, p.slower31);
  }
  ids.forEach(id => {
    if (!out[id].w) throw new Error('계산 안 된 역: ' + id);
    if (a[id]) slowerReasons[id] = a[id];
    if (b[id]) slowerReasons31[id] = b[id];
  });
}
for (const id of MERGE ? [] : SH ? ids.filter((_, i) => i % +SH[2] === +SH[1]) : ids) {
  // 두 번의 다익스트라로 5개 거점을 한꺼번에 얻는다.
  const nowMap = RF.allTimesFrom(id, { openOnly: true, noWait: false });
  const aftMap = RF.allTimesFrom(id, { openOnly: false, noWait: false });
  // 바닥값 = '개통 후에도 남는 지금 길'. 새 역 정차(창릉·삼성)가 생기면 그 구간을 서지 않고 지나던 지금 길은 없어진다
  // (모든 열차가 선다) → 지금 값을 바닥으로 쓰면 느려진 몫이 숨는다 (11-15: 운정중앙→도심 개통 후 22분이 20분으로 남던 것).
  const aftBase = ALL_STAGES.size ? RF.allTimesFrom(id, { openOnly: true, allow: ALL_STAGES, noWait: false }) : nowMap;
  const capAft = t => t == null ? null : t + STAGE_LOSS * ALL_STAGES.size;   // 지금 길 + 정차 손실 상한
  dests.forEach(d => {
    const a = bestOf(nowMap, d);
    const b = bestOf(aftMap, d);
    const f0 = bestOf(aftBase, d), c = capAft(a);
    const f = f0 == null ? c : (c == null ? f0 : Math.min(f0, c));
    out[id].now.push(a == null ? null : a);
    // 개통은 길을 더할 뿐 빼지 않는다 — 개통 후에도 (남는) 지금 길로 갈 수 있다. 탐색이 환승이 적은 길을
    // 고르느라(환승 판단 여유분) 표시 분이 그보다 길게 나오는 경우(2026-11-11, 19역)는 그 값을 쓴다.
    out[id].after.push(b == null ? (f == null ? null : f) : (f == null ? b : Math.min(f, b)));
  });
  const slowIdx = dests.map((d, i) => i).filter(i => out[id].now[i] != null && out[id].after[i] != null && out[id].after[i] > out[id].now[i]);
  if (slowIdx.length) {
    const why = [];
    for (const s of ALL_STAGES) {
      const m = RF.allTimesFrom(id, { openOnly: true, allow: new Set([s]), noWait: false });
      if (slowIdx.some(i => { const t = bestOf(m, dests[i]); return t != null && t > out[id].now[i]; })) why.push(STAGE_REASON[s] || (s + ' 정차 추가'));
    }
    if (why.length) slowerReasons[id] = why.join(' · ');
  }
  // GBD 기준 역 번호 [지금, 개통 후] — 개통 후 값이 지금 길로 정해졌으면(같거나 지금이 빠름) 지금 번호
  if (GBD_I >= 0) {
    const gd = dests[GBD_I], na = out[id].now[GBD_I], aa = out[id].after[GBD_I];
    const gn = bestIdx(nowMap, gd), ga = bestIdx(aftMap, gd);
    out[id].g = [gn, (na != null && aa === na) ? gn : ga];
  }
  // 연도별 — 거점 5곳 전체로 계산하고 _access_years.json 의 y 는 업무지구 3곳(CORE_IDX)만 꺼낸다.
  // 개통은 길을 더할 뿐이므로 앞 해(또는 지금)보다 길면 앞 값을 쓴다.
  out[id].y = {};
  let prev = out[id].now.slice();
  let prevStage = '';
  let gbdIdx = GBD_I >= 0 ? bestIdx(nowMap, dests[GBD_I]) : null;
  for (const y of YEARS) {
    // 그 해에 정차 단계가 새로 들어오면 앞 해 값은 바닥이 될 수 없다(없어진 직행 길) → 지금 노선 + 그 해 정차로 다시 잡는다
    const sk = stageKey(y);
    if (sk !== prevStage) {
      const k = stagesAt(y).size - (prevStage ? prevStage.split(',').length : 0);   // 이 해에 새로 들어온 정차 단계 수
      const bm = RF.allTimesFrom(id, { openOnly: true, allow: stagesAt(y), noWait: false });
      const base = dests.map(d => bestOf(bm, d));
      if (GBD_I >= 0) {
        const bg = base[GBD_I], cg = prev[GBD_I] == null ? null : prev[GBD_I] + STAGE_LOSS * k;
        if (bg != null && (cg == null || bg < cg)) gbdIdx = bestIdx(bm, dests[GBD_I]);
      }
      prev = base.map((b, i) => { const c = prev[i] == null ? null : prev[i] + STAGE_LOSS * k; return b == null ? c : (c == null ? b : Math.min(b, c)); });
      prevStage = sk;
    }
    const m = RF.allTimesFrom(id, { openOnly: true, allow: allowOf(y), noWait: false });
    const v = dests.map((d, i) => {
      const t = bestOf(m, d); const p = prev[i];
      return t == null ? p : (p == null ? t : Math.min(p, t));
    });
    if (GBD_I >= 0) {
      const tg = bestOf(m, dests[GBD_I]), pg = prev[GBD_I];
      if (tg != null && (pg == null || tg < pg)) gbdIdx = bestIdx(m, dests[GBD_I]);
    }
    out[id].y[y] = CORE_IDX.map(i => v[i]);
    if (y === DEFAULT_YEAR) {
      out[id].a31 = v;
      if (GBD_I >= 0) {
        const gd = dests[GBD_I], na = out[id].now[GBD_I], a31g = v[GBD_I];
        const gn = bestIdx(nowMap, gd);
        let g31a = null;
        if (a31g != null) {
          if (na != null && a31g === na) g31a = gn;
          else if (bestOf(m, gd) === a31g) g31a = bestIdx(m, gd);
          else g31a = gbdIdx;
        }
        out[id].g31 = [gn, g31a];
      }
      const slowIdx31 = dests.map((d, i) => i).filter(i => out[id].now[i] != null && v[i] != null && v[i] > out[id].now[i]);
      if (slowIdx31.length) {
        const why = [];
        for (const s of stagesAt(DEFAULT_YEAR)) {
          const ms = RF.allTimesFrom(id, { openOnly: true, allow: new Set([s]), noWait: false });
          if (slowIdx31.some(i => { const t = bestOf(ms, dests[i]); return t != null && t > out[id].now[i]; })) why.push(STAGE_REASON[s] || (s + ' 정차 추가'));
        }
        if (why.length) slowerReasons31[id] = why.join(' · ');
      }
    }
    prev = v;
  }
  // ⏱ 출퇴근 배차 포함 — 처음 탈 때·갈아탈 때 배차 ÷ 2 를 기다린다 (지금 / 개통 후 / 연도별)
  const coreOf = m => dests.filter((d, i) => CORE_IDX.includes(i)).map(d => bestOf(m, d));
  const minOf = (t, p) => t == null ? p : (p == null ? t : Math.min(t, p));
  const wn = coreOf(RF.allTimesFrom(id, { openOnly: true, peakWait: true }));
  const wf = (ALL_STAGES.size ? coreOf(RF.allTimesFrom(id, { openOnly: true, allow: ALL_STAGES, peakWait: true })) : wn)
    .map((b, i) => { const c = wn[i] == null ? null : wn[i] + STAGE_LOSS * ALL_STAGES.size; return b == null ? c : (c == null ? b : Math.min(b, c)); });
  const wa = coreOf(RF.allTimesFrom(id, { openOnly: false, peakWait: true })).map((t, k) => minOf(t, wf[k]));
  out[id].w = { now: wn, aft: wa, y: {} };
  let pw = wn;
  let pws = '';
  for (const y of YEARS) {
    const sk = stageKey(y);
    if (sk !== pws) {
      const k = stagesAt(y).size - (pws ? pws.split(',').length : 0);
      const base = coreOf(RF.allTimesFrom(id, { openOnly: true, allow: stagesAt(y), peakWait: true }));
      pw = base.map((b, i) => { const c = pw[i] == null ? null : pw[i] + STAGE_LOSS * k; return b == null ? c : (c == null ? b : Math.min(b, c)); });
      pws = sk;
    }
    const v = coreOf(RF.allTimesFrom(id, { openOnly: true, allow: allowOf(y), peakWait: true })).map((t, k) => minOf(t, pw[k]));
    out[id].w.y[y] = v; pw = v;
  }
  // '전체(2035 뒤·시기 미정까지)' 도 길을 더할 뿐 → 마지막 연도 값보다 길 수 없다 (2026-12-25, v383). 전엔 환승 적은 길을 고르느라
  // 29칸이 거꾸로였다 (천마산→판교 2031년 60분, '그 뒤 노선까지' 68분). 시기 미정 정차 단계(청라 2단계)는 끝역이라 늦어지는 길이 없다.
  out[id].after = out[id].after.map((t, i) => {
    if (prev[i] == null || (t != null && t <= prev[i])) return t;
    if (i === GBD_I && out[id].g) out[id].g[1] = gbdIdx;
    return prev[i];
  });
  out[id].w.aft = wa.map((t, k) => minOf(t, pw[k]));
}
const secs = (Date.now() - t0) / 1000;
if (SH) {
  const mine = Object.fromEntries(ids.filter((_, i) => i % +SH[2] === +SH[1]).map(id => [id, out[id]]));
  fs.writeFileSync(partFile(SH[1], SH[2]), JSON.stringify({ mark: inputMark, out: mine, slower: slowerReasons, slower31: slowerReasons31 }));
  console.log('조각 ' + SH[0] + ' ' + Object.keys(mine).length + '역 ' + secs.toFixed(0) + '초');
  process.exit(0);
}

// 도달 불가(=null)만 있는 역은 파일에서 뺀다. 지도에는 있지만 철도로 갈 수
// 없는 역(미개통 노선만 있는 신설역)이라 접근성이라는 값이 성립하지 않는다.
// 뺀 역은 이유와 함께 excluded 에 남긴다 — 역 수(1,249)와 순위 역 수가 왜 다른지 화면이 밝힐 수 있게 (D-02)
let dropped = 0;
const excluded = [];
Object.keys(out).forEach(id => {
  const has = out[id].after.some(v => v != null);
  if (!has) {
    delete out[id]; dropped++;
    const f = stations.features.find(s => s.properties.id === id);
    excluded.push({ id, name: f ? f.properties.name_ko : id, lines: f ? (f.properties.lines || []) : [],
      reason: '지금도 개통 후에도 철도로 거점(도심·여의도·강남 등)까지 이어지지 않음' });
  }
});

function kstYMD(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const g = t => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

const doc = {
  updated: kstYMD(),
  default_year: DEFAULT_YEAR,
  basis: '역에서 거점까지 걸리는 시간(분) — 지금과 개통 후. 공개 자료를 바탕으로 한 추정값.',
  destinations: dests.map(d => ({
    id: d.id, name: d.name, label: d.label,
    station_id: d.station_id, member_ids: d.member_ids, lat: d.lat, lng: d.lng,
  })),
  stations: out,
  excluded,
  slower_reasons: slowerReasons,
};
if (Object.keys(slowerReasons31).length) doc.slower_reasons31 = slowerReasons31;

// 연도별 값(y)은 지도 화면이 쓰지 않는다 — 떡상 랭킹 자료(build_rank.js)만 쓰므로 따로 둔다.
// access.json 에 넣으면 88KB → 238KB 로 불어 역 상세가 3배 무거워졌다 (2026-11-12).
const yearsDoc = {
  updated: doc.updated,
  years: YEARS,
  // 노선만 — 정차 단계(삼성역 정차 등)는 노선이 아니라 year_stages 에 따로 (D-21: year_lines 는 lines.geojson 의 노선 id 만)
  year_lines: Object.fromEntries(YEARS.map(y => [y, Object.keys(lineYear).filter(id => lineYear[id] === y && !(id in stageYear))])),
  year_stages: Object.fromEntries(YEARS.map(y => [y, Object.keys(stageYear).filter(id => stageYear[id] === y)]).filter(([, a]) => a.length)),
  undated_lines: Object.keys(lineYear).filter(id => lineYear[id] == null),
  stations: Object.fromEntries(Object.keys(out).map(id => [id, { y: out[id].y, w: out[id].w }])),
};
Object.keys(out).forEach(id => { delete out[id].y; delete out[id].w; });
fs.writeFileSync(path.join(ROOT, 'data/_access_years.json'), JSON.stringify(yearsDoc));
const file = path.join(ROOT, 'data/access.json');
fs.writeFileSync(file, JSON.stringify(doc));
const kb = (fs.statSync(file).size / 1024).toFixed(0);

// --- 보고 ---------------------------------------------------------------
console.log('그래프:', JSON.stringify(info));
console.log('거점:', dests.map(d => d.label + '(' + d.name + ')').join(', '));
console.log('역 ' + ids.length + '개 × 2회 다익스트라 = ' + secs.toFixed(1) + '초');
console.log('저장: data/access.json (' + kb + 'KB), 수록 ' + Object.keys(out).length + '역' +
  (dropped ? ', 도달불가 ' + dropped + '역 제외' : ''));

// 눈으로 확인할 표본 — 값이 말이 되는지 본다.
// 이름으로만 찾으면 '시청' 이 부산 시청으로 잡힌다. 좌표로 가른다.
const SAMPLE = [
  ['강남', 37.4979, 127.0276], ['여의도', 37.5219, 126.9245], ['시청', 37.5657, 126.9770],
  ['판교', 37.3948, 127.1112], ['수원', 37.2660, 127.0000], ['인천', 37.4700, 126.7000],
  ['부산', 35.1160, 129.0400], ['동탄', 37.2000, 127.0960], ['일산', 37.6600, 126.7700],
  ['노원', 37.6550, 127.0610], ['춘천', 37.8850, 127.7170], ['강릉', 37.7650, 128.8990],
];
console.log('\n표본 (지금 → 개통 후, 분)');
for (const [n, lat, lng] of SAMPLE) {
  let id = null, bd = Infinity;
  for (const f of stations.features) {
    if (f.properties.name_ko !== n) continue;
    const [x, y] = f.geometry.coordinates;
    const d = hav(lng, lat, x, y);
    if (d < bd) { bd = d; id = f.properties.id; }
  }
  if (!id || !out[id]) { console.log('  ' + n + ': 없음'); continue; }
  const row = dests.map((d, i) => {
    const a = out[id].now[i], b = out[id].after[i];
    return d.label + ' ' + (a == null ? '—' : a) + '→' + (b == null ? '—' : b);
  });
  console.log('  ' + n.padEnd(4) + ' ' + row.join(' · '));
}
