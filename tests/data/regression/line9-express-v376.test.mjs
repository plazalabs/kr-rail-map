// 회귀(v376): 9호선 급행 (회장 결정 — 베타 전, 급행은 9호선만).
// 기대값 출처: 서울시메트로9호선 열차시각표(평일, 2026-11-15 적용)의 급행(*) 출발 시각 — 급행역 16곳 시각표를 받아
// 같은 열차의 출발→출발 분을 양방향 평균. 정차역 = metro9.co.kr/kor/sub01_04.do "김포공항~중앙보훈병원 급행 16개역".
// 예전엔 급행 계통이 없어 급행역 사이도 완행 시간이었다(김포공항→신논현 52분, 여의도→고속터미널 17분).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const J = p => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const lines = J('data/lines.geojson'), st = J('data/stations.geojson');
const src = readFileSync(join(ROOT, 'js/route.js'), 'utf8').replace('const RouteFinder', 'globalThis.RouteFinder');
const ctx = vm.createContext({ console, Math, Map, Set, Array, Object, JSON, Infinity });
vm.runInContext(src, ctx);
const RF = ctx.RouteFinder;
RF.buildGraph(lines.features, st.features);
RF.loadTransfers(J('data/transfer-times.json'));
RF.loadHeadways(J('data/headways.json'));
RF.loadHeadwaysOff(J('data/headways-off.json'));
const L9 = 'seoul-subway-line-9', X = 'line9-express';
const id = n => st.features.find(f => f.properties.name_ko === n && (f.properties.lines || []).includes(L9)).properties.id;
const go = (a, b, band = 'peak') => RF.withBand(band, () => RF.findRoute(id(a), id(b), { openOnly: true }));
const near = (v, want, tol = 1) => Math.abs(v - want) <= tol;
// 9호선 일반 열차만 탔을 때의 분 (갈아타지 않으니 기다림 없음)
const localOnly = (a, b) => {
  const q = [[id(a), 0]], seen = new Set([id(a)]);
  for (const [u, m] of q) {
    if (u === id(b)) return m;
    for (const e of RF.adjacency().get(u) || []) if (e.lineId === L9 && !seen.has(e.to)) { seen.add(e.to); q.push([e.to, m + RF.edgeMinutes(e)]); }
  }
  return null;
};

test('[R-376a] 급행역끼리는 급행 한 번, 시간 = 공식 시각표 합', () => {
  const cases = [['김포공항', '신논현', 35], ['여의도', '고속터미널', 12], ['가양', '여의도', 12],
    ['김포공항', '여의도', 20], ['마곡나루', '봉은사', 37], ['중앙보훈병원', '김포공항', 56]];
  for (const [a, b, want] of cases) {
    const r = go(a, b);
    assert.ok(r && r.transfers === 0 && r.legs.length === 1 && r.legs[0].lineId === X, `${a}→${b}: ${r && r.legs.map(l => l.lineId)}`);
    assert.ok(near(r.minutes, want), `${a}→${b} ${r.minutes}분 (공식 ${want})`);
  }
});

test('[R-376b] 일반역 → 급행 갈아타기는 급행 배차 절반을 기다린다 (출근 6.4분 → 3.2분)', () => {
  const r = go('등촌', '고속터미널');   // 등촌 일반 → 염창 급행
  assert.equal(r.transfers, 1);
  assert.equal(r.legs.map(l => l.lineId).join(','), [L9, X].join(','));
  assert.ok(r.minutes < 31 && r.minutes > 20, `${r.minutes}분`);
  assert.ok(near(RF.transferWait(X, L9, id('염창'), id('등촌'), id('당산')), 6.39 / 2, 0.01));
  assert.ok(near(RF.transferWait(X, L9, id('염창'), id('신목동'), id('가양')), 7.85 / 2, 0.01));   // 김포공항 방면
  // 평시(급행 기다림 5.5분)에도 '더 빠른 쪽' 을 고른다. 전엔 급행 옮겨 타기에 부담 4분을 얹어 일반만 31분을 골랐는데,
  // 기다림을 다 넣어도 급행이 28분이라 빠르다 (v382, 2026-12-24 실측)
  const off = go('등촌', '고속터미널', 'off');
  const local = localOnly('등촌', '고속터미널');
  assert.ok(near(local, 31.3, 0.5), `일반만 ${local}분`);
  assert.ok(off.legs.some(l => l.lineId === X) && off.minutes < local, `${off.minutes}분 (일반만 ${local})`);
});

test('[R-376c] 급행↔일반은 같은 승강장(걷기 10초), 처음 탈 때 기다림 0 (탄 순간부터)', () => {
  assert.ok(RF.transferMinutes(id('여의도'), L9, X) < 0.2);
  assert.equal(RF.boardWait(X, id('여의도'), id('노량진'), false), 0);
});

test('[R-376d] 급행 요금 거리 = 일반 9호선 선로 거리 (직선거리 아님)', () => {
  const adj = RF.adjacency();
  const e = adj.get(id('노량진')).find(x => x.lineId === X && x.to === id('동작'));
  const local = ['노량진', '노들', '흑석', '동작'].map(id);
  let km = 0;
  for (let i = 0; i < 3; i++) km += adj.get(local[i]).find(x => x.lineId === L9 && x.to === local[i + 1]).distKm;
  assert.ok(Math.abs(e.distKm - km) < 0.01, `급행 ${e.distKm} vs 일반 ${km}`);
});

test('[R-376e] 개화는 급행 정차역이 아니다 · 이름은 "9호선 급행"', () => {
  assert.ok(!(RF.adjacency().get(id('개화')) || []).some(x => x.lineId === X));
  assert.ok(RF.extraLines().some(x => x.id === X && x.name_ko === '9호선 급행'));
});

// v377 (로컬 v376 A5·A8 실패): 염창 환승 줄에 '도보 약 0.16666666666666666분' 이 그대로 나왔다.
test('[R-377a] 일반↔급행 갈아타기 구간에 swap 표시 — 화면은 도보 대신 "급행으로 갈아타기"', () => {
  const r = go('등촌', '고속터미널');
  assert.equal(r.legs[0].swap, 'express');
  // 12-13 교차 검증 A4: 9호선 일반 배차에서 급행을 빼자 염창 서쪽 방향 일반 대기가 출근 6.8→10.9분(옳은 값) —
  // 그때 더 먼 쌍으로 바꿨다 (v382 뒤로는 고속터미널→등촌도 급행 갈아타기 28분).
  const back = go('종합운동장', '등촌');
  assert.equal(back.legs[0].swap, 'local');
  // 다른 노선 환승(9호선 → 다른 노선)엔 swap 없음
  const sicheong = st.features.find(f => f.properties.name_ko === '시청' && (f.properties.lines || []).includes('seoul-subway-line-2')).properties.id;
  const other = RF.findRoute(id('가양'), sicheong, { openOnly: true });
  assert.ok(other.transfers >= 1);
  assert.ok(other.legs.every(l => !l.swap));
});
test('[R-377b] 환승 줄 화면 글에 소수 분이 나오지 않는다 (app.js·route-compare.js)', () => {
  for (const f of ['js/app.js', 'js/route-compare.js']) {
    const s = readFileSync(join(ROOT, f), 'utf8');
    assert.doesNotMatch(s, /도보 약 \$\{leg\.transferAfter\}분/, f);
    assert.match(s, /const walkTxt = m => m < 1 \? '1분 미만' : `약 \$\{Math\.round\(m\)\}분`;/, f);
    assert.match(s, /leg\.swap === 'express' \? '급행으로' : '일반 열차로'/, f);
  }
  const walkTxt = m => m < 1 ? '1분 미만' : `약 ${Math.round(m)}분`;
  for (const v of [1 / 6, 0.9, 1.13, 2.5, 4]) assert.doesNotMatch(walkTxt(v), /\d\.\d/);
});
