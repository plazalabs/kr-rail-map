// 회귀(v355, 로컬 검사 v354 결과 · 12-08)
// a) 사이드바 노선 목록(수도권·전국, 1440·390)에서 노선 이름이 3줄 이상으로 접히는 줄이 없다
//    — v354: '대전 도시철도 2호선' 이름이 오른쪽 설명에 밀려 한 글자씩 세로로 쌓임(390 줄 높이 185px)
// b) 사이드바 대전2 설명은 짧게 '정거장 45개소' ('주요역 6곳 표시'는 카드·노선 페이지에만)
// c) 지도에 역을 안 찍은 노선(7호선 옥정~포천)은 '0역' 대신 '정거장 위치 확인 중'
// d) 우이신설 방학 연장 '지도에는 솔밭공원·방학 2역 표시'는 노선 카드에만, 타임라인 설명엔 없음
import { test, expect } from '@playwright/test';
import { open } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

async function nameLines(page) {
  return page.evaluate(() => {
    document.querySelectorAll('#line-list details').forEach(d => { d.open = true; });
    return [...document.querySelectorAll('#line-list .line-item')].map(el => {
      const nm = el.querySelector('.line-name');
      const r = nm.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(nm).lineHeight) || 16;
      return { id: el.dataset.lineId, name: nm.textContent, lines: Math.round(r.height / lh), w: Math.round(r.width), rowH: Math.round(el.getBoundingClientRect().height) };
    });
  });
}

for (const [w, h] of [[1440, 900], [390, 844]]) {
  test(`[R-355a] 노선 목록 이름 3줄 이상 없음 (수도권·전국) · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs, mobile } = await open(browser, w, h);
    if (mobile) await page.evaluate(() => UI.openDrawer());
    for (const sc of ['metro', 'all']) {
      await page.evaluate(s => setScope(s, { fly: false }), sc);
      const rows = await nameLines(page);
      expect(rows.length, sc + ' 노선 줄 수').toBeGreaterThan(10);
      const bad = rows.filter(r => r.lines >= 3 || r.w < 40);
      expect(bad, `${sc} ${w}px 이름이 3줄 이상·좁게 눌린 줄`).toEqual([]);
      if (sc === 'all') {
        const dj = rows.find(r => r.id === 'daejeon-metro-line-2');
        expect(dj, '대전2 줄').toBeTruthy();
        expect(dj.lines, '대전2 이름 줄 수').toBeLessThanOrEqual(2);
        expect(dj.rowH, '대전2 줄 높이').toBeLessThan(70);
      }
    }
    expect(errs, '콘솔 오류').toEqual([]);
    await ctx.close();
  });
}

test('[R-355b·c] 사이드바 설명: 대전2 짧게 · 옥정~포천 0역 아님', async ({ browser }) => {
  const { ctx, page } = await open(browser, 1440, 900);
  await page.evaluate(() => setScope('all', { fly: false }));
  await expect(page.locator('#line-list .line-item[data-line-id="daejeon-metro-line-2"] .line-meta')).toHaveText(/^\d+\.\dkm · 정거장 45개소$/);
  const ok = page.locator('#line-list .line-item[data-line-id="okjeong-pocheon-line"] .line-meta');
  await expect(ok).toContainText('정거장 위치 확인 중');
  await expect(ok).not.toContainText('0역');
  // 카드는 긴 표기 그대로
  expect(await page.evaluate(() => LineStatus.stationLabel({ stations_total: 45 }, 6))).toBe('주요역 6곳 표시 · 전체 정거장 45개소');
  expect(await page.evaluate(() => LineStatus.stationLabel({ status: 'construction' }, 0))).toBe('정거장 위치 확인 중');
  expect(await page.evaluate(() => LineStatus.stationLabel({ status: 'open' }, 0)), '운행 중 차량기지선 등은 역 수 없이').toBe('');
  await ctx.close();
});

test('[R-355d] 우이신설 방학 연장 지도 2역 문구는 카드 note 에만', async ({ browser }) => {
  const { ctx, page } = await open(browser, 1440, 900);
  const p = await page.evaluate(() => LINES.find(f => f.properties.id === 'ui-sinseol-bangak').properties);
  expect(p.note).not.toContain('2역 표시');
  expect(p.card_note).toBe('지도에는 솔밭공원·방학 2역 표시');
  await ctx.close();
});
