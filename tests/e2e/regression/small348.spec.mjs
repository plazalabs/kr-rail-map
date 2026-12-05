// 회귀(로컬 검사 v347 작은 것 3, 12-05)
// 1) 노선을 고르면 지도 맞춤이 설명 카드 높이를 빼고 맞춘다 — 카드가 그 노선 선을 덮지 않는다 (사진 06: 9호선 4단계)
// 2) 폰(390): 설명 카드가 범례 상자를 덮지 않는다 · ✕ 는 44×44 이상
// 3) 새 버전 띠(캐시 지운 뒤 화면이 이미 새 판이면 안 뜸)는 tests/e2e/sw-update.e2e.js 끝 '캐시 지움 시나리오' 가 맡는다
//    (서버가 sw.js 판을 바꿔 줘야 재현돼서 그 시험 틀에 넣음) · 판 이름 일치는 tests/data/regression/sw-version.test.mjs
import { test, expect } from '@playwright/test';
import { open } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function pickLine(page, q) {
  const box = page.getByRole('combobox', { name: '역 검색' });
  if (!(await box.isVisible())) await page.getByRole('button', { name: '역 검색 열기' }).click();
  await box.click();
  await box.fill(q);
  const hit = page.locator('#search-results [role=option].hit-line').first();
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page.locator('#status')).toContainText('노선만 표시 중');
  await page.waitForFunction(() => !map.isMoving(), null, { timeout: 10_000 });
  await page.waitForTimeout(300);
}

// 카드 안에 들어간 그 노선 선 점(화면 좌표) 수 — 선을 잘게 나눠 센다
const coveredPoints = (page, id) => page.evaluate(id => {
  const f = LINES.find(l => l.properties.id === id);
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const c = document.getElementById('line-focus-card').getBoundingClientRect();
  const m = map.getContainer().getBoundingClientRect();
  let n = 0, all = 0;
  for (const p of parts) for (let i = 1; i < p.length; i++) for (let k = 0; k < 8; k++) {
    const t = k / 8, ll = [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t];
    const s = map.project(ll), x = s.x + m.left, y = s.y + m.top;
    all++;
    if (x >= c.left && x <= c.right && y >= c.top && y <= c.bottom) n++;
  }
  return { n, all };
}, id);

for (const [w, h] of [[1280, 800], [390, 844]]) {
  test(`[R-348a] 노선 고르면 카드가 그 선을 덮지 않음 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    for (const [q, id] of [['9호선 4단계', null], ['위례선', null], ['신안산선', null]]) {
      await pickLine(page, q);
      const lid = id || await page.evaluate(() => focusedLineId);
      const r = await coveredPoints(page, lid);
      expect(r.all, `${q} 선 점`).toBeGreaterThan(10);
      expect(r.n, `${q}: 카드 안에 들어간 선 점`).toBe(0);
    }
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}

test('[R-348b] 390 설명 카드가 범례를 덮지 않음 · ✕ 44×44', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  await pickLine(page, '신안산선');
  await page.waitForTimeout(400);   // ResizeObserver 로 단추 묶음이 올라갈 시간
  const r = await page.evaluate(() => {
    const box = e => e.getBoundingClientRect().toJSON();
    const c = document.getElementById('line-focus-card');
    const ctrls = [...document.querySelectorAll('.maplibregl-ctrl-bottom-right > :not(.maplibregl-ctrl-attrib)')]
      .filter(g => g.getBoundingClientRect().height > 0).map(box);
    const bar = document.getElementById('m-gtx') || document.getElementById('m-search');
    return { card: box(c), ctrls, x: box(c.querySelector('.lfc-close')), bar: bar ? box(bar) : null,
      legend: document.getElementById('status-legend') ? box(document.getElementById('status-legend')) : null };
  });
  expect(r.legend, '범례 있음').not.toBeNull();
  expect(overlap(r.card, r.legend), '카드가 범례를 덮음').toBe(false);
  for (const g of r.ctrls) expect(overlap(r.card, g), '카드가 지도 단추를 덮음').toBe(false);
  if (r.bar) for (const g of r.ctrls) expect(g.top, '단추가 맨 위 줄과 겹침').toBeGreaterThanOrEqual(r.bar.bottom);
  expect(r.x.width).toBeGreaterThanOrEqual(44);
  expect(r.x.height).toBeGreaterThanOrEqual(44);
  // 카드를 닫으면 단추 묶음이 제자리로
  await page.locator('#line-focus-card').getByRole('button', { name: '설명 닫기' }).click();
  await page.waitForTimeout(400);
  const lifted = await page.evaluate(() => [...document.querySelectorAll('.maplibregl-ctrl-bottom-right > :not(.maplibregl-ctrl-attrib)')].map(g => g.style.transform || ''));
  expect(lifted.every(t => t === ''), '닫은 뒤 제자리').toBe(true);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});
