// 회귀(1분의 값 3단계 — 공유 카드): 역 상세 '1분의 값' 상자의 [카드로 공유] → 세로 1080×1350 PNG.
// 기준: 카드 글 = 상자와 같은 숫자(access.json gbd · minute-value.json) · 개통 되찾음 줄에 돈 금액 없음 ·
//       시장 금액 줄은 '관측 평균' 단서와 함께 따로 · 강남권 안 역(0분)은 공유 단추 없음 · 파일 이름 1분의값_{역}.png
import { test, expect } from '@playwright/test';
test.describe.configure({ timeout: 120_000 });

const days = d => (d < 10 ? (Math.round(d * 10) / 10).toFixed(1).replace(/\.0$/, '') : String(Math.round(d)));

async function boot(page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('krrail-guide-seen', '1');
    localStorage.setItem('krrail-invest-tip-seen', '1');
    localStorage.setItem('krrail-seen', String(Date.now()));
    localStorage.setItem('umami.disabled', '1');
  });
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('로드됨', { timeout: 30_000 });
  await page.waitForFunction(() => typeof StationAccess !== 'undefined' && StationAccess.isReady(), null, { timeout: 30_000 });
}
const idOf = (page, name) => page.evaluate(n => STATIONS.find(f => f.properties.name_ko === n).properties.id, name);
async function openBox(page, sid) {
  await page.evaluate(sid => showStation(STATIONS.find(f => f.properties.id === sid)), sid);
  await page.waitForFunction(() => typeof MinuteValue !== 'undefined' && MinuteValue.isReady(), null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  const box = page.locator('#sd-pane-t [data-minute-value]');
  await expect(box).toBeVisible();
  return box;
}

test('[R-MV3] 광화문 [카드로 공유] → 1분의값_광화문.png · 카드 글 = 상자 숫자', async ({ page }) => {
  await boot(page);
  const sid = await idOf(page, '광화문');
  const box = await openBox(page, sid);
  const g = await page.evaluate(sid => { const a = StationAccess.of(sid), r = a.rows.find(x => x.id === 'gbd'); return { now: r.now, after: r.after, year: a.year }; }, sid);
  const btn = box.getByRole('button', { name: /카드로 공유/ });
  await expect(btn).toBeVisible();
  const bb = await btn.boundingBox();
  expect(bb.height).toBeGreaterThanOrEqual(44);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), btn.click()]);
  expect(dl.suggestedFilename()).toBe('1분의값_광화문.png');
  // 카드 글(그리는 데 쓰는 문장) — 상자와 같은 숫자
  const s = await page.evaluate(sid => {
    const info = MinuteValue.cardInfo(sid, '광화문');
    const c = StationShareImage.drawMinute(info, {});
    return { w: c.width, h: c.height, lines: StationShareImage.minuteSummary(info) };
  }, sid);
  expect([s.w, s.h]).toEqual([1080, 1350]);
  const N = g.now;
  expect(s.lines.main).toContain('광화문');
  expect(s.lines.main).toContain(N + '분');
  expect(s.lines.year).toContain(days(N * 2 * 250 / 60 / 24) + '일');
  expect(s.lines.year).toContain((2 * N) + '분');
  if (g.after != null && g.after < N) {
    expect(s.lines.gain).toContain(g.after + '분');
    expect(s.lines.gain).toContain(days((N - g.after) * 2 * 250 / 60 / 24) + '일');
    expect(s.lines.gain, '되찾음 줄에 돈 없음').not.toMatch(/만원|원/);
  } else expect(s.lines.gain).toBeFalsy();
  const mv = await page.evaluate(() => MinuteValue.get());
  expect(s.lines.market).toContain(mv.headline + '만원');
  expect(s.lines.market).toMatch(/서울/);
  expect(s.lines.caveat).toMatch(/관측/);
  expect(s.lines.caveat).toMatch(/오른다는 뜻(이)? 아닙니다|예측 아님/);
});

test('[R-MV3] 강남(강남권 안 역)은 공유 단추 없음', async ({ page }) => {
  await boot(page);
  const box = await openBox(page, await idOf(page, '강남'));
  await expect(box.getByRole('button', { name: /카드로 공유/ })).toHaveCount(0);
});
