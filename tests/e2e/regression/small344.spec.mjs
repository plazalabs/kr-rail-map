// 회귀(로컬 검사 v344 작은 것 2·3, 12-04): 폰(390)에서 위로 옮긴 '새 버전이 있어요' 띠가
// 2: 지도 역 말풍선의 역 이름을 가림 → 말풍선이 이름까지 보이는 방향을 고른다
// 3: ☰ 메뉴를 연 채 메뉴 머리 글자를 덮음 → 메뉴 연 동안 띠 숨김, 닫으면 다시 보임
import { test, expect } from '@playwright/test';
import { open, tapStation, popup, ID } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

const addToast = page => page.evaluate(() => { const t = document.createElement('div'); t.id = 'update-toast'; t.setAttribute('role', 'status'); t.innerHTML = '<span>새 버전이 있어요</span><button type="button">새로고침</button>'; document.body.appendChild(t); });

test('[R-344s] 390 새 버전 띠 뜬 채 역 누름 → 말풍선 역 이름이 띠에 안 가림', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  await addToast(page);
  await tapStation(page, ID.gwang);
  await expect(popup(page)).toBeVisible();
  const r = await page.evaluate(() => {
    const nm = document.querySelector('.st-popup .st-name').getBoundingClientRect();
    const t = document.elementFromPoint(nm.left + nm.width / 2, nm.top + nm.height / 2);
    return { name: nm.toJSON(), hit: !!(t && t.closest('.st-popup')), toast: document.getElementById('update-toast').getBoundingClientRect().toJSON() };
  });
  expect(r.hit, '역 이름 가운데가 눌리는 자리(띠에 안 가림) ' + JSON.stringify(r)).toBe(true);
  // 출발·도착 단추도 그대로 눌림
  for (const name of ['출발', '도착']) {
    const ok = await popup(page).getByRole('button', { name, exact: true }).evaluate(b => { const q = b.getBoundingClientRect(); const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!(t && b.contains(t)); });
    expect(ok, name + ' 단추 눌림').toBe(true);
  }
  expect(errs).toEqual([]);
  await ctx.close();
});

test('[R-344s] 390 ☰ 메뉴 연 동안 새 버전 띠 숨김 → 닫으면 다시 보임', async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  await addToast(page);
  await expect(page.locator('#update-toast')).toBeVisible();
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('body')).toHaveClass(/drawer-open/);
  await expect(page.locator('#update-toast')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toHaveClass(/drawer-open/);
  await expect(page.locator('#update-toast')).toBeVisible();
  await ctx.close();
});

// 5: 1280 처음 온 사람 — 안내 카드가 뜬 채 지도에서 역을 눌러 [역 정보] → 카드가 지도 가운데에 그대로 남았음
test('[R-344s5] 1280 안내 카드 뜬 채 역 정보 열면 카드 닫힘', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('umami.disabled', '1'));
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./');
  await expect(page.locator('#guide-card')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => typeof dataReady !== 'undefined' && dataReady === true, null, { timeout: 30_000 });
  await tapStation(page, ID.gwang);
  await popup(page).getByRole('button', { name: '역 정보', exact: true }).click();
  await expect(page.locator('#sd-panel, .sd-panel').first()).toBeVisible();
  await expect(page.locator('#guide-card')).toHaveCount(0);
  await ctx.close();
});

// v345 로컬 검사 1번: 화면 맨 위(띠 바로 위 y≈64) 역(혜화) → 어느 방향도 이름이 가렸음 → 지도를 내려 이름이 보여야
test('[R-345t] 390 새 버전 띠 바로 아래 역 → 말풍선 역 이름 보임 · 단추 눌림', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  await addToast(page);
  const pt = await page.evaluate(id => {
    const s = STATIONS.find(f => f.properties.id === id);
    map.jumpTo({ center: s.geometry.coordinates, zoom: 13 });
    const tb = document.getElementById('update-toast').getBoundingClientRect();
    // 로컬 검사 v345: 혜화 역 점 y≈64(검색줄 바로 아래 · 띠 66~126 바로 위) — 띠 옆 왼쪽에서 누름
    const r0 = map.getCanvas().getBoundingClientRect();
    const p = map.project(s.geometry.coordinates), wantY = Math.floor(tb.top) - 2 - r0.top, wantX = 40 - r0.left;
    map.panBy([p.x - wantX, p.y - wantY], { animate: false });
    const q = map.project(s.geometry.coordinates), r = map.getCanvas().getBoundingClientRect();
    return { x: r.left + q.x, y: r.top + q.y };
  }, ID.gwang);
  // 지도가 다 그려져 그 자리에서 역이 잡힐 때까지 기다림(전체 회귀에서 한 번 너무 일찍 눌러 말풍선 안 뜸, 12-04)
  await page.waitForFunction(id => {
    const s = STATIONS.find(f => f.properties.id === id), p = map.project(s.geometry.coordinates);
    const hit = map.queryRenderedFeatures([[p.x - 18, p.y - 18], [p.x + 18, p.y + 18]], { layers: ['rail-stations'] });
    return hit.length && hit[0].properties.id === id;
  }, ID.gwang, { timeout: 15_000 });
  await page.waitForTimeout(150);
  await page.touchscreen.tap(pt.x, pt.y);
  await expect(popup(page)).toBeVisible();
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => {
    const nm = document.querySelector('.st-popup .st-name').getBoundingClientRect();
    const t = document.elementFromPoint(nm.left + nm.width / 2, nm.top + nm.height / 2);
    return { hit: !!(t && t.closest('.st-popup')), name: nm.toJSON() };
  });
  expect(r.hit, '역 이름 가운데 보임 ' + JSON.stringify(r)).toBe(true);
  for (const name of ['출발', '도착']) {
    const ok = await popup(page).getByRole('button', { name, exact: true }).evaluate(b => { const q = b.getBoundingClientRect(); const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!(t && b.contains(t)); });
    expect(ok, name + ' 단추 눌림').toBe(true);
  }
  expect(errs).toEqual([]);
  await ctx.close();
});
