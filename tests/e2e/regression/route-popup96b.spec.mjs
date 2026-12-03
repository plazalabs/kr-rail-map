// 회귀(v339, 로컬 검사 v338 5번): 폰 360px 에서 광화문 [출발] → 길찾기 칸이 올라온 뒤 그 위 빈 곳의 역을 누르면
// 말풍선 단추 셋이 모두 실제로 눌려야 한다. 왼쪽 끝 역(강남, x≈70)은 말풍선이 옆으로 밀리면서 방향이 'top'으로
// 뒤집혀 길찾기 칸 밑에 깔렸고 [도착]을 누르면 #route-from 이 눌렸다.
import { test, expect } from '@playwright/test';
import { open, tapStation, popup, fields, waitRoute } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

const idOf = (page, name) => page.evaluate(n => STATIONS.find(f => f.properties.name_ko === n).properties.id, name);

// 길찾기 칸 위 빈 곳의 (x 비율) 자리에 역을 옮기고 실제로 누른다
async function tapAbovePanel(page, id, xAt) {
  const pt = await page.evaluate(([id, xAt]) => {
    const cv = map.getCanvas(), r = cv.getBoundingClientRect(), rp = document.getElementById('route-panel').getBoundingClientRect();
    const x = xAt < 1 ? Math.round(innerWidth * xAt) : xAt;
    let y = null;
    for (let yy = Math.round(rp.top - 40); yy > 60; yy -= 6) if (document.elementFromPoint(x, yy) === cv) { y = yy; break; }
    if (y == null) return null;
    const s = STATIONS.find(f => f.properties.id === id);
    map.jumpTo({ center: s.geometry.coordinates, zoom: 13 });
    const p = map.project(s.geometry.coordinates);
    map.panBy([p.x - (x - r.x), p.y - (y - r.y)], { duration: 0 });
    const q = map.project(s.geometry.coordinates);
    return { x: r.x + q.x, y: r.y + q.y };
  }, [id, xAt]);
  expect(pt, '길찾기 칸 위 빈 자리').not.toBeNull();
  await page.waitForTimeout(400);
  await page.touchscreen.tap(pt.x, pt.y);
  await expect(popup(page)).toBeVisible();
  await page.waitForTimeout(250);
}

// 단추 가운데를 눌렀을 때 실제로 그 단추가 눌리나
const btnHits = page => page.evaluate(() => [...document.querySelectorAll('.st-popup button')].map(b => {
  const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return [b.textContent.trim(), !!t && b.contains(t)];
}));

for (const [label, xAt, dest] of [['왼쪽 끝', 70, '강남'], ['가운데', 0.5, '삼성'], ['오른쪽 끝', 290, '강남']]) {
  test(`[R-96b] 360px 광화문 [출발] 뒤 길찾기 칸 위 ${label} 역 → 말풍선 단추 셋 다 눌림 → 경로`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, 360, 740);
    await tapStation(page, await idOf(page, '광화문'));
    await popup(page).getByRole('button', { name: '출발', exact: true }).click();
    await expect(popup(page)).toHaveCount(0);
    await expect(page.locator('#route-panel')).toBeVisible();
    await tapAbovePanel(page, await idOf(page, dest), xAt);
    await expect(popup(page)).toContainText(dest);
    expect(await btnHits(page), '단추 가운데 = 그 단추').toEqual([['출발', true], ['도착', true], ['역 정보', true]]);
    const b = await page.evaluate(() => document.querySelector('.st-popup').closest('.maplibregl-popup').getBoundingClientRect().toJSON());
    expect(b.left, '화면 왼쪽 안').toBeGreaterThanOrEqual(0);
    expect(b.right, '화면 오른쪽 안').toBeLessThanOrEqual(360);
    // 사람처럼 [도착] 가운데를 실제로 누른다
    const db = await popup(page).getByRole('button', { name: '도착', exact: true }).boundingBox();
    await page.touchscreen.tap(db.x + db.width / 2, db.y + db.height / 2);
    await waitRoute(page);
    expect(await fields(page)).toEqual({ from: '광화문', to: dest });
    await expect(page.locator('#status')).toContainText('광화문 → ' + dest);
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}
