// 회귀(1분의 값 2단계, 설계 `AI현황판\개발\철도맵_설계_1분의값.md` 1·9절): 역 상세 [교통] 탭 맨 위 '1분의 값' 상자.
// 기준: 숫자는 access.json(역 상세 표와 같은 값)·minute-value.json 그대로 — 따로 계산한 숫자가 아니어야 한다.
//  문장 1 = 강남권 지금 N분 · 하루 왕복 2N분 · 1년(출근 250일) 시간·일 / 문장 3 = 2031 개통 가정 시 줄면 되찾는 일수(돈 금액 없음)
//  [?] = 서울 관측 평당 약 headline 만원 · 범위 · '관측 평균' 단서 / 예외 5개(설계 9절)
import { test, expect } from '@playwright/test';
test.describe.configure({ timeout: 120_000 });

const days = d => (d < 10 ? (Math.round(d * 10) / 10).toFixed(1).replace(/\.0$/, '') : String(Math.round(d)));
const num = n => n.toLocaleString('ko-KR');

async function boot(page, w, h, st) {
  await page.setViewportSize({ width: w, height: h });
  await page.addInitScript(() => {
    localStorage.setItem('krrail-guide-seen', '1');
    localStorage.setItem('krrail-invest-tip-seen', '1');
    localStorage.setItem('krrail-seen', String(Date.now()));
    localStorage.setItem('umami.disabled', '1');
  });
  await page.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto('./' + (st ? '?st=' + encodeURIComponent(st) : ''));
  await expect(page.locator('#status')).toContainText('로드됨', { timeout: 30_000 });
  await page.waitForFunction(() => typeof StationAccess !== 'undefined' && StationAccess.isReady(), null, { timeout: 30_000 });
}
const idOf = (page, name) => page.evaluate(n => STATIONS.find(f => f.properties.name_ko === n).properties.id, name);
// 강남권(gbd) 줄 — 역 상세 표와 같은 값
const gbdOf = (page, sid) => page.evaluate(sid => {
  const a = StationAccess.of(sid); if (!a) return null;
  const r = a.rows.find(x => x.id === 'gbd'); return r ? { now: r.now, after: r.after, year: a.year } : null;
}, sid);
async function openDetail(page, sid) {
  await page.evaluate(sid => showStation(STATIONS.find(f => f.properties.id === sid)), sid);
  const sd = page.locator('#sd-panel');
  await expect(sd).toBeVisible();
  const box = sd.locator('#sd-pane-t [data-minute-value]');
  await expect(box).toBeVisible({ timeout: 15_000 });
  // 근거 자료(minute-value.json)가 오면 역 상세를 한 번 다시 그린다 — 그 뒤에 잰다
  await page.waitForFunction(() => typeof MinuteValue !== 'undefined' && MinuteValue.isReady(), null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  await expect(box).toBeVisible();
  return box;
}

test('[R-MV] 1280 광화문: [교통] 맨 위 상자 · 숫자 = 역 상세 표 강남권 값 · [?] = minute-value.json', async ({ page }) => {
  await boot(page, 1280, 900);
  const sid = await idOf(page, '광화문');
  const g = await gbdOf(page, sid);
  expect(g && g.now > 0, '광화문 강남권 시간 있음').toBeTruthy();
  const box = await openDetail(page, sid);
  // 교통 탭 첫 덩어리(도심 접근성 위)
  const first = await page.evaluate(() => {
    const p = document.getElementById('sd-pane-t'), b = p.querySelector('[data-minute-value]'), acc = [...p.querySelectorAll('h3')].find(h => /도심 접근성/.test(h.textContent));
    return { before: !!(acc && (b.compareDocumentPosition(acc) & Node.DOCUMENT_POSITION_FOLLOWING)) };
  });
  expect(first.before, '도심 접근성보다 위').toBe(true);
  const t = (await box.innerText()).replace(/\s+/g, ' ');
  const N = g.now, hrs = Math.round(N * 2 * 250 / 60);
  expect(t).toContain('강남권');
  expect(t).toContain(N + '분');
  expect(t).toContain((2 * N) + '분');
  expect(t).toContain(num(hrs) + '시간');
  expect(t).toContain(days(N * 2 * 250 / 60 / 24) + '일');
  expect(t).toMatch(/250일/);
  expect(t, '돈 금액은 [?] 밖에 없음').not.toMatch(/만원/);
  // 문장 3 — 2031 개통 가정으로 줄 때만
  if (g.after != null && g.after < N) {
    expect(t).toContain(g.year + '년');
    expect(t).toContain(g.after + '분');
    expect(t).toContain(days((N - g.after) * 2 * 250 / 60 / 24) + '일');
  } else expect(t).not.toMatch(/되찾/);
  // [?] — 44px, 누르면 근거
  const q = box.getByRole('button', { name: '1분의 값 근거', exact: true });
  await expect(q).toHaveAttribute('aria-expanded', 'false');
  const qb = await q.boundingBox();
  expect(qb.width).toBeGreaterThanOrEqual(44); expect(qb.height).toBeGreaterThanOrEqual(44);
  await q.click();
  await expect(q).toHaveAttribute('aria-expanded', 'true');
  const mv = await page.evaluate(() => fetch('data/minute-value.json').then(r => r.json()));
  const t2 = (await box.innerText()).replace(/\s+/g, ' ');
  expect(t2).toContain(mv.headline + '만원');
  expect(t2).toMatch(/관측/);
  expect(t2).toMatch(/오른다는 뜻(이)? 아닙니다|인과/);
  expect(t2).toContain(String(Math.round(-mv.dong.slope)));   // 범위 위쪽(약 145)도 같이
});

test('[R-MV] 예외: 강남(강남권 안 역) · 2031 에 안 줄어드는 역 · 개통 이득 역', async ({ page }) => {
  await boot(page, 1280, 900);
  // 강남 = now 0 → '강남권 안 역', 1년 시간 문장 없음
  const gn = await idOf(page, '강남');
  let box = await openDetail(page, gn);
  let t = (await box.innerText()).replace(/\s+/g, ' ');
  expect(t).toMatch(/강남권 안/);
  expect(t).not.toMatch(/시간 =|되찾/);
  await page.keyboard.press('Escape');
  // 서울 안에서 강남권이 2031 에 줄어드는 역 하나 / 안 줄어드는 역 하나를 자료에서 고른다
  const pick = await page.evaluate(() => {
    let gain = null, same = null;
    for (const f of STATIONS) {
      const a = StationAccess.of(f.properties.id); if (!a || !a.year) continue;
      const r = a.rows.find(x => x.id === 'gbd'); if (!r || !r.now) continue;
      if (!gain && r.after != null && r.after < r.now - 3) gain = f.properties.id;
      if (!same && r.after != null && r.after >= r.now) same = f.properties.id;
      if (gain && same) break;
    }
    return { gain, same };
  });
  expect(pick.gain).not.toBeNull(); expect(pick.same).not.toBeNull();
  box = await openDetail(page, pick.gain);
  t = (await box.innerText()).replace(/\s+/g, ' ');
  expect(t).toMatch(/되찾/);
  expect(t).toMatch(/가정/);
  await page.keyboard.press('Escape');
  box = await openDetail(page, pick.same);
  t = (await box.innerText()).replace(/\s+/g, ' ');
  expect(t, '안 줄어들면 문장 3 없음').not.toMatch(/되찾/);
});

test('[R-MV] 390 폰: 상자·[?] 안 잘림 · 어두운 테마 글자 대비', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('krrail-theme', 'dark'));
  await boot(page, 390, 844);
  const sid = await idOf(page, '광화문');
  const box = await openDetail(page, sid);
  const r = await box.boundingBox();
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(390);
  const q = box.getByRole('button', { name: '1분의 값 근거', exact: true });
  await q.click();
  await expect(q).toHaveAttribute('aria-expanded', 'true');
  const c = await page.evaluate(() => {
    const lum = s => { const m = s.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const bgOf = el => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && b !== 'rgba(0, 0, 0, 0)') return b; } return 'rgb(255,255,255)'; };
    const out = [];
    for (const el of document.querySelectorAll('[data-minute-value] *')) {
      if (!el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      if (el.closest('[hidden]')) continue;
      const a = lum(getComputedStyle(el).color), b = lum(bgOf(el));
      out.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
    }
    return out;
  });
  expect(c.length).toBeGreaterThan(0);
  for (const x of c) expect(x).toBeGreaterThanOrEqual(4.5);
});
