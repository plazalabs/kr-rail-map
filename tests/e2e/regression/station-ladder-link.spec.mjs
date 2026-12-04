// 회귀(회장 결정 12-04): 역 상세 [시세] → 서울 역만 '이 동네 국평 단지 계보 보기 →' (ladder.html?gu=&dong=)
// 링크로 온 계보 화면은 그 동(없으면 구) 등재 단지 중 세대수 최대를 보여 주고 이유를 한 줄로 말한다.
import { test, expect } from '@playwright/test';
import { open, tapStation, popup } from './lib-route-tap.mjs';
import fs from 'node:fs';
test.describe.configure({ timeout: 120_000 });
const IDX = JSON.parse(fs.readFileSync('data/ladder-index.json', 'utf8'));
const idOf = (page, name) => page.evaluate(n => STATIONS.find(f => f.properties.name_ko === n).properties.id, name);

async function priceTab(page, name) {
  await tapStation(page, await idOf(page, name));
  await popup(page).getByRole('button', { name: '역 정보', exact: true }).click();
  await page.locator('#sd-tab-p').click();
  await expect(page.locator('#sd-body .sd-price-sec').first()).toBeVisible({ timeout: 30_000 });
}

test('[R-343L] 390 동대문(종로구) 시세 → 계보 링크 → 그 동네 세대수 최대 단지', async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  await priceTab(page, '동대문');
  const a = page.locator('#sd-body a.sd-ladder');
  await expect(a).toBeVisible();
  await expect(a).toHaveText('이 동네 국평 단지 계보 보기 →');
  const href = await a.getAttribute('href');
  const u = new URL(href, 'http://x/');
  const gu = u.searchParams.get('gu'), dong = u.searchParams.get('dong');
  expect(gu).toBe('종로구');
  const bb = await a.boundingBox();
  expect(bb.height).toBeGreaterThanOrEqual(44);
  await a.click();
  await page.waitForURL(/ladder\.html/);
  const inDong = IDX.complexes.filter(c => c.sgg === gu && c.dong === dong);
  const pool = inDong.length ? inDong : IDX.complexes.filter(c => c.sgg === gu);
  const best = pool.reduce((b, c) => ((c.h || 0) > (b.h || 0) || ((c.h || 0) === (b.h || 0) && c.id < b.id)) ? c : b);
  await expect(page.locator('#r-name')).toContainText(best.display_name, { timeout: 30_000 });
  await expect(page.locator('#load-msg')).toContainText('세대수가 가장 많은 단지');
  await ctx.close();
});

test('[R-343L] 서울 밖 같은 이름 구(인천 중구 동인천) 시세 → 계보 링크 없음', async ({ browser }) => {
  const { ctx, page } = await open(browser, 1280, 800);
  await priceTab(page, '동인천');
  await expect(page.locator('#sd-body a.sd-ladder')).toHaveCount(0);
  await ctx.close();
});
