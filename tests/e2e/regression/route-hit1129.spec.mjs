// 회귀(로컬 크롬 검사 v333, 11-29 — 중요 3건): 눈에 보이는 단추를 "실제로 누를 수 있는가"를 elementFromPoint 로 잰다.
// ① 1024 PC: 툴바 둘째 줄이 길찾기 ✕·[다른 역 보기]를 덮고, 사이드바(z 46)가 길찾기 칸(z 35) 왼쪽을 덮어 체크 상자를 못 누름
//    (R-27 은 겹침 넓이만 쟀고 어느 쪽이 위인지는 안 재서 놓침)
// ② 390 폰: 역 상세 시트가 아래 탭바를 덮어 [길찾기]를 못 누름
// ③ 390 폰: 지도로 같은 역을 골라 반대편을 비우면 경로 선은 지워지는데 접힌 카드 요약(.rp-peekbar)에 옛 결과가 남음
import { test, expect } from '@playwright/test';
import { ID, open, tapStation, pick, waitRoute } from './lib-route-tap.mjs';

// 요소 가운데 점에서 맨 위에 있는 것이 그 요소(또는 그 안)인가
const topAt = (page, sel) => page.evaluate(sel => {
  const el = document.querySelector(sel);
  if (!el) return { sel, ok: false, why: '없음' };
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return { sel, ok: false, why: '크기 0' };
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const hit = document.elementFromPoint(x, y);
  const ok = !!hit && (hit === el || el.contains(hit) || (el.labels && [...el.labels].some(l => l.contains(hit))));
  return { sel, ok, x: Math.round(x), y: Math.round(y), hit: hit ? (hit.id ? '#' + hit.id : hit.tagName + '.' + (hit.className || '').toString().split(' ')[0]) : null };
}, sel);

async function openDetail(page, q) {
  const box = page.getByRole('combobox', { name: '역 검색' });
  await box.click();
  await box.fill(q);
  await page.waitForTimeout(400);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#sd-panel')).toBeVisible();
}

for (const [w, h] of [[1024, 768], [1280, 800], [1440, 900]]) {
  test(`[R-1129a] PC ${w}px: 역 상세 연 채 길찾기 — ✕·[다른 역 보기]·체크 상자·출발·도착·[경로 찾기] 모두 맨 위`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    await openDetail(page, '광화문');
    await page.getByRole('navigation', { name: '주요 메뉴' }).getByRole('button', { name: '길찾기' }).click();
    await expect(page.locator('#route-panel')).toBeVisible();
    for (const [sel, q] of [['#route-from', '광화문'], ['#route-to', '강남']]) {
      await page.locator(sel).fill(q);
      await page.waitForTimeout(400);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');   // 자동완성 목록을 닫아야 [경로 찾기]가 안 가려짐
    }
    await page.waitForTimeout(300);
    await page.locator('#route-go').click();
    await waitRoute(page);
    await expect(page.locator('#route-panel .rp-others')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(600);
    const res = [];
    for (const sel of ['#route-close', '#route-panel .rp-others', '#route-unopened', '#route-peak', '#route-from', '#route-to', '#route-go']) res.push(await topAt(page, sel));
    expect(res.filter(r => !r.ok), JSON.stringify(res)).toEqual([]);
    // 툴바는 한 줄 (숙제 95 — 1024 에서 두 줄이 길찾기 머리 줄을 덮었다)
    const tbH = await page.evaluate(() => document.getElementById('toolbar').offsetHeight);
    expect(tbH, '툴바 높이(한 줄 ≈ 39px)').toBeLessThan(60);
    expect(errs).toEqual([]);
    await ctx.close();
  });
}

test('[R-1129b] 폰 390: 역 상세를 연 채 아래 탭바 [길찾기]를 누를 수 있고, 누르면 길찾기 출발 칸이 맨 위', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  // 폰은 검색칸이 ☰ 뒤라, 지도에서 역을 눌러 [역 정보]로 상세를 연다
  await tapStation(page, ID.gwang); await pick(page, '역 정보');
  await expect(page.locator('#sd-panel')).toBeVisible();
  await page.waitForTimeout(600);
  const tab = '#tabbar [data-tab="route"]';
  const t = await topAt(page, tab);
  expect(t.ok, JSON.stringify(t)).toBe(true);
  await page.locator(tab).click();
  await expect(page.locator('#route-panel')).toBeVisible();
  await page.waitForTimeout(600);
  const f = await topAt(page, '#route-from');
  expect(f.ok, JSON.stringify(f)).toBe(true);
  expect(errs).toEqual([]);
  await ctx.close();
});

for (const which of ['출발', '도착']) {
  test(`[R-1129c] 폰 390: 경로 뒤 같은 역 [${which}] → 반대편 비움 + 접힌 카드 요약에 옛 결과(분 ·) 없음`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, 390, 844);
    await tapStation(page, ID.gwang); await pick(page, '출발');
    await tapStation(page, ID.sam); await pick(page, '도착');
    await waitRoute(page);
    await page.waitForTimeout(1500);
    // 출발과 같은 역(광운대)을 [도착]으로, 또는 도착과 같은 역(삼성)을 [출발]로
    if (which === '출발') { await tapStation(page, ID.sam); await pick(page, '출발'); }
    else { await tapStation(page, ID.gwang); await pick(page, '도착'); }
    await page.waitForTimeout(800);
    const s = await page.evaluate(() => ({
      from: document.getElementById('route-from').value, to: document.getElementById('route-to').value,
      peek: (document.querySelector('#route-panel .rp-peekbar') || {}).textContent || '',
      layer: !!map.getLayer('route-casing') && (map.getSource('route') ? 1 : 0),
    }));
    expect(which === '출발' ? s.to : s.from, JSON.stringify(s)).toBe('');
    expect(s.peek, JSON.stringify(s)).not.toMatch(/분 ·|환승 \d+회|원/);
    expect(errs).toEqual([]);
    await ctx.close();
  });
}
