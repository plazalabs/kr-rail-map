// 회귀(숙제 116): 노선도를 열면 폰에서 약 3초 빈 회색 화면(배치 계산이 매번 처음부터, 폰 CPU 4배 느림 실측 2.3~2.9초).
// 기준: ① 열자마자 '노선도 그리는 중…' 이 보인다(빈 회색 아님) ② 닫았다 다시 열면 처음 계산한 자리를 그대로 쓴다(역 점 좌표가 같다)
//       ③ 계산 전에 닫아도 오류 없이 닫힌다.
import { test, expect } from '@playwright/test';
test.describe.configure({ timeout: 120_000 });

async function boot(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('krrail-guide-seen', '1');
    localStorage.setItem('krrail-seen', String(Date.now()));
    localStorage.setItem('umami.disabled', '1');
  });
  await page.route('https://cloud.umami.is/**', r => r.abort());
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto('./');
  await page.waitForFunction(() => typeof dataReady !== 'undefined' && dataReady === true, null, { timeout: 30_000 });
  return errs;
}
const dots = page => page.evaluate(() => [...document.querySelectorAll('#diagram-overlay .dg-canvas svg circle')].slice(0, 400).map(c => c.getAttribute('cx') + ',' + c.getAttribute('cy')).join(' '));

test('[R-116] 노선도: 열자마자 그리는 중 글자 · 다시 열면 같은 자리 · 계산 전 닫기', async ({ page }) => {
  const errs = await boot(page);
  const wait = await page.evaluate(() => { DiagramMode.enter(); const w = document.querySelector('#diagram-overlay .dg-wait'); return w ? w.textContent : null; });
  expect(wait, '열자마자 안내 글').toContain('그리는 중');
  await expect(page.locator('#diagram-overlay .dg-canvas svg')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#diagram-overlay .dg-wait')).toHaveCount(0);
  const first = await dots(page);
  expect(first.length).toBeGreaterThan(0);
  await page.evaluate(() => DiagramMode.exit());
  await page.evaluate(() => DiagramMode.enter());
  await expect(page.locator('#diagram-overlay .dg-canvas svg')).toBeVisible({ timeout: 30_000 });
  expect(await dots(page), '두 번째도 같은 자리(배치 다시 계산 안 함 — 계산에는 무작위가 섞여 매번 조금 달랐다)').toBe(first);
  // 계산 전에 바로 닫기
  await page.evaluate(() => { DiagramMode.exit(); DiagramMode.enter(); DiagramMode.exit(); });
  await page.waitForTimeout(500);
  await expect(page.locator('#diagram-overlay')).toHaveCount(0);
  expect(errs).toEqual([]);
});
