// 회귀(숙제 113, 로컬 검사 v337 11-29): 평당 시세 색칠을 켜도 금액 범례가 폰에서는 화면에 없고,
// PC 도 왼쪽 패널을 내려야 보였다. 기준: 색칠이 켜진 동안 금액 범례가 "지금 화면 안"에 보이고,
// 그 범례의 첫 칸·마지막 칸이 elementFromPoint 로 맨 위(탭바·확대 단추·결과 카드에 안 가림)이며,
// 범례가 탭바·지도 +/− 단추를 가리지 않는다. 끄면 범례도 사라진다.
import { test, expect } from '@playwright/test';
import { open } from './lib-route-tap.mjs';

const legendState = page => page.evaluate(() => {
  // 지도 위 범례: 화면 안에 보이는 것 중 금액('만')이 적힌 범례
  const cands = [...document.querySelectorAll('[data-price-legend], #pr-legend, .pr-map-legend')]
    .filter(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
        && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && /만/.test(el.textContent); });
  const el = cands[0];
  if (!el) return { ok: false, why: '화면 안 금액 범례 없음', n: cands.length };
  const items = [...el.querySelectorAll('i')].map(i => i.parentElement);
  const hitOk = e => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === e || e.contains(h) || el.contains(h)); };
  const first = items[0], last = items[items.length - 1];
  // 범례가 가리면 안 되는 것들
  const guard = ['#tabbar [data-tab="price"]', '#tabbar [data-tab="route"]', '.maplibregl-ctrl-zoom-in', '.maplibregl-ctrl-zoom-out']
    .map(s => document.querySelector(s)).filter(e => e && e.getBoundingClientRect().width > 0)
    .map(e => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { s: e.className || e.dataset.tab, ok: !!h && (h === e || e.contains(h)) && !el.contains(h) }; });
  return { ok: true, id: el.id, cls: el.className, items: items.length, firstOk: first ? hitOk(first) : false, lastOk: last ? hitOk(last) : false, guard, text: el.textContent.slice(0, 120) };
});

for (const [w, h] of [[390, 844], [1024, 768], [1280, 800]]) {
  test(`[R-113] ${w}px: 시세 색칠 켜면 금액 범례가 화면 안·맨 위, 탭바·+/− 를 안 가림 · 끄면 사라짐`, async ({ browser }) => {
    const { ctx, page, errs, mobile } = await open(browser, w, h);
    if (mobile) await page.locator('#tabbar [data-tab="price"]').click();
    else await page.evaluate(() => StationPriceLayer.setLayer(true));
    await expect.poll(() => page.evaluate(() => StationPriceLayer.isLayerOn() && StationPriceLayer.breaks().length), { timeout: 20_000 }).toBeTruthy();
    await page.waitForTimeout(800);
    const s = await legendState(page);
    expect(s.ok, JSON.stringify(s)).toBe(true);
    expect(s.items, JSON.stringify(s)).toBeGreaterThanOrEqual(5);
    expect(s.firstOk && s.lastOk, JSON.stringify(s)).toBe(true);
    expect(s.guard.filter(g => !g.ok), JSON.stringify(s)).toEqual([]);
    // 끄면 지도 위 범례 없음
    if (mobile) await page.locator('#tabbar [data-tab="price"]').click();
    else await page.evaluate(() => StationPriceLayer.setLayer(false));
    await page.waitForTimeout(500);
    const off = await legendState(page);
    expect(off.ok, JSON.stringify(off)).toBe(false);
    expect(errs).toEqual([]);
    await ctx.close();
  });
}
