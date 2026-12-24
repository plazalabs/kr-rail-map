// 회귀(F1a 교차 검증): 길찾기·통근권·9호선 4단계 직결·9호선 일반 배차·세 탭 간선 규칙
// 실행: node --test tests/data/regression/xreview-f1a.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');
const J = p => JSON.parse(read(p));

const lines = J('data/lines.geojson');
const st = J('data/stations.geojson');
const transfers = J('data/transfer-times.json');
const hwPeak = J('data/headways.json');
const hwOff = J('data/headways-off.json');

const fakeEl = () => ({
  style: {}, dataset: {},
  classList: { toggle() {}, add() {}, remove() {} },
  addEventListener() {}, querySelector() { return null; },
  querySelectorAll() { return []; }, setAttribute() {}, appendChild() {},
});
const ctx = vm.createContext({
  console, Math, Map, Set, Array, Object, JSON, Infinity, String, Number, Promise, encodeURIComponent,
  document: { createElement: fakeEl, getElementById: () => null, head: fakeEl(), body: fakeEl() },
});
ctx.window = ctx;
vm.runInContext(read('js/line-status.js'), ctx);
vm.runInContext(read('js/route.js').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
vm.runInContext(read('js/route-compare.js').replace('const RouteCompare', 'globalThis.RouteCompare'), ctx);
vm.runInContext(read('js/commute.js'), ctx);

const RF = ctx.RouteFinder;
const RC = ctx.RouteCompare;
const CM = ctx.CommuteMap;
const LS = ctx.LineStatus;

RF.buildGraph(lines.features, st.features);
RF.loadTransfers(transfers);
RF.loadHeadways(hwPeak);
RF.loadHeadwaysOff(hwOff);
RC.init(RF, st.features, lines.features);
CM.init({ on() {} }, st.features);

function stationId(name, lineId) {
  const f = st.features.find(
    x => x.properties.name_ko === name && (x.properties.lines || []).includes(lineId)
  );
  assert.ok(f, `역을 찾지 못함: ${name} (${lineId})`);
  return f.properties.id;
}

test('[F1a-6] 통근권(allTimesTo / CommuteMap) == 길찾기(findRoute) (방향별 배차·급행 대기 일치)', () => {
  assert.equal(typeof RF.allTimesTo, 'function', 'RouteFinder.allTimesTo 노출 필요');
  const pairs = [
    ['개화', 'seoul-subway-line-9', '여의도', 'seoul-subway-line-9'],
    ['가양', 'seoul-subway-line-9', '고속터미널', 'seoul-subway-line-9'],
    ['의정부', 'seoul-metropolitan-subway-line-1', '삼성', 'seoul-subway-line-2'],
  ];
  for (const [fn, fl, tn, tl] of pairs) {
    const fromId = stationId(fn, fl);
    const toId = stationId(tn, tl);
    for (const peakWait of [false, true]) {
      const rt = RF.findRoute(fromId, toId, { openOnly: true, peakWait });
      assert.ok(rt, `findRoute 실패: ${fn}→${tn} (peakWait=${peakWait})`);
      const toMap = RF.allTimesTo(toId, { openOnly: true, peakWait });
      assert.ok(toMap.has(fromId), `allTimesTo 누락: ${fn}→${tn} (peakWait=${peakWait})`);
      assert.ok(
        Math.abs(toMap.get(fromId) - rt.minutes) <= 0.01,
        `${fn}→${tn} (peakWait=${peakWait}): allTimesTo=${toMap.get(fromId)} vs findRoute=${rt.minutes}`
      );
      const rows = CM.compute(toId, 180, { withUnopened: false, peakWait });
      const hit = rows.find(r => r.id === fromId);
      assert.ok(hit, `CommuteMap.compute 누락: ${fn}→${tn} (peakWait=${peakWait})`);
      assert.ok(
        Math.abs(hit.min - rt.minutes) <= 0.01,
        `${fn}→${tn} (peakWait=${peakWait}): CommuteMap=${hit.min} vs findRoute=${rt.minutes}`
      );
    }
  }
  // 개통 예정 포함(GTX-C)에서도 의정부→삼성 일치
  const uij = stationId('의정부', 'seoul-metropolitan-subway-line-1');
  const sam = stationId('삼성', 'seoul-subway-line-2');
  const rtFut = RF.findRoute(uij, sam, { openOnly: false, peakWait: false });
  const toFut = RF.allTimesTo(sam, { openOnly: false, peakWait: false });
  assert.ok(Math.abs(toFut.get(uij) - rtFut.minutes) <= 0.01, `의정부→삼성 개통 후: ${toFut.get(uij)} vs ${rtFut.minutes}`);
});

test('[F1a-4] 서울역→수서 개통 예정 포함: 세 탭 모두 stageBlocked 로 삼성 무정차 직행 간선을 거른다', () => {
  assert.equal(typeof RF.stageBlocked, 'function', 'RouteFinder.stageBlocked 노출 필요');
  const seoul = stationId('서울', 'great-train-express-line-a');
  const suseo = stationId('수서', 'great-train-express-line-a');
  const samseong = stationId('삼성', 'gtx-a-seoul-suseo');

  // 직행 간선(expressUntil: 'gtx-a-samseong-stop') 은 최종 계획(openOnly=false)에서 막히고,
  // 2027년(openOnly=true, allow={gtx-a-seoul-suseo}) 에서만 열린다.
  const direct = (RF.adjacency().get(seoul) || []).find(e => e.to === suseo && e.expressUntil === 'gtx-a-samseong-stop');
  assert.ok(direct, '서울→수서 삼성 정차 전 직행 간선 존재');
  assert.equal(RF.stageBlocked(direct, false, null), true);
  assert.equal(RF.stageBlocked(direct, true, new Set(['gtx-a-seoul-suseo'])), false);
  assert.equal(RF.stageBlocked(direct, true, new Set(['gtx-a-seoul-suseo', 'gtx-a-samseong-stop'])), true);

  const all = RC.findAll(seoul, suseo);
  const directTransfer = RC._debug.findMinTransfer(seoul, suseo, false);
  const directFare = RC._debug.findMinFare(seoul, suseo, false);
  for (const [label, r] of [['최적', all.time], ['최소환승', all.transfer], ['최소요금', all.fare],
    ['findMinTransfer', directTransfer], ['findMinFare', directFare]]) {
    assert.ok(r && r.path && r.path.length >= 2, `${label} 경로 없음`);
    const jumped = r.path.some((id, i) => i + 1 < r.path.length && id === seoul && r.path[i + 1] === suseo);
    assert.equal(jumped, false, `${label} 이 삼성 무정차 직행 간선을 탐: ${r.path.join('→')}`);
    const usesGtxA = (r.legs || []).some(l => l.lineId === 'gtx-a-seoul-suseo');
    if (label !== '최소요금' || usesGtxA) {
      assert.ok(r.path.includes(samseong), `${label} 이 삼성을 지나지 않음: ${r.path.join('→')}`);
    }
  }
});

test('[F1a-2] 9호선 4단계 직결: 고덕강일1지구→여의도, 중앙보훈병원 도보 환승 없음', () => {
  const L9 = 'seoul-subway-line-9';
  const P4 = 'seoul-subway-line-9-phase4';
  const X9 = 'line9-express';
  const godeok = stationId('고덕강일1지구', P4);
  const yeouido = stationId('여의도', L9);
  const bohun = stationId('중앙보훈병원', L9);

  assert.equal(RF.sameService(P4, L9), true, '9호선 4단계 ↔ 9호선 본선 직결');
  assert.equal(RF.transferMinutes(bohun, P4, L9), 0, '중앙보훈병원 일반 직결 도보 0분');
  assert.ok(RF.transferMinutes(bohun, P4, X9) < 0.2, '중앙보훈병원 4단계↔급행 같은 승강장(PLATFORM_MIN)');

  for (const band of ['peak', 'off']) {
    const r = RF.withBand(band, () => RF.findRoute(godeok, yeouido, { openOnly: false }));
    assert.ok(r && r.legs && r.legs.length >= 1, `고덕강일1지구→여의도 (${band}) 경로 없음`);
    assert.ok(r.legs.every(l => !l.walk), `고덕강일1지구→여의도 (${band}) 에 도보 구간 포함`);
    const legAtBohun = r.legs.find(l => l.to === bohun);
    if (legAtBohun && legAtBohun.transferAfter > 0) {
      assert.equal(legAtBohun.swap, 'express', `중앙보훈병원 환승이 급행 갈아타기가 아님 (${band})`);
      assert.ok(legAtBohun.transferAfter < 0.2, `중앙보훈병원 도보 시간이 0.2분 이상 (${band}): ${legAtBohun.transferAfter}`);
    }
  }
});

test('[F1a-1] 9호선 일반 배차에서 급행 제외: 여의도>샛강 배차가 이웃 일반역 배차와 비슷', () => {
  // build_headways.py 에 9호선 제외가 들어 있는지 확인
  const py = read('data/build_headways.py');
  assert.match(py, /seoul-subway-line-9/, 'build_headways.py 에 9호선 급행 덧셈 제외 로직 필요');

  // headways.json / headways-off.json 에서 여의도>샛강 배차가 같은 방향 이웃 일반 구간(샛강>노량진)과 비슷한지
  for (const [label, doc] of [['출근(headways.json)', hwPeak], ['평시(headways-off.json)', hwOff]]) {
    const dir = doc.lines['seoul-subway-line-9'].dir;
    const yd = dir['여의도>샛강'];
    const nb = dir['샛강>노량진'];
    assert.ok(typeof yd === 'number' && typeof nb === 'number', `${label} 9호선 방향 배차 누락`);
    const rel = Math.abs(yd - nb) / nb;
    assert.ok(
      rel < 0.25,
      `${label} 여의도>샛강(${yd}분)이 이웃 일반역 샛강>노량진(${nb}분)과 너무 다름 (차이 ${(rel * 100).toFixed(1)}% — build_headways.py 재실행 필요)`
    );
  }
});

test('[F1a-기타] line-status FALLBACK_NAMES 및 commuteCardInfo wait 전달', () => {
  assert.equal(LS.name('line9-express'), '9호선 급행');
  const uij = stationId('의정부', 'seoul-metropolitan-subway-line-1');
  const sam = stationId('삼성', 'seoul-subway-line-2');
  const cmpOff = RC.compareNowFuture(uij, sam, RC.findAll(uij, sam, { peakWait: false }));
  const cmpOn = RC.compareNowFuture(uij, sam, RC.findAll(uij, sam, { peakWait: true }));
  assert.equal(RC.commuteCardInfo(uij, sam, cmpOff).wait, false);
  assert.equal(RC.commuteCardInfo(uij, sam, cmpOn).wait, true);
});
