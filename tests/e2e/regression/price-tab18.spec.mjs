// 회귀(숙제 18, 회장 결정 11-17): 철도 모드(첫 방문 기본)도 역 상세에 '시세' 탭.
// 잠긴 E-22 는 첫 방문 검색칸이 접힌 패널 안이라 칸을 못 찾아 멈춤(제안 scratch/locked-test-proposals/E-22.md) — 같은 뜻을 여기서 본다.
// 기준: 교통·시세·이야기(개발 없음) · 시세 탭을 누르기 전엔 station-price.json 안 받음 · 누르면 '법정동 실거래' 요약 + [투자] 안내 글
//       · 투자 모드 켜기 버튼 없음 · 투자 모드에서는 개발 탭 있고 안내 글 없음.
import { test, expect } from '@playwright/test';

async function boot(page, invest) {
  await page.addInitScript(({ invest }) => {
    localStorage.setItem('krrail-guide-seen', '1');
    localStorage.setItem('krrail-invest-tip-seen', '1');
    localStorage.setItem('krrail-seen', String(Date.now()));
    if (invest) localStorage.setItem('krrail-mode', 'invest');
  }, { invest });
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('로드됨', { timeout: 20_000 });
}
async function open(page, q) {
  const box = page.getByRole('combobox', { name: '역 검색' });
  await box.fill(q);
  await page.waitForTimeout(400);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const sd = page.locator('#sd-panel');
  await expect(sd).toBeVisible();
  return sd;
}

test('[R-18] 철도 모드: 상계 역 상세 = 교통·시세·이야기, 시세 탭 누를 때 받음 · 요약 + 안내 글', async ({ page }) => {
  const priceReq = [];
  page.on('request', r => { if (/station-price\.json/.test(r.url())) priceReq.push(r.url()); });
  await boot(page, false);
  const sd = await open(page, '상계');
  await expect(sd.getByRole('tab')).toHaveText(['교통', '시세', '이야기']);
  await expect(sd.locator('.sd-mode-on')).toHaveCount(0);
  await expect(sd).not.toContainText('투자 모드 켜기');
  await page.waitForTimeout(1500);
  expect(priceReq, '시세 탭 누르기 전엔 받지 않음').toHaveLength(0);
  await sd.getByRole('tab', { name: '시세' }).click();
  const pane = sd.locator('#sd-pane-p');
  await expect(pane).toContainText('법정동 실거래', { timeout: 20_000 });
  await expect(pane).toContainText('단지·전세가율·실거래까지 보려면 툴바의 [투자]를 켜세요');
  await expect(sd.getByRole('tab', { name: '시세' })).toHaveAttribute('aria-selected', 'true');
  expect(priceReq.length).toBeGreaterThan(0);
  expect(await sd.innerText()).not.toMatch(/NaN|undefined|Infinity|\[object/);
  // 다른 역으로 옮겨도 시세 탭 그대로(탭 기억)
  const sd2 = await open(page, '노원');
  await expect(sd2.getByRole('tab', { name: '시세' })).toHaveAttribute('aria-selected', 'true');
  await expect(sd2.locator('#sd-pane-p')).toContainText('법정동 실거래', { timeout: 20_000 });
});

test('[R-18] 투자 모드: 상계 = 교통·시세·개발·이야기, 안내 글 없음', async ({ page }) => {
  await boot(page, true);
  const sd = await open(page, '상계');
  await expect(sd.getByRole('tab')).toHaveText(['교통', '시세', '개발', '이야기']);
  await sd.getByRole('tab', { name: '시세' }).click();
  await expect(sd.locator('#sd-pane-p')).toContainText('법정동 실거래', { timeout: 20_000 });
  await expect(sd).not.toContainText('툴바의 [투자]를 켜세요');
});
