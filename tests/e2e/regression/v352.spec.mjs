// 회귀(v352, 로컬 검사 v351 결과 · 12-07)
// a) 계획 노선 하나만 골라 본 상태(검색 GTX-D)에서 노선도를 열면 '노선도를 만들 수 없습니다: 표시할 노선이 없습니다' 빈 화면 + 콘솔 오류
//    → 지금 범위의 운행 노선으로 그리고 '고른 노선은 개통 전' 안내 (사진 18a·18b)
// b) 노선 카드 ✕ 로 닫으면 고르기 전 노선 범위로 되돌아간다 (폰에서 '노선 1개 골라 봄'이 남던 것)
// c) 사이드바 노선 목록 우이신설 방학 연장 길이 = 타임라인과 같은 3.9km (사진 07b, 목록 3.0km)
// d) 툴바 메뉴·폰 더보기 시트 바깥을 누르면 닫히기만 하고 아래(사이드바 체크박스·지도 역)는 눌리지 않는다 (C-9, 사진 20)
// 1호선 노선 페이지 순서는 tests/data/regression/line-page-order.test.mjs [R-v352]
import { test, expect } from '@playwright/test';
import { open, tapStation, popup, ID } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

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

for (const [w, h] of [[1440, 900], [390, 844]]) {
  test(`[R-352a] 계획 노선 하나만 볼 때 노선도가 빈 화면이 아님 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    await pickLine(page, 'GTX-D');
    expect(await page.evaluate(() => [...visibleLines])).toEqual(['gtx-d']);
    await page.evaluate(() => DiagramMode.enter());
    await expect(page.locator('#diagram-overlay .dg-station').first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('#diagram-overlay')).not.toContainText('노선도를 만들 수 없습니다');
    expect(await page.locator('#diagram-overlay .dg-station').count()).toBeGreaterThan(50);
    await expect(page.locator('#diagram-overlay .dg-hint')).toContainText('개통 전');
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });

  test(`[R-352b] 노선 카드 ✕ → 고르기 전 노선 범위로 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    const before = await page.evaluate(() => [...visibleLines].sort());
    expect(before.length).toBeGreaterThan(10);
    await pickLine(page, 'GTX-D');
    await page.locator('#line-focus-card .lfc-close').click();
    await expect(page.locator('#line-focus-card')).toBeHidden();
    expect(await page.evaluate(() => [...visibleLines].sort())).toEqual(before);
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}

test('[R-352c] 사이드바 우이신설 방학 연장 = 3.9km (타임라인과 같음)', async ({ browser }) => {
  const { ctx, page } = await open(browser, 1440, 900);
  const meta = page.locator('#line-list .line-item[data-line-id="ui-sinseol-bangak"] .line-meta');
  await expect(meta).toHaveText(/^3\.9km · /);
  expect(await page.evaluate(() => LineStatus.lengthKm(LINES.find(f => f.properties.id === 'ui-sinseol-bangak').properties, 0))).toBe(3.94);
  await ctx.close();
});

test('[R-352d] 1440 지도 메뉴 바깥 클릭 → 메뉴만 닫히고 사이드바 체크박스는 그대로', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 1440, 900);
  // 로컬 검사 때처럼 사이드바 노선 목록이 보이게 내려 둔다
  await page.evaluate(() => document.querySelector('#line-list .line-item[data-line-id="seoul-subway-line-5"]').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
  await page.locator('#map-menu-btn').click();
  await expect(page.locator('#map-dropdown')).toHaveClass(/open/);
  // 메뉴에 가리지 않은 사이드바 노선 체크박스 하나
  const pt = await page.evaluate(() => {
    for (const cb of document.querySelectorAll('#line-list .line-item input[type=checkbox]')) {
      const r = cb.getBoundingClientRect();
      if (r.width === 0 || r.bottom > innerHeight || r.top < 0) continue;
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (document.elementFromPoint(x, y) === cb) return { x, y, id: cb.closest('.line-item').dataset.lineId, on: cb.checked };
    }
    return null;
  });
  expect(pt, '보이는 체크박스').not.toBeNull();
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#map-dropdown')).not.toHaveClass(/open/);
  const now = await page.evaluate(id => document.querySelector(`#line-list .line-item[data-line-id="${id}"] input`).checked, pt.id);
  expect(now, '체크박스가 바뀌지 않음').toBe(pt.on);
  // 메뉴가 닫힌 뒤에는 평소처럼 눌린다
  await page.mouse.click(pt.x, pt.y);
  expect(await page.evaluate(id => document.querySelector(`#line-list .line-item[data-line-id="${id}"] input`).checked, pt.id)).toBe(!pt.on);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});

test('[R-352d] 390 더보기 시트 바깥 지도 역 누름 → 시트만 닫히고 역 정보는 안 열림', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  await page.locator('#tabbar [data-tab="more"]').tap();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('tb-more-open'))).toBe(true);
  await page.waitForTimeout(400);
  await tapStation(page, ID.gwang, { where: 'center' });
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => document.body.classList.contains('tb-more-open')), '시트 닫힘').toBe(false);
  await expect(popup(page)).toHaveCount(0);
  // 시트가 닫힌 뒤에는 같은 역 누름이 평소처럼 열린다
  await tapStation(page, ID.gwang, { where: 'center' });
  await expect(popup(page)).toBeVisible();
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});
