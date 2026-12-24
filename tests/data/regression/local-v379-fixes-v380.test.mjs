// 회귀(v380 · 로컬 v379 실패 3건): B1 통근권 목록 '더 보기'·말풍선 분, B3 통근권 카드 바닥글(배차 켬), F1 board og:url
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const rd = f => readFileSync(join(ROOT, f), 'utf8');

test('[v380 B1] 통근권 목록이 150역에서 끝나지 않고 더 보기로 펼친다', () => {
  const s = rd('js/commute.js');
  assert.match(s, /showAll \? rows : rows\.slice\(0, 150\)/);
  assert.match(s, /data-all="1"[^`]*더 보기/);
  assert.match(s, /closest\('button\[data-all\]'\)\) \{ showAll = true; renderList\(\)/);
});
test('[v380 B1] 통근권이 켜지면 지도 역 말풍선에 목적지까지 분', () => {
  assert.match(rd('js/commute.js'), /function minOf\(id\)[\s\S]*lastRows\.find/);
  assert.match(rd('js/commute.js'), /shareQuery, minOf,/);
  const a = rd('js/app.js');
  assert.match(a, /CommuteMap\.minOf\(p\.id\)/);
  assert.match(a, /'<div class="st-lines">' \+ lineHtml \+ '<\/div>' \+\s*(?:\(LineStatus\.posNote[^\n]*\n\s*)?cmLine/);
});
test('[v380 B3] 통근권 개통 전/후 카드: 배차 켬 = 처음 열차 기다림 포함, 끔 = 미반영', () => {
  const s = rd('js/station-share.js');
  assert.match(s, /o\.wait \? '[^']*처음 열차 기다림 포함[^']*급행은 9호선만\)' : '[^']*처음 열차 기다림·시간표·지연 미반영/);
});
test('[v380 F1] board.html 에 og:url (다른 페이지와 같은 형식)', () => {
  assert.match(rd('board.html'), /<meta property="og:url" content="https:\/\/mincut\.pages\.dev\/board\.html">/);
});
