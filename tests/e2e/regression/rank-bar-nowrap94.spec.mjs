// 회귀(숙제 94, 회장님 지시 11-22): rank.html 역 카드 업무지구 막대 줄 값('−25분 44→19분')의 '분'이 다음 줄로 떨어졌다.
// 값 칸이 92px(폰 84px) 고정이라 99px 짜리 값이 안 들어감. 자료의 가장 긴 값은 13자 '−15분 226→211분'(13px 116px).
// 카드의 모든 값 줄과, 가장 긴 값을 넣은 줄이 한 줄·칸 안에 들어가야 한다. 막대 자리는 폰에서도 140px 이상.
import { test, expect } from '@playwright/test';
test.describe.configure({ timeout: 90_000 });

const ID = 'st-7777463060';   // 의정부 — 회장님 캡처 카드(scratch/entry93/final/10_랭킹카드_바로가기_1440_dark.png)

for (const [w, h] of [[390, 844], [1440, 900]]) {
  for (const theme of ['light', 'dark']) {
    test(`[R-94] 막대 줄 값 한 줄 · ${w}px ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.addInitScript(t => { localStorage.setItem('krrail-theme', t); localStorage.setItem('umami.disabled', '1'); }, theme);
      await page.goto('rank.html?open=' + ID);
      const card = page.locator('#card-' + ID);
      await expect(card).toBeVisible({ timeout: 20_000 });
      const res = await card.evaluate(c => {
        const rows = [...c.querySelectorAll('.bar-row')];
        const lineH = parseFloat(getComputedStyle(rows[0].querySelector('.v')).fontSize) * 1.8;
        const bad = rows.map(r => r.querySelector('.v')).filter(v => v.getBoundingClientRect().height > lineH || v.scrollWidth > v.clientWidth + 1).map(v => v.textContent);
        // 가장 긴 값을 넣어 본다
        const v = rows[0].querySelector('.v');
        v.innerHTML = '<span class="cut">−15분</span> 226→<b>211분</b>';
        const longOk = v.getBoundingClientRect().height <= lineH && v.scrollWidth <= v.clientWidth + 1;
        return { n: rows.length, bad, longOk, bar: Math.round(rows[0].querySelector('.tr').getBoundingClientRect().width) };
      });
      expect(res.n, '막대 줄 3개').toBe(3);
      expect(res.bad, '줄바꿈·넘친 값').toEqual([]);
      expect(res.longOk, "가장 긴 값 '−15분 226→211분' 이 한 줄에 안 들어감").toBe(true);
      expect(res.bar, '막대 자리').toBeGreaterThanOrEqual(140);
    });
  }
}
