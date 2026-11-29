// 회귀(숙제 43, 로컬 검사 11-29): 노선 이름 검색이 역 검색을 가로채지 않는다.
// 노선 이름·별칭을 그대로 친 경우(신림선·2호선)만 노선 줄이 맨 위, 이름 일부만 같은 노선(의정부 → 의정부경전철,
// 서울역 → GTX-A 서울역~수서)은 역 뒤 — 엔터·↓엔터가 역으로 간다. 길찾기 자동완성에는 노선이 안 섞인다.
import { test, expect } from '@playwright/test';
import { open } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

async function firstHits(page, q) {
  const box = page.getByRole('combobox', { name: '역 검색' });
  // 휴대폰은 검색창이 접혀 있다 — '역 검색 열기' 단추부터
  if (!(await box.isVisible())) await page.getByRole('button', { name: '역 검색 열기' }).click();
  await box.click();
  await box.fill(q);
  await expect(page.locator('#search-results')).toBeVisible();
  return page.locator('#search-results [role=option]').evaluateAll(els => els.slice(0, 3).map(e => ({ line: e.classList.contains('hit-line'), name: (e.querySelector('.hit-name') || e).textContent.trim() })));
}

for (const [w, h] of [[390, 844], [1440, 900]]) {
  test(`[R-43] 역 이름이 노선보다 먼저 · 노선 이름은 노선 먼저 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    const uij = await firstHits(page, '의정부');
    expect(uij[0], '의정부 첫 줄 = 역').toMatchObject({ line: false, name: '의정부' });
    const seoul = await firstHits(page, '서울역');
    expect(seoul[0].line, '서울역 첫 줄 = 역').toBe(false);
    const sillim = await firstHits(page, '신림선');
    expect(sillim[0], '신림선 첫 줄 = 노선').toMatchObject({ line: true });
    expect(sillim[0].name).toContain('신림선');
    const two = await firstHits(page, '2호선');
    expect(two[0].line, '2호선 첫 줄 = 노선').toBe(true);
    expect(two[0].name).toContain('2호선');
    // 의정부 엔터 → 의정부역 상세
    await firstHits(page, '의정부');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#sd-panel')).toBeVisible();
    await expect(page.locator('#sd-panel')).toContainText('의정부');
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });

  test(`[R-111] 노선만 보기(신림선) 뒤 다른 노선의 역(의정부)을 고르면 그 역 노선이 다시 보임 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    await firstHits(page, '신림선');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#status')).toContainText('신림선 노선만 표시 중');
    expect(await page.evaluate(() => visibleLines.size), '신림선만').toBe(1);
    await firstHits(page, '의정부');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#sd-panel')).toBeVisible();
    const st = await page.evaluate(() => {
      const s = STATIONS.find(x => x.properties.name_ko === '의정부');
      return { lines: s.properties.lines, on: s.properties.lines.filter(id => visibleLines.has(id)).length, size: visibleLines.size };
    });
    expect(st.on, '의정부역 노선이 켜짐 ' + JSON.stringify(st)).toBeGreaterThan(0);
    expect(st.size, '범위 노선 전체로 돌아옴').toBeGreaterThan(1);
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}
