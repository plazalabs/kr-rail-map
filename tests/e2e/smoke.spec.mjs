// 빠른 연기 시험(smoke) — 고칠 때마다 3분 안으로 핵심 흐름 7가지를 확인한다.
// 실행: npm run test:smoke
import { test, expect } from '@playwright/test';
import { open, tapStation, popup, spot, ID } from './regression/lib-route-tap.mjs';

test.describe.configure({ timeout: 90_000 });

async function pickLine(page, q) {
  const box = page.getByRole('combobox', { name: '역 검색' });
  if (!(await box.isVisible())) await page.getByRole('button', { name: '역 검색 열기' }).click();
  await box.click();
  await box.fill(q);
  const hit = page.locator('#search-results [role=option].hit-line').first();
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page.locator('#status')).toContainText('노선만 표시 중');
}

test('1. 1440: 첫 화면 뜸 — 상태 줄 노선·역 로드됨 · 지도 캔버스 보임', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 1440, 900);
  await expect(page.locator('#status')).toHaveText(/노선.+역.+로드됨/);
  const canvas = page.locator('#map canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box && box.width > 200 && box.height > 200, '지도 캔버스 크기').toBe(true);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});

test("2. 1440: 역 검색 '시청' → 결과 고름 → 역 정보 열림", async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 1440, 900);
  const box = page.getByRole('combobox', { name: '역 검색' });
  await box.click();
  await box.fill('시청');
  const hit = page.locator('#search-results [role=option]:not(.hit-line):not(.hit-action)').first();
  await expect(hit).toBeVisible();
  await hit.click();
  const panel = page.locator('#sd-panel');
  await expect(panel).toHaveClass(/sd-open/, { timeout: 10_000 });
  await expect(panel).toContainText('시청');
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});

test('3. 1440: 길찾기 시청→강남 1건 → 결과 카드에 소요 시간(분) 숫자', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 1440, 900);
  await page.locator('#tabbar [data-tab="route"]').click();
  await expect(page.locator('#route-panel')).toBeVisible();

  const fromInput = page.locator('#route-from');
  await fromInput.click();
  await fromInput.fill('시청');
  const fromList = fromInput.locator('..').locator('.ac-list:not([hidden]) .ac-item');
  await expect(fromList.first()).toBeVisible();
  const seoulCityHall = fromList.filter({ hasText: /[12]호선/, hasNotText: /부산|대전|대구/ }).first();
  if (await seoulCityHall.count()) await seoulCityHall.click();
  else await fromList.first().click();

  const toInput = page.locator('#route-to');
  await toInput.click();
  await toInput.fill('강남');
  const toList = toInput.locator('..').locator('.ac-list:not([hidden]) .ac-item');
  await expect(toList.first()).toBeVisible();
  await toList.first().click();

  await page.locator('#route-go').click();
  const resultCard = page.locator('#route-result .rc-panel:not([hidden])').first();
  await expect(resultCard).toBeVisible({ timeout: 20_000 });
  await expect(resultCard).toContainText(/\d+\s*분/);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});

test("4. 1440: 툴바 '지도' 메뉴 열기 → 메뉴 보임 → 바깥 누름 → 닫힘", async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 1440, 900);
  await page.locator('#map-menu-btn').click();
  await expect(page.locator('#map-dropdown')).toHaveClass(/open/);
  await expect(page.locator('#tb-dropmenu-map')).toBeVisible();

  const pt = await spot(page, 'center');
  expect(pt, '지도 바깥 누를 자리').not.toBeNull();
  await page.mouse.click(pt[0], pt[1]);
  await expect(page.locator('#map-dropdown')).not.toHaveClass(/open/);
  await expect(page.locator('#tb-dropmenu-map')).toBeHidden();
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});

test("5. 1440: 노선도 열기('지도' 메뉴 안 단추) → 역 노드 50개↑ → 닫기 → 닫힘", async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 1440, 900);
  await page.locator('#map-menu-btn').click();
  await expect(page.locator('#tb-dropmenu-map')).toBeVisible();
  await page.locator('#diagram-btn').click();

  const stations = page.locator('#diagram-overlay .dg-station');
  await expect(stations.first()).toBeAttached({ timeout: 30_000 });
  expect(await stations.count()).toBeGreaterThan(50);

  await page.locator('#dg-close').click();
  await expect(page.locator('#diagram-overlay')).toHaveCount(0);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});

test('6. 1440·390: 계획 노선(GTX-D) 고른 뒤 노선도 열기 → 빈 화면·오류 아님', async ({ browser }) => {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const { ctx, page, errs } = await open(browser, w, h);
    await pickLine(page, 'GTX-D');
    expect(await page.evaluate(() => [...visibleLines])).toEqual(['gtx-d']);
    await page.evaluate(() => DiagramMode.enter());
    const stations = page.locator('#diagram-overlay .dg-station');
    await expect(stations.first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('#diagram-overlay')).not.toContainText('노선도를 만들 수 없습니다');
    await expect(page.locator('#diagram-overlay')).not.toContainText('표시할 노선이 없습니다');
    expect(await stations.count(), `${w}px 역 노드 수`).toBeGreaterThan(50);
    await expect(page.locator('#diagram-overlay .dg-hint')).toContainText('개통 전');
    expect(errs, `${w}px 콘솔 오류`).toEqual([]);
    await ctx.close();
  }
});

test("7. 390: 아래 탭 '더보기' → 시트 열림 → '지도' 메뉴 단추 보임 → 바깥 누름 → 시트 닫힘", async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  await page.locator('#tabbar [data-tab="more"]').tap();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('tb-more-open'))).toBe(true);
  await expect(page.locator('#map-menu-btn')).toBeVisible();
  await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'));

  await tapStation(page, ID.gwang, { where: 'center' });
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('tb-more-open'))).toBe(false);
  await expect(popup(page)).toHaveCount(0);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});
