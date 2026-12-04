// 회귀(로컬 검사 v343 작은 것 4, 12-04): '새 버전이 있어요' 띠가 폰(390)에서 역 정보 [여기서 출발]·[여기로 도착]을 덮던 것
// → 폰·태블릿은 검색줄 아래로. 처음 온 사람(서비스 워커 없던 브라우저)에게는 띠가 안 떠야 한다.
import { test, expect } from '@playwright/test';
import { open, tapStation, popup, ID } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('[R-343t] 390 역 정보 열린 채 새 버전 띠 → 출발·도착 단추·탭바와 안 겹침', async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  await tapStation(page, ID.gwang);
  await popup(page).getByRole('button', { name: '역 정보', exact: true }).click();
  await expect(page.getByRole('button', { name: /여기서 출발/ }).first()).toBeVisible();
  // controllerchange 때 sw-register.js 가 만드는 것과 같은 띠
  await page.evaluate(() => { const t = document.createElement('div'); t.id = 'update-toast'; t.setAttribute('role', 'status'); t.innerHTML = '<span>새 버전이 있어요</span><button type="button">새로고침</button>'; document.body.appendChild(t); });
  const r = await page.evaluate(() => {
    const box = e => e.getBoundingClientRect().toJSON();
    const btns = [...document.querySelectorAll('button')].filter(b => /여기서 출발|여기로 도착/.test(b.textContent) && b.offsetParent).map(box);
    const tab = document.querySelector('#tabbar, .tabbar, nav[aria-label*="탭"]');
    return { toast: box(document.getElementById('update-toast')), btns, tab: tab && tab.offsetParent ? box(tab) : null };
  });
  expect(r.btns.length, '출발·도착 단추').toBe(2);
  for (const b of r.btns) expect(overlap(r.toast, b), '띠가 단추를 덮음').toBe(false);
  if (r.tab) expect(overlap(r.toast, r.tab), '띠가 탭바를 덮음').toBe(false);
  expect(r.toast.top).toBeGreaterThanOrEqual(0);
  await ctx.close();
});

test('[R-343t] 처음 온 사람(서비스 워커 켬, 빈 브라우저) → 새 버전 띠 없음', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.addInitScript(() => { localStorage.setItem('krrail-guide-seen', '1'); localStorage.setItem('umami.disabled', '1'); });
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('로드됨', { timeout: 30_000 });
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator('#update-toast')).toHaveCount(0);
  await ctx.close();
});
