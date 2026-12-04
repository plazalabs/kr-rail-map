// 회귀(로컬 검사 v343 작은 것 3·6, 12-04)
// 3: 1280 첫 화면 GTX 안내 카드 제목 왼쪽이 패널 접기 손잡이(#sidebar-toggle)에 가렸음
// 6: 390 ladder.html 단지 찾기 칸 안내 글자가 칸 끝에서 잘렸음
import { test, expect } from '@playwright/test';
test.describe.configure({ timeout: 90_000 });
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('[R-343s3] 1280 처음 온 사람 안내 카드 ↔ 패널 접기 손잡이 안 겹침 · 카드 화면 안', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('umami.disabled', '1'));
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./');
  await expect(page.locator('#guide-card')).toBeVisible({ timeout: 30_000 });
  const r = await page.evaluate(() => ({
    card: document.getElementById('guide-card').getBoundingClientRect().toJSON(),
    tog: document.getElementById('sidebar-toggle').getBoundingClientRect().toJSON(),
    hit: (() => { const q = document.getElementById('gd-q').getBoundingClientRect(); const e = document.elementFromPoint(q.left + 2, q.top + q.height / 2); return !!e && document.getElementById('guide-card').contains(e); })(),
  }));
  expect(overlap(r.card, r.tog), '카드가 손잡이와 겹침').toBe(false);
  expect(r.hit, '제목 왼쪽 끝이 다른 것에 가림').toBe(true);
  expect(r.card.right).toBeLessThanOrEqual(1280);
  // 패널 접은 상태(로컬 검사 v344 작은 것 4): 펴기 손잡이와도 안 겹침
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('body')).toHaveClass(/sidebar-hidden/);
  await page.waitForTimeout(400);
  const r2 = await page.evaluate(() => ({ card: document.getElementById('guide-card').getBoundingClientRect().toJSON(), tog: document.getElementById('sidebar-toggle').getBoundingClientRect().toJSON() }));
  expect(overlap(r2.card, r2.tog), '접은 상태 카드가 손잡이와 겹침').toBe(false);
  await ctx.close();
});

test('[R-343s6] 390 ladder.html 단지 찾기 안내 글자 칸 안에 다 들어감', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.goto('./ladder.html');
  const inp = page.locator('#apt-q');
  await expect(inp).toBeVisible({ timeout: 30_000 });
  const fit = await inp.evaluate(el => {
    const cs = getComputedStyle(el), c = document.createElement('canvas').getContext('2d');
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 24; // 검색 지우기 단추 자리
    return { w: c.measureText(el.placeholder).width, room };
  });
  expect(fit.w, JSON.stringify(fit)).toBeLessThanOrEqual(fit.room);
  await ctx.close();
});
