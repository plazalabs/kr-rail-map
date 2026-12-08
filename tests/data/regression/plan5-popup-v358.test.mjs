// 회귀(v358): 5차 설명창 폰 아래 시트(≤768px · 44px ✕ · 범례 숨김) 및 1440 켜진 분석 칩(#al-chip) left:356px
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('[R-358a] plan5-layer.js 에 폰(≤768px) 아래 시트 분기, 44px ✕ 단추, 범례 숨김 및 PC maxWidth 안전장치가 있다', () => {
  const src = read('js/plan5-layer.js');
  assert.match(src, /768/, '폰 분기 기준(768px) 없음');
  assert.match(src, /#p5-sheet\{[^}]*position:fixed/, '#p5-sheet 고정 시트 스타일 없음');
  assert.match(src, /#p5-sheet[^{]*\.p5-sheet-close\{[^}]*min-width:44px[^}]*min-height:44px/, '시트 ✕ 단추 44×44px 이상 규칙 없음');
  assert.match(src, /class="p5-sheet-close"[^>]*aria-label="설명 닫기"/, '시트 ✕ 단추 aria-label="설명 닫기" 없음');
  assert.match(src, /body:has\(#p5-sheet:not\(\[hidden\]\)\) #plan5-legend/, '시트 열림 시 #plan5-legend 숨김 규칙 없음');
  assert.match(src, /maxWidth:\s*'320px'/, 'PC 팝업 maxWidth 320px 안전장치 없음');
  assert.match(src, /\.p5-pop \.maplibregl-popup-content\{[^}]*max-width:min\(320px,calc\(100vw - 24px\)\)/, 'PC 팝업 콘텐츠 max-width 규칙 없음');
});

test('[R-358b] active-layers.js 칩(#al-chip) css 에 981px+ 사이드바 열림 때 left:356px 및 한 줄 말줄임 규칙이 있다', () => {
  const src = read('js/active-layers.js');
  assert.match(src, /@media \(min-width:981px\)/, '981px 이상 미디어 쿼리 없음');
  assert.match(src, /body:not\(\.sidebar-hidden\) #al-chip\{[^}]*left:356px/, '사이드바 열림 시 #al-chip left:356px 규칙 없음');
  assert.match(src, /body:not\(\.sidebar-hidden\) #al-chip\{[^}]*max-width:min\(420px,calc\(100% - 376px\)\)/, '사이드바 열림 시 #al-chip max-width 규칙 없음');
  assert.match(src, /white-space:nowrap;overflow:hidden;text-overflow:ellipsis/, '칩 한 줄 말줄임 규칙 없음');
});
