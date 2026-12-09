// 회귀(계보 1b — ladder.html): ① 내 단지 순위표 · ② 사다리 한 칸 위.
// 기준: 화면 숫자 = data/ladder-index.json 그대로 · 기본 단지 = 종로구 등재 단지 중 세대수 최대(이름 하드코딩 없음) ·
//       few 단지는 순위·카드 숨김 · [다른 위 단지 고르기] 후보는 now > 내 now 만 · PC 카드 = 바로 저장(계보_{이름}.png) ·
//       390px 가로 넘침 없음 · 금지어 없음
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
test.describe.configure({ timeout: 120_000 });

const IDX = JSON.parse(fs.readFileSync(new URL('../../../data/ladder-index.json', import.meta.url), 'utf8'));
const BANNED = [/저평가/, /고평가/, /기회/, /바닥/, /꼭지/, /오를/, /떨어질/, /사세요/, /갈아타라/, /투자 추천/];
const byId = Object.fromEntries(IDX.complexes.map(c => [c.id, c]));
const jongno = IDX.complexes.filter(c => c.sgg === '종로구').sort((a, b) => (b.h - a.h) || (a.id < b.id ? -1 : 1))[0];

async function open(page, w, q = '') {
  await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
  await page.addInitScript(() => { localStorage.setItem('umami.disabled', '1'); });
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./ladder.html' + q);
  await expect(page.locator('#r-name')).not.toBeEmpty({ timeout: 20_000 });
}

test('[R-L1] 390 기본 단지 = 종로구 세대수 최대 · 숫자 = JSON · 넘침·금지어 없음', async ({ page }) => {
  await open(page, 390);
  await expect(page.locator('#r-name')).toContainText(jongno.display_name);
  await expect(page.locator('#r-ratio')).toContainText(String(jongno.ratio_now));
  await expect(page.locator('#r-rank-line')).toContainText(String(IDX.ranked_count));
  await expect(page.locator('#r-rank-line')).toContainText(String(jongno.rank));
  if (jongno.up.status === 'found') await expect(page.locator('#up-body')).toContainText(jongno.up.display_name);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(sw).toBeLessThanOrEqual(390);
  const txt = await page.locator('body').innerText();
  for (const re of BANNED) expect(txt, String(re)).not.toMatch(re);
  await expect(page.locator('#base-text')).toContainText('몇분컷 55');
  // 기준 줄에 55곳 이름을 늘어놓지 않음 · [?] 열면 시가총액 상위 55곳 설명 · 명단 55곳(접힘)
  for (const c of IDX.base.current.slice(0, 3)) await expect(page.locator('#base-text')).not.toContainText(c.display_name);
  await page.locator('#base-help-btn').click();
  await expect(page.locator('#base-help')).toContainText('상위 55곳');
  await expect(page.locator('#leader55-list li')).toHaveCount(IDX.base.current.length);
  await expect(page.locator('#leader55-list')).toBeHidden();
  await expect(page.locator('#sec-y55')).toBeVisible();
  await page.screenshot({ path: 'test-results/ladder-390.png', fullPage: true });
});

test('[R-L2] few 단지 = 순위·카드 숨김, "최근 거래 적음"', async ({ page }) => {
  const few = IDX.complexes.find(c => c.now == null);
  await open(page, 390, '?apt=' + encodeURIComponent(few.id));
  await expect(page.locator('#r-name')).toContainText(few.display_name);
  await expect(page.locator('#card-rank')).toContainText('최근 거래 적음');
  await expect(page.locator('#btn-card')).toBeHidden();
});

test('[R-L3] 다른 위 단지 고르기 = 내 now 보다 비싼 곳만 · 고르면 상자 바뀜', async ({ page }) => {
  const me = IDX.complexes.filter(c => c.up && c.up.status === 'found' && c.up.narrow_ok)[0];
  await open(page, 390, '?apt=' + encodeURIComponent(me.id));
  await page.locator('#btn-pick-up').click();
  const items = page.locator('#up-pick [data-up-id]');
  await expect(items.first()).toBeVisible({ timeout: 20_000 });
  const ids = await page.locator('#up-pick [data-up-id]').evaluateAll(els => els.map(e => e.getAttribute('data-up-id')));
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) expect(byId[id].now, id).toBeGreaterThan(me.now);
  const pickId = ids.find(id => id !== me.up.id) || ids[0];
  await page.locator(`#up-pick [data-up-id="${pickId}"]`).first().click();
  await expect(page.locator('#up-body')).toContainText(byId[pickId].display_name);
  const bb = await page.locator(`#up-pick [data-up-id]`).first().boundingBox().catch(() => null);
  if (bb) expect(bb.height).toBeGreaterThanOrEqual(44);
});

test('[R-L3b] 검색어 없을 때 위 단지 목록 = 내 바로 위부터 가까운 순 · 기본 한 칸 위 포함 · 더 있으면 안내', async ({ page }) => {
  await open(page, 390); // 기본 = 종로구 세대수 최대
  await page.locator('#btn-pick-up').click();
  await expect(page.locator('#up-pick [data-up-id]').first()).toBeVisible({ timeout: 20_000 });
  const ids = await page.locator('#up-pick [data-up-id]').evaluateAll(els => els.map(e => e.getAttribute('data-up-id')));
  const nows = ids.map(id => byId[id].now);
  for (let i = 1; i < nows.length; i++) expect(nows[i], '가까운 순(현재값 오름)').toBeGreaterThanOrEqual(nows[i - 1]);
  expect(nows[0], '첫 줄 = 내 바로 위').toBe(Math.min(...IDX.complexes.filter(c => c.now != null && c.now > jongno.now).map(c => c.now)));
  if (jongno.up.status === 'found') expect(ids, '기본 한 칸 위가 목록에').toContain(jongno.up.id);
  if (ids.length >= 40) await expect(page.locator('#up-pick .pick-empty')).toContainText('이름·구로 찾기');
});

test('[R-L4] 1280 카드 = 바로 저장 계보_{이름}.png', async ({ page }) => {
  await open(page, 1280);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), page.locator('#btn-card').click()]);
  expect(dl.suggestedFilename()).toBe('계보_' + jongno.display_name + '.png');
  await dl.saveAs('test-results/ladder-card.png');
  await page.screenshot({ path: 'test-results/ladder-1280.png', fullPage: true });
});
