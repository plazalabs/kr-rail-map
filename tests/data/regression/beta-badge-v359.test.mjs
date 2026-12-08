// 회귀(v359): index.html 브랜드 바로 오른쪽 작은 「베타」 딱지(#beta-badge) + board-config.js 의 feedbackUrl 연동
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('[R-359a] index.html 브랜드 바로 오른쪽에 「베타」 딱지 링크가 있고 안내 문구·새 탭 속성이 같다', () => {
  const html = read('index.html');
  assert.match(
    html,
    /<h1 class="brand">한국철도맵<\/h1>\s*<a[^>]*id="beta-badge"[^>]*>베타<\/a>/,
    'index.html 의 <h1 class="brand">한국철도맵</h1> 바로 오른쪽에 #beta-badge 링크가 없음'
  );
  const tag = html.match(/<a[^>]*id="beta-badge"[^>]*>베타<\/a>/)[0];
  assert.match(tag, /class="beta-badge"/, 'beta-badge 클래스 없음');
  assert.match(tag, /target="_blank"/, '새 탭(target="_blank") 없음');
  assert.match(tag, /rel="noopener/, 'rel="noopener" 없음');
  assert.match(tag, /title="시험판이에요 — 틀린 곳을 알려 주세요"/, 'title 문구 불일치');
  assert.match(tag, /aria-label="시험판이에요 — 틀린 곳을 알려 주세요"/, 'aria-label 문구 불일치');
  assert.match(tag, /\bhidden\b/, '초기 hidden 속성 없음(https 주소 확인 전 숨김 필요)');
  assert.doesNotMatch(tag, /href="https?:\/\//, 'index.html 에 주소를 직접 적지 말고 board-config.js 의 feedbackUrl 을 읽어야 함');
});

test('[R-359b] css/style.css 에 베타 딱지 크기(≤18px · var(--fs-xs))·알약·줄바꿈 방지·숨김 규칙이 있다', () => {
  const css = read('css/style.css');
  assert.match(css, /\.beta-badge\s*\{[^}]*height:\s*18px/, '.beta-badge height: 18px 없음');
  assert.match(css, /\.beta-badge\s*\{[^}]*font-size:\s*var\(--fs-xs\)/, '.beta-badge font-size: var(--fs-xs) 없음');
  assert.match(css, /\.beta-badge\s*\{[^}]*border-radius:\s*999px/, '.beta-badge 알약 border-radius 없음');
  assert.match(css, /\.beta-badge\s*\{[^}]*white-space:\s*nowrap/, '.beta-badge 줄바꿈 방지 없음');
  assert.match(css, /\.beta-badge\[hidden\]\s*\{\s*display:\s*none\s*;?\s*\}/, '.beta-badge[hidden] 숨김 규칙 없음');
});

test('[R-359c] js/board-panel.js 가 board-config.js 의 feedbackUrl 을 https 검사해 #beta-badge 에 연결한다', () => {
  const cfg = read('js/board-config.js');
  assert.match(cfg, /feedbackUrl\s*:\s*'https:\/\//, 'js/board-config.js 에 https feedbackUrl 없음');
  const bp = read('js/board-panel.js');
  assert.match(bp, /function feedbackUrl\(\)/, 'feedbackUrl 헬퍼 없음');
  assert.match(bp, /\/\^https:\\\/\\\/\/\.test\(C\.feedbackUrl/, 'https 시작 검사 없음');
  assert.match(bp, /getElementById\('beta-badge'\)/, '#beta-badge 참조 없음');
  assert.match(bp, /b\.href\s*=\s*fb;\s*b\.hidden\s*=\s*false/, 'https 일 때 표시하는 코드 없음');
  assert.match(bp, /b\.removeAttribute\('href'\);\s*b\.hidden\s*=\s*true/, 'https 아닐 때 숨기는 코드 없음');
});
