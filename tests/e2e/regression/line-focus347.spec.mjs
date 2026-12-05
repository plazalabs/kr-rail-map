// 회귀(로컬 검사 v346 → v347, 12-05)
// 1) 역이 0개인 공사 중 노선(7호선 옥정~포천)도 선 좌표가 수도권 안이면 '수도권' 범위에 들어간다(지도·목록·숫자).
// 2) 노선을 검색해 '○○ 노선만 표시 중'이 되면 그 노선 설명(note)·개통(opened)이 화면 글(#line-focus-card)로 보인다 — 폰(390)에서도.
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
}

for (const [w, h] of [[390, 844], [1280, 800]]) {
  test(`[R-347a] 옥정~포천(역 0개)이 수도권 범위에 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    const r = await page.evaluate(() => {
      const id = 'okjeong-pocheon-line';
      const noSt = LINES.filter(f => !STATIONS.some(s => (s.properties.lines || []).includes(f.properties.id))).map(f => f.properties.id);
      const sc = document.querySelector('.scope-count, #scope-count');
      return { scope, inMetro: metroIds.has(id), depot: ['seoul-metro-line-4-nowon-chang-dong-line', 'seoul-metro-line-4-chang-dong-depot-line'].map(x => metroIds.has(x)), visible: visibleLines.has(id), noSt,
        scopeN: scopeLines().length, countText: sc ? sc.textContent : null,
        listed: [...document.querySelectorAll('#line-list label, .line-list label, label')].some(l => /옥정.?포천/.test(l.textContent)),
        filter: JSON.stringify(map.getFilter('rail-lines-unopened') || '') };
    });
    expect(r.scope).toBe('metro');
    expect(r.noSt, '역 0개 노선에 옥정~포천 포함').toContain('okjeong-pocheon-line');
    // 운행 중인 역 0개 연결·기지 선로는 수도권에 넣지 않는다 (회장 결정 12-05, 로컬 검사 v347)
    expect(r.depot, '노원창동선·창동기지선 수도권 제외').toEqual([false, false]);
    expect(r.inMetro, 'metroIds').toBe(true);
    expect(r.visible, 'visibleLines').toBe(true);
    expect(r.listed, '노선 목록에 나옴').toBe(true);
    expect(r.filter, '미개통 층 필터에 들어감').toContain('okjeong-pocheon-line');
    if (r.countText) expect(r.countText).toContain(`${r.scopeN}개 노선`);
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });

  test(`[R-347b] 노선 고르면 설명 카드에 note·opened 글 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    const card = page.locator('#line-focus-card');
    await pickLine(page, '신안산선');
    await expect(card).toBeVisible();
    await expect(card).toContainText('신안산선');
    await expect(card).toContainText('정거장 위치 공식 확인 중');
    await expect(card).toContainText('한양대(ERICA)·호수');
    await expect(card).toContainText('2028년 하반기~2029년 전망');
    const geo = await page.evaluate(() => {
      const c = document.getElementById('line-focus-card'), b = c.getBoundingClientRect().toJSON();
      const tab = document.querySelector('#tabbar, .tabbar, nav[aria-label*="탭"]');
      return { b, vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth,
        cardOverflowX: c.scrollWidth - c.clientWidth, tab: tab && tab.offsetParent ? tab.getBoundingClientRect().toJSON() : null };
    });
    expect(geo.b.left, '왼쪽 잘림').toBeGreaterThanOrEqual(0);
    expect(geo.b.right, '오른쪽 잘림').toBeLessThanOrEqual(geo.vw);
    expect(geo.b.top).toBeGreaterThanOrEqual(0);
    expect(geo.b.bottom).toBeLessThanOrEqual(geo.vh);
    expect(geo.docW, '페이지 가로 넘침').toBeLessThanOrEqual(geo.vw);
    expect(geo.cardOverflowX, '카드 안 가로 넘침').toBeLessThanOrEqual(1);
    if (geo.tab) expect(overlap(geo.b, geo.tab), '탭바와 겹침').toBe(false);

    await pickLine(page, '대장홍대선');
    await expect(card).toContainText('대장홍대선');
    await expect(card).toContainText('2031년');
    await expect(card).not.toContainText('신안산선');
    await pickLine(page, '위례선');
    await expect(card).toContainText('위례선');
    await expect(card).toContainText('2027년');

    await card.getByRole('button', { name: '설명 닫기' }).click();
    await expect(card).toBeHidden();
    // 다시 고른 뒤 범위 단추로 바꾸면 닫힘
    await pickLine(page, '신안산선');
    await expect(card).toBeVisible();
    await page.evaluate(() => setScope('metro'));
    await expect(card).toBeHidden();
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}
