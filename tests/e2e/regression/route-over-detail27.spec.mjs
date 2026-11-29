// 회귀(숙제 27 · E-41, 로컬 검사 11-29): PC 에서 역 상세가 열린 채 [길찾기]를 누르면 길찾기 칸이 역 상세 뒤에 깔렸다.
// 역 상세가 열린 동안 길찾기 칸은 역 상세 왼쪽에 나란히 — 역 상세와 안 겹치고 출발 칸을 누를 수 있다. 사이드바와는 1064px 이상에서 안 겹치고, 그 아래는 오른쪽 끝을 40px 이하로만 덮는다.
// 역 상세를 닫으면 원래 자리(오른쪽 12px)로 돌아간다.
import { test, expect } from '@playwright/test';
import { open } from './lib-route-tap.mjs';
test.describe.configure({ timeout: 120_000 });

const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const [w, h] of [[1024, 768], [1100, 700], [1280, 800], [1440, 900]]) {
  test(`[R-27] 역 상세 + 길찾기 나란히 · ${w}px`, async ({ browser }) => {
    const { ctx, page, errs } = await open(browser, w, h);
    const box = page.getByRole('combobox', { name: '역 검색' });
    await box.click();
    await box.fill('광화문');
    await expect(page.locator('#search-results')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#sd-panel')).toBeVisible();
    await page.getByRole('navigation', { name: '주요 메뉴' }).getByRole('button', { name: '길찾기' }).click();
    await expect(page.locator('#route-panel')).toBeVisible();
    await page.waitForTimeout(400);

    const rp = await page.locator('#route-panel').boundingBox();
    const sd = await page.locator('#sd-panel').boundingBox();
    const sbVisible = await page.locator('#sidebar').isVisible();
    const sb = sbVisible ? await page.locator('#sidebar').boundingBox() : null;
    expect(overlap(rp, sd), `길찾기 ${JSON.stringify(rp)} 가 역 상세 ${JSON.stringify(sd)} 와 겹침`).toBeFalsy();
    // 1064px 이상은 사이드바와도 안 겹침. 그 아래는 자리가 없어 사이드바 오른쪽 끝을 40px 이하로만 덮는다(길찾기가 위)
    if (sb) {
      const over = Math.max(0, sb.x + sb.width - rp.x);
      if (w >= 1064) expect(overlap(rp, sb), `길찾기 ${JSON.stringify(rp)} 가 사이드바 ${JSON.stringify(sb)} 와 겹침`).toBeFalsy();
      else expect(over, `사이드바를 ${over}px 덮음`).toBeLessThanOrEqual(40);
    }
    expect(rp.width, '길찾기 칸이 너무 좁음').toBeGreaterThanOrEqual(288);

    const from = await page.locator('#route-from').boundingBox();
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, { x: from.x + from.width / 2, y: from.y + from.height / 2 });
    expect(hit, '출발 칸 위에 다른 칸이 덮임').toBe('route-from');

    // 역 상세 닫으면 오른쪽 원래 자리
    await page.locator('#sd-panel').getByRole('button', { name: /닫기/ }).first().click();
    await expect(page.locator('#sd-panel')).not.toHaveClass(/sd-open/);
    await page.waitForTimeout(400);
    const rp2 = await page.locator('#route-panel').boundingBox();
    expect(Math.round(w - (rp2.x + rp2.width)), '닫은 뒤 오른쪽 여백 12px').toBe(12);
    expect(errs).toEqual([]);
    await ctx.close();
  });
}
