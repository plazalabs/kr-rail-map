// 회귀(v342 · 로컬 검사 v341 8번 · 회장님 결정 12-04): 카드 공유 단추
// 기준: PC(마우스, pointer: fine)는 공유 창 없이 바로 저장(download) — 공유가 되는 크롬이어도
//       폰·태블릿(손가락, pointer: coarse)은 지금처럼 공유 창(navigator.share)에 파일을 담아 부름
import { test, expect } from '@playwright/test';
test.describe.configure({ timeout: 120_000 });

// 공유가 되는 크롬 흉내(회장님 PC 처럼 canShare=true) — 부른 횟수만 센다
const STUB = () => {
  window.__shareCalls = 0;
  Object.defineProperty(Navigator.prototype, 'canShare', { value: () => true, configurable: true });
  Object.defineProperty(Navigator.prototype, 'share', { value: (d) => { window.__shareCalls++; window.__sharedName = d && d.files && d.files[0] && d.files[0].name; return Promise.resolve(); }, configurable: true });
  localStorage.setItem('krrail-guide-seen', '1');
  localStorage.setItem('krrail-invest-tip-seen', '1');
  localStorage.setItem('krrail-seen', String(Date.now()));
  localStorage.setItem('umami.disabled', '1');
};
async function boot(page) {
  await page.addInitScript(STUB);
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('로드됨', { timeout: 30_000 });
  await page.waitForFunction(() => typeof StationAccess !== 'undefined' && StationAccess.isReady(), null, { timeout: 30_000 });
}
async function openBox(page, name) {
  await page.evaluate(n => showStation(STATIONS.find(f => f.properties.name_ko === n)), name);
  await page.waitForFunction(() => typeof MinuteValue !== 'undefined' && MinuteValue.isReady(), null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  const box = page.locator('#sd-pane-t [data-minute-value]');
  await expect(box).toBeVisible();
  return box.getByRole('button', { name: /카드로 공유/ });
}

test('[R-342] 1280 PC(canShare=true): 공유 창 없이 바로 1분의값_상계.png 저장', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await boot(page);
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(false);
  const btn = await openBox(page, '상계');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), btn.click()]);
  expect(dl.suggestedFilename()).toBe('1분의값_상계.png');
  expect(await page.evaluate(() => window.__shareCalls), 'PC 에서 공유 창을 부르면 안 됨').toBe(0);
});

for (const [w, h] of [[390, 844], [820, 1180]]) {
  test(`[R-342] ${w} 손가락 화면: 공유 창에 1분의값_상계.png 를 담아 부름(저장 안 함)`, async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await boot(page);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), '시험 환경이 손가락 화면이어야 함').toBe(true);
    const btn = await openBox(page, '상계');
    let downloaded = false; page.on('download', () => { downloaded = true; });
    await btn.click();
    await page.waitForFunction(() => window.__shareCalls > 0, null, { timeout: 20_000 });
    expect(await page.evaluate(() => window.__sharedName)).toBe('1분의값_상계.png');
    await page.waitForTimeout(500);
    expect(downloaded, '공유했으면 따로 저장 안 함').toBe(false);
    await ctx.close();
  });
}
