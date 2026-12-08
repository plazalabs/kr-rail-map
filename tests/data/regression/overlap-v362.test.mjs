// 회귀(v362): 베타 전 화면 겹침 4개 정리 문자열 검사
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('[R-362-1] 1440 길찾기 결과 중 5차 범례(#plan5-legend)를 접힌 칩(.p5-bar)으로 축소·복원하고 상단 여백을 확보한다', () => {
  const p5 = read('js/plan5-layer.js');
  const app = read('js/app.js');
  assert.match(p5, /function syncRoute\(/, 'plan5-layer.js 에 syncRoute 함수 없음');
  assert.match(p5, /syncRoute:\s*syncRoute/, 'Plan5Layer.syncRoute 미노출');
  assert.match(p5, /var startOpen = !isMobile\(\) && !routeOn;/, '길찾기 활성 중 5차 범례 초기 접힘 처리 없음');
  assert.match(app, /Plan5Layer\.syncRoute\(true\)/, 'highlightRoute 에서 Plan5Layer.syncRoute(true) 호출 없음');
  assert.match(app, /Plan5Layer\.syncRoute\(false\)/, 'clearRouteHighlight 에서 Plan5Layer.syncRoute(false) 호출 없음');
  assert.match(app, /const p5 = document\.getElementById\('plan5-legend'\);/, 'routePad 에 #plan5-legend 상단 여백 보정 없음');
});

test('[R-362-2] 폰(≤768px) #al-chip 이 지도 출처(maplibre attribution) 및 우측 컨트롤과 겹치지 않는다', () => {
  const al = read('js/active-layers.js');
  const m = al.match(/@media \(max-width:768px\)\{#al-chip\{([^}]+)\}\}/);
  assert.ok(m, 'active-layers.js 768px 이하 #al-chip 규칙 없음');
  assert.match(m[1], /bottom:calc\(124px \+ env\(safe-area-inset-bottom,0px\)\)/, '#al-chip bottom 이 출처 위(124px)로 올라오지 않음');
  assert.match(m[1], /max-width:calc\(100% - 62px\)/, '#al-chip max-width 가 우측 컨트롤/출처 폭(62px)을 비우지 않음');
});

test('[R-362-3] #invest-tip 안내 상자가 왼쪽 아래 시세 범례(.pr-map-legend)를 덮지 않도록 상단 자리로 배치한다', () => {
  const css = read('css/style.css');
  const base = css.match(/#invest-tip\s*\{([^}]+)\}/);
  assert.ok(base, 'style.css 에 #invest-tip 규칙 없음');
  assert.match(base[1], /top:\s*60px/, 'PC #invest-tip top:60px 없음');
  assert.match(base[1], /right:\s*12px/, 'PC #invest-tip right:12px 없음');
  assert.match(base[1], /bottom:\s*auto/, 'PC #invest-tip bottom:auto 없음');
  const mob = css.match(/@media \(max-width:\s*980px\)\s*\{\s*#invest-tip\s*\{([^}]+)\}\s*\}/);
  assert.ok(mob, 'style.css 980px 이하 #invest-tip 규칙 없음');
  assert.match(mob[1], /top:\s*calc\(62px \+ env\(safe-area-inset-top,\s*0px\)\)/, '모바일 #invest-tip 검색바 아래(62px) 배치 없음');
  assert.match(mob[1], /bottom:\s*auto/, '모바일 #invest-tip bottom:auto 없음');
});

test('[R-362-4] 위성 지도 전환·로드 시 Esri 출처를 지우지 않고 compact 접힌(ⓘ) 상태로 유지하며 클릭 시 펼침을 허용한다', () => {
  const app = read('js/app.js');
  assert.match(app, /attribution:\s*'Powered by Esri/, 'Esri 출처 문구가 유지되어야 함');
  assert.match(app, /function collapseAttribution\(/, 'collapseAttribution 함수 없음');
  assert.match(app, /classList\.remove\('maplibregl-compact-show'\)/, 'maplibregl-compact-show 제거 없음');
  assert.match(app, /removeAttribute\('open'\)/, 'details open 속성 제거 없음');
  assert.match(app, /\.maplibregl-ctrl-attrib-button/, 'ⓘ 버튼 클릭 감지(수동 펼침 허용) 없음');
  assert.match(app, /pendingAttribCollapse = true;\s*map\.setStyle\(/, 'setStyle 전환 시 출처 접힘 예약 없음');
});
