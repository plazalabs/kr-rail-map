// 회귀(v351): 노선 페이지(line/*.html) 역 순서.
// v350 로컬 검사: 9호선 페이지가 '1 김포공항 … 38 개화', 소개 '김포공항부터 개화까지'(실제 개화~중앙보훈병원),
// GTX-C 페이지가 '인덕원·청량리·왕십리·삼성…덕정·의정부' 로 뒤섞임.
// 원인: build_pages.py order_stations 가 선 조각을 파일 속 순서대로 이어 거리를 쌓음 → 조각이 여럿이면 꼬임.
// 고침: stops(정차역 순서) 칸이 있으면 그 순서, 없으면 조각을 끝점끼리 이어 한 줄로 만든 뒤 거리 순서.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const lines = JSON.parse(readFileSync(join(ROOT, 'data/lines.geojson'), 'utf8')).features;

function pageOrder(id) {
  const p = join(ROOT, 'line', id + '.html');
  if (!existsSync(p)) return null;
  const html = readFileSync(p, 'utf8');
  const ol = html.split('<ol class="st">')[1];
  if (!ol) return null;
  return [...ol.split('</ol>')[0].matchAll(/<span class="dot"[^>]*><\/span><span>([^<]+)<\/span>/g)].map(m => m[1]);
}

test('[R-v351] 9호선 페이지: 개화부터 중앙보훈병원까지', () => {
  const o = pageOrder('seoul-subway-line-9');
  assert.ok(o, 'line/seoul-subway-line-9.html 역 목록 없음');
  assert.equal(o[0], '개화');
  assert.equal(o[1], '김포공항');
  assert.equal(o[o.length - 1], '중앙보훈병원');
  const html = readFileSync(join(ROOT, 'line/seoul-subway-line-9.html'), 'utf8');
  assert.match(html, /개화부터 중앙보훈병원까지/);
});

test('[R-v351] GTX-C 페이지: 덕정부터 수원까지 정차 순서', () => {
  const o = pageOrder('gtx-c');
  assert.ok(o, 'line/gtx-c.html 역 목록 없음');
  assert.deepEqual(o.slice(0, 5), ['덕정', '의정부', '창동', '광운대', '청량리']);
  assert.equal(o[o.length - 1], '수원');
});

test('[R-v351] stops 칸이 있는 노선은 페이지 순서가 stops 순서를 따른다', () => {
  let checked = 0;
  for (const f of lines) {
    const st = f.properties.stops;
    if (!st || !st.length) continue;
    const o = pageOrder(f.properties.id);
    if (!o) continue;
    const flat = [];
    for (const x of st) for (const n of (typeof x === 'string' ? [x] : x)) if (!flat.includes(n)) flat.push(n);
    const ranks = o.filter(n => flat.includes(n)).map(n => flat.indexOf(n));
    for (let i = 1; i < ranks.length; i++) {
      assert.ok(ranks[i] > ranks[i - 1], `${f.properties.id}: ${o.join(' ')} — stops 순서와 다름`);
    }
    checked++;
  }
  assert.ok(checked >= 20, `검사한 노선 ${checked}개 — 너무 적음`);
});

test('[R-v351] 갈래 없는 지하철 4호선: 끝 역이 양 끝(진접·오이도)', () => {
  const o = pageOrder('seoul-metropolitan-subway-line-4');
  assert.ok(o);
  assert.deepEqual([o[0], o[o.length - 1]].sort(), ['오이도', '진접'].sort());
});
