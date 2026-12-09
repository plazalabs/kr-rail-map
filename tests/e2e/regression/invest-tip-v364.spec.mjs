// 회귀(v364, 로컬 검사 v361 E4): 투자 모드 첫 안내(#invest-tip)가 5차 범례(#plan5-legend)·#al-chip·시세 범례(.pr-map-legend)·검색줄·확대 단추를 덮지 않는다.
// 대상 화면 폭: 390×844 · 1024×768 · 1440×900(역 상세 열린 채 포함)
import { test, expect } from '@playwright/test';
import { open, ID } from './lib-route-tap.mjs';

test.describe.configure({ timeout: 120_000 });

async function enablePlan5AndPrice(page) {
  await page.evaluate(() => {
    const p5 = document.getElementById('layer-plan5');
    if (p5 && !p5.checked) {
      p5.checked = true;
      p5.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const pr = document.getElementById('layer-price');
    if (pr && !pr.checked) {
      pr.checked = true;
      pr.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await expect(page.locator('#al-chip')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#plan5-legend')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#plan5-legend .p5-toggle')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#pr-map-legend')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(220);
}

async function measureOverlaps(page, { checkSd = false } = {}) {
  return page.evaluate(({ checkSd }) => {
    const isVis = el => {
      if (!el || el.hidden) return false;
      const cs = getComputedStyle(el);
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const box = r => ({ left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) });
    const overlap = (a, b) => {
      const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return Math.round(x * y);
    };
    const tipEl = document.getElementById('invest-tip');
    if (!isVis(tipEl)) return { missingTip: true };
    const tip = tipEl.getBoundingClientRect();
    const targets = [
      ['#al-chip', document.getElementById('al-chip')],
      ['#plan5-legend', document.getElementById('plan5-legend')],
      ['.pr-map-legend', document.querySelector('.pr-map-legend')],
      ['#m-search', document.getElementById('m-search')],
      ['#m-gtx', document.getElementById('m-gtx')],
      ['#toolbar', document.getElementById('toolbar')],
      ['#search', document.getElementById('search')],
      ['zoom-ctrl', document.querySelector('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group')],
    ];
    if (checkSd) targets.push(['#sd-panel', document.getElementById('sd-panel')]);
    const hits = [];
    const rects = {};
    for (const [name, el] of targets) {
      if (!isVis(el)) continue;
      const r = el.getBoundingClientRect();
      rects[name] = box(r);
      const area = overlap(tip, r);
      if (area > 0) hits.push({ name, area, rect: box(r) });
    }
    return {
      missingTip: false,
      vw: innerWidth,
      vh: innerHeight,
      tip: box(tip),
      inside: tip.left >= 0 && tip.top >= 0 && tip.right <= innerWidth && tip.bottom <= innerHeight,
      hits,
      rects,
    };
  }, { checkSd });
}

const CASES = [
  { label: '390×844 (모바일)', w: 390, h: 844, openSd: false },
  { label: '1024×768 (태블릿/작은 PC)', w: 1024, h: 768, openSd: false },
  { label: '1440×900 (PC 기본)', w: 1440, h: 900, openSd: false },
  { label: '1440×900 (PC 역 상세 열린 채)', w: 1440, h: 900, openSd: true },
];

for (const c of CASES) {
  test(`[R-364] #invest-tip 겹침 0 (5차+시세 켜짐) · ${c.label}`, async ({ browser }) => {
    const { ctx, page, errs, mobile } = await open(browser, c.w, c.h);
    await enablePlan5AndPrice(page);

    if (c.openSd) {
      await page.evaluate(id => {
        const s = STATIONS.find(f => f.properties.id === id) || STATIONS[0];
        showStation(s);
      }, ID.sam);
      await expect(page.locator('#sd-panel')).toHaveClass(/sd-open/);
      await page.waitForTimeout(320);
    }

    await page.evaluate(() => {
      localStorage.removeItem('krrail-invest-tip-seen');
      localStorage.setItem('krrail-mode', 'rail');
      KR_MODE.set('rail', false);
    });

    if (mobile) {
      await page.locator('#tabbar [data-tab="more"]').click();
      await expect(page.locator('body')).toHaveClass(/tb-more-open/);
      await page.locator('#mode-btn').click();
      await expect(page.locator('body')).not.toHaveClass(/tb-more-open/);
    } else {
      await page.locator('#mode-btn').click();
    }

    await expect(page.locator('#invest-tip')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(250);

    const res = await measureOverlaps(page, { checkSd: c.openSd });
    expect(res.missingTip, '#invest-tip 표시됨').toBe(false);
    expect(res.inside, `#invest-tip 화면 안 (${JSON.stringify(res.tip)})`).toBe(true);
    expect(res.hits, `#invest-tip 겹침 요소 없음 (${JSON.stringify(res)})`).toEqual([]);
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}

for (const [w, h] of [[1440, 900], [1024, 768]]) {
  test(`[R-364-sd-toolbar] 역 상세(#sd-panel) 열린 채 '투자' 단추(#mode-btn) 안 겹치고 클릭 가능 · ${w}×${h}`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    await enablePlan5AndPrice(page);
    await page.evaluate(id => {
      const s = STATIONS.find(f => f.properties.id === id) || STATIONS[0];
      showStation(s);
    }, ID.sam);
    await expect(page.locator('#sd-panel')).toHaveClass(/sd-open/);
    await page.waitForTimeout(320);

    const check = await page.evaluate(() => {
      const btn = document.getElementById('mode-btn');
      const sd = document.getElementById('sd-panel');
      const br = btn.getBoundingClientRect();
      const sr = sd.getBoundingClientRect();
      const ox = Math.max(0, Math.min(br.right, sr.right) - Math.max(br.left, sr.left));
      const oy = Math.max(0, Math.min(br.bottom, sr.bottom) - Math.max(br.top, sr.top));
      const cx = br.left + br.width / 2;
      const cy = br.top + br.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return {
        overlap: Math.round(ox * oy),
        isBtn: !!(hit && (hit === btn || btn.contains(hit))),
        hitId: hit ? (hit.id || hit.tagName) : null,
        btnRect: { left: Math.round(br.left), top: Math.round(br.top), right: Math.round(br.right), bottom: Math.round(br.bottom) },
        sdRect: { left: Math.round(sr.left), top: Math.round(sr.top), right: Math.round(sr.right), bottom: Math.round(sr.bottom) },
      };
    });
    expect(check.overlap, `#mode-btn 과 #sd-panel 겹침 없음 (${JSON.stringify(check)})`).toBe(0);
    expect(check.isBtn, `elementFromPoint 가 #mode-btn 이어야 함 (${JSON.stringify(check)})`).toBe(true);

    await page.evaluate(() => {
      localStorage.removeItem('krrail-invest-tip-seen');
      KR_MODE.set('rail', false);
    });
    await page.locator('#mode-btn').click();
    await expect(page.locator('#invest-tip')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => KR_MODE.isInvest()), '투자 모드 켜짐').toBe(true);

    const res = await measureOverlaps(page, { checkSd: true });
    expect(res.missingTip).toBe(false);
    expect(res.inside, `#invest-tip 화면 안 (${JSON.stringify(res.tip)})`).toBe(true);
    expect(res.hits, `역 상세 열린 채 #invest-tip 겹침 없음 (${JSON.stringify(res)})`).toEqual([]);
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}

test('[R-364-empty] 5차·시세 꺼짐 시 #invest-tip 기본 상단 자리 사용 · 390px', async ({ browser }) => {
  const { ctx, page, errs } = await open(browser, 390, 844);
  await page.evaluate(() => {
    localStorage.removeItem('krrail-invest-tip-seen');
    KR_MODE.set('rail', false);
    KR_MODE.set('invest');
  });
  await expect(page.locator('#invest-tip')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(200);
  const res = await measureOverlaps(page);
  expect(res.missingTip).toBe(false);
  expect(res.tip.top, '5차 꺼짐 시 빈 자리 없이 검색줄 바로 아래').toBeLessThanOrEqual(70);
  expect(res.hits, '검색줄 등 겹침 없음').toEqual([]);
  expect(errs, '콘솔 오류').toEqual([]);
  await ctx.close();
});
