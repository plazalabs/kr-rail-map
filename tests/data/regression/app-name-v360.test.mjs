// 회귀(v360): 앱 이름 = 몇분컷 (회장 결정 12-09) — 공개 화면·제목·공유 그림 글자에 옛 이름 '한국철도맵' 없음,
// gtx.html 칸 이름 = '우리 역 몇분'(앱 이름과 겹치지 않게)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');
const TOP = ['index.html', '404.html', 'board.html', 'data.html', 'gtx.html', 'ladder.html', 'rank.html', 'site.webmanifest', 'sw.js', 'build_pages.py'];
const DIRS = ['js', 'css', 'line', 'data'];

test('[R-360a] 공개 파일에 옛 이름 한국철도맵 0', () => {
  const files = [...TOP];
  for (const d of DIRS) for (const f of readdirSync(join(ROOT, d))) if (/\.(html|js|css|py)$/.test(f)) files.push(d + '/' + f);
  const bad = files.filter(f => read(f).includes('한국철도맵'));
  assert.deepEqual(bad, []);
});

test('[R-360b] 제목·로고·manifest = 몇분컷', () => {
  const idx = read('index.html');
  assert.match(idx, /<title>몇분컷 — 전국 철도 노선도 · 역 검색 · 길찾기<\/title>/);
  assert.match(idx, /<h1 class="brand">몇분컷<\/h1>/);
  assert.match(idx, /<meta property="og:site_name" content="몇분컷">/);
  for (const f of ['board.html', 'data.html', 'ladder.html', 'rank.html', 'gtx.html']) {
    const h = read(f);
    assert.match(h, /<title>[^<]* \| 몇분컷<\/title>/, f + ' 제목 끝이 | 몇분컷 아님');
    assert.match(h, /<a class="logo" href="\.\/"><i><\/i>몇분컷<\/a>/, f + ' 로고');
  }
  const m = JSON.parse(read('site.webmanifest'));
  assert.equal(m.name, '몇분컷');
  assert.equal(m.short_name, '몇분컷');
  const line = readdirSync(join(ROOT, 'line')).filter(f => f.endsWith('.html'));
  assert.ok(line.length > 50);
  for (const f of line.slice(0, 5)) assert.match(read('line/' + f), /\| 몇분컷<\/title>/, f);
});

test('[R-360c] gtx.html 칸 이름 = 우리 역 몇분 (머리 메뉴 다섯 화면 · 툴바 · 바로가기)', () => {
  for (const f of ['board.html', 'data.html', 'gtx.html', 'rank.html']) {
    assert.match(read(f), /<a href="gtx\.html\?ref=entry-nav"( aria-current="page")?>우리 역 몇분<\/a>/, f);
  }
  const idx = read('index.html');
  // 폰 알약은 v401 부터 우리 집 몇 분 (회장 결정 12-25). 우리 역 몇분은 툴바(폰에서는 더보기 시트)에 남는다
  assert.match(idx, /id="m-gtx" href="home\.html\?ref=entry-map"[^>]*>.*<span>우리 집 몇 분<\/span>/);
  assert.match(idx, /class="tb-gtx"[^>]*>.*<span>우리 역 몇분<\/span>/);
  assert.match(read('js/gtx-link.js'), /'우리 역 몇분 카드로 보기 →'/);
  assert.match(read('gtx.html'), /<p class="name">우리 역 몇분<\/p>/);
  assert.match(read('gtx.html'), /<title>우리 역 몇분 \| 몇분컷<\/title>/);
  // 카드 큰 숫자 'N분컷'·이벤트 이름은 그대로
  assert.match(read('js/track.js'), /track\('몇분컷 입구'/);
});
