// 회귀(v382 · 로컬 v381): 9호선 급행의 앞 역이 뒤 역보다 오래 걸리던 것, '가장 빠름' 이 참말인지, 길찾기 창 숨음, 폰 통근권·단추 크기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const rd = f => readFileSync(join(ROOT, f), 'utf8');
const js = f => JSON.parse(rd(f));
const ST = js('data/stations.geojson').features;
const ctx = vm.createContext({ console, Math, Map, Set, Array, Object, JSON, Infinity });
vm.runInContext(rd('js/route.js').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder;
RF.buildGraph(js('data/lines.geojson').features, ST);
RF.loadTransfers(js('data/transfer-times.json'));
RF.loadHeadways(js('data/headways.json'));
const NINE = 'seoul-subway-line-9';
const nine = n => ST.find(s => s.properties.name_ko === n && s.properties.lines.includes(NINE)).properties.id;
const STOPS = ['김포공항', '마곡나루', '가양', '염창', '당산', '여의도', '노량진', '동작', '고속터미널', '신논현', '선정릉', '봉은사', '종합운동장', '석촌', '올림픽공원', '중앙보훈병원'].map(nine);
const cap = s => { const [x, y] = s.geometry.coordinates; return x > 126.3 && x < 127.9 && y > 36.9 && y < 38.2; };

// from 에서 급행역 i 가 그 급행이 더 뒤에 서는 역 j 보다 오래 걸리는 곳
function breaks(from, opts) {
  const T = STOPS.map(id => RF.allTimesTo(id, opts)), out = [];
  for (const id of from) for (const dir of [1, -1]) for (let i = 0; i < STOPS.length; i++) {
    const j = i + dir;
    if (j < 0 || j >= STOPS.length) continue;
    const a = T[i].get(id), b = T[j].get(id);
    if (a == null || b == null || a <= b) continue;
    const r = RF.findRoute(id, STOPS[j], opts), l = r.legs[r.legs.length - 1];
    if (l && l.lineId === 'line9-express' && r.path.includes(STOPS[i])) out.push([id, STOPS[i], a, STOPS[j], b].join(' '));
  }
  return out;
}

test('[v382-1] 9호선 역에서 출발하면 같은 급행의 앞 역이 뒤 역보다 오래 걸리지 않는다 (배차 끔·켬)', () => {
  const from = ST.filter(s => s.properties.lines.includes(NINE)).map(s => s.properties.id);
  assert.ok(from.length > 30);
  assert.deepEqual(breaks(from, { openOnly: true }), []);
  assert.deepEqual(breaks(from, { openOnly: true, peakWait: true }), []);
});
test('[v382-1] 표시 시간이 가장 짧은 길(decisionExtra 0)은 수도권 어느 역에서 출발해도 앞뒤가 맞는다', () => {
  assert.deepEqual(breaks(ST.filter(cap).map(s => s.properties.id), { openOnly: true, decisionExtra: 0 }), []);
});
test('[v382-1] 신고된 구간: 국회의사당→신논현은 급행으로, 선정릉보다 늦지 않다 · 등촌→고속터미널 26분 그대로', () => {
  const o = { openOnly: true }, q = (a, b) => RF.findRoute(nine(a), nine(b), o);
  const s = q('국회의사당', '신논현');
  assert.ok(s.legs.some(l => l.lineId === 'line9-express'));
  assert.ok(s.minutes <= q('국회의사당', '선정릉').minutes);
  assert.ok(q('국회의사당', '고속터미널').minutes <= s.minutes);
  assert.ok(q('샛강', '신논현').legs.some(l => l.lineId === 'line9-express'));
  assert.equal(q('등촌', '고속터미널').minutes, 26);
});
test('[v382-1] 다른 노선으로 갈아타는 부담(4분)은 그대로다 — 급행 옮겨 타기만 뺐다', () => {
  assert.match(rd('js/route.js'), /const TRANSFER_DECISION_EXTRA = 4;/);
  assert.match(rd('js/route.js'), /return expressSwap\(line, next\) \? 0 : base;/);
});
test("[v382-1] '가장 빠름': 더 빠른 길이 따로 있으면 최적은 '추천' 이고 그 길을 한 줄로 알려 준다", () => {
  const s = rd('js/route-compare.js');
  assert.match(s, /quicker \? '추천' : '가장 빠름'/);
  assert.match(s, /const fastId = quicker \? null : fastestTabId\(all\)/);
  assert.equal((s.match(/decisionExtra: 0 \}/g) || []).length, 2);
});
test('[v382-2] 길찾기 창이 보이는 순간 개통효과·게시판·통근권을 닫는다', () => {
  const s = rd('js/app.js'), i = s.indexOf('function routePanelOnTop');
  assert.ok(i > 0);
  const b = s.slice(i, i + 1100);
  for (const w of ['RocketPanel.close()', 'BoardPanel.close()', 'CommuteMap.hide()', "attributeFilter: ['hidden']"]) assert.ok(b.includes(w), w);
});
test('[v382-3] 폰 통근권: 목록을 그린 뒤 창 위 빈 지도에 맞추고, 말풍선은 창 바로 위로', () => {
  const s = rd('js/commute.js');
  assert.match(s, /renderList\(\);\s*\n\s*if \(fit && lastRows\.length\) fitMap\(dest, d2\)/);
  assert.match(s, /mr\.bottom - pr\.top/);
  assert.match(s, /r\.min <= 30/);
  assert.match(rd('js/app.js'), /getElementById\('cm-panel'\)[\s\S]{0,400}pop\.options\.anchor = 'bottom'/);
});
test('[v382-4] 폰 누르는 자리 44px', () => {
  const c = rd('css/style.css').replace(/\r\n/g, '\n'), b = c.slice(c.indexOf('폰 누르는 자리 44px (로컬 v381 14번'));
  for (const re of [/#sidebar-toggle \{ width: 44px; height: 44px; \}/, /\.maplibregl-ctrl-group button \{ width: 44px; height: 44px; \}/,
    /\.rkp-close \{ width: 44px; height: 44px;/, /\.rkp-chips button[^{]*\{ min-height: 44px; \}/, /\.rp-close[^{]*\{ min-width: 44px; min-height: 44px;/]) assert.match(b, re);
  assert.match(rd('rank.html'), /\.seg button,\.tchip,[^{]*\{min-height:44px\}/);
  assert.match(rd('board.html'), /\.pill,\.tabs button,[^{]*\{min-height:44px\}/);
});
test('[v382-5] 출처(i) 단추를 키워도 그림이 바둑판처럼 반복되지 않는다 · 두 번째 직장 칸도 첫 칸과 같은 모양', () => {
  assert.match(rd('css/style.css'), /\.maplibregl-ctrl-attrib-button \{ width: 32px; height: 32px; background-repeat: no-repeat; background-position: center; \}/);
  assert.match(rd('js/commute.js'), /#cm-dest,#cm-dest2,#cm-limit,#cm-sort\{width:100%/);
});
