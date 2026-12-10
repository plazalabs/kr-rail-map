// 회귀(v374 커뮤니티 입구 · 12-10, 베타 12-14 범위)
// a) 지도 첫 화면: 게시판 글이 0개여도 '지금 커뮤니티에서' 칸 + '첫 글 남기기' 링크(board.html)
// b) 몇분컷 입구 결과 카드: '이 역 이야기' 링크(board.html?kind=station&station=역&sid=역ID), 390px 에서 가로 넘침 없음
// c) board.html?station=…&sid=… 에서 그 역 이름 그대로 올리면 '역이름·역ID'(역 상세 '이 역 이야기'와 같은 칸), 이름을 바꾸면 쓴 그대로
// Supabase 는 가짜로 받는다(진짜 게시판에 시험 글이 올라가지 않게).
import { test, expect } from '@playwright/test';

const SB = 'https://gpohvfiypzgxuatwjria.supabase.co';
const UJB = 'st-7777463060';   // 의정부 (gtx-page.spec 과 같은 역)

async function mockBoard(page, posts, seen) {
  await page.route(SB + '/**', async r => {
    const q = r.request();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
    if (/board_posts\?/.test(q.url()) && q.method() === 'GET') return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(posts) });
    if (/board_posts$/.test(q.url()) && q.method() === 'POST') { seen.push(JSON.parse(q.postData())); return r.fulfill({ status: 201, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }); }
    return r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' });
  });
}
async function base(ctx) {
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !(m.location().url || '').includes('umami') && !/ERR_FAILED|ERR_NAME|tiles|arcgis|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('krrail-guide-seen', '1'); localStorage.setItem('krrail-invest-tip-seen', '1');
    localStorage.setItem('krrail-seen', String(Date.now())); localStorage.setItem('umami.disabled', '1');
  });
  await page.route('https://cloud.umami.is/**', r => r.abort());
  return { page, errs };
}

test('[R-374a] 글 0개여도 첫 화면에 커뮤니티 칸·첫 글 링크', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'ko-KR' });
  const { page, errs } = await base(ctx);
  await mockBoard(page, [], []);
  await page.goto('./');
  const feed = page.locator('#home-cards .hc-feed');
  await expect(feed).toBeVisible({ timeout: 30_000 });
  await expect(feed).toContainText('지금 커뮤니티에서');
  const empty = feed.locator('a.hc-empty');
  await expect(empty).toHaveCount(1);
  await expect(empty).toContainText('첫 글 남기기');
  expect(await empty.getAttribute('href')).toBe('board.html');
  expect(errs).toEqual([]);
  await ctx.close();
});

test('[R-374b] 몇분컷 결과 카드에 이 역 이야기 링크 · 390px 넘침 없음', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'ko-KR' });
  const { page, errs } = await base(ctx);
  await page.goto('./gtx.html');
  await expect(page.locator('body[data-ready="1"]')).toHaveCount(1, { timeout: 15_000 });
  await page.locator('#q').fill('의정부'); await page.locator('#q').press('Enter');
  const link = page.locator('#card .actions a', { hasText: '이 역 이야기' });
  await expect(link).toHaveCount(1);
  const href = await link.getAttribute('href');
  const u = new URL(href, 'http://x/');
  expect(u.pathname).toBe('/board.html');
  expect(u.searchParams.get('kind')).toBe('station');
  expect(u.searchParams.get('station')).toBe('의정부');
  expect(u.searchParams.get('sid')).toBe(UJB);
  const box = await page.evaluate(() => {
    const c = document.getElementById('card').getBoundingClientRect();
    const as = [...document.querySelectorAll('#card .actions > *')].map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, h: r.height }; });
    return { cl: c.left, cr: c.right, as, hscroll: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  expect(box.hscroll, '가로 스크롤').toBe(false);
  expect(box.as.filter(a => a.l < box.cl - 1 || a.r > box.cr + 1), '카드 밖으로 나간 단추').toEqual([]);
  expect(box.as.filter(a => a.h < 44), '44px 미만 단추').toEqual([]);
  expect(errs).toEqual([]);
  await ctx.close();
});

for (const [label, typed, want] of [['이름 그대로 → 역이름·역ID', null, '의정부·' + UJB], ['이름 바꿈 → 쓴 그대로', '도봉', '도봉']]) {
  test(`[R-374c] board.html 역 이야기 저장: ${label}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'ko-KR' });
    const { page, errs } = await base(ctx);
    const seen = [];
    await mockBoard(page, [], seen);
    await page.goto('./board.html?kind=station&station=' + encodeURIComponent('의정부') + '&sid=' + UJB);
    await expect(page.locator('#board')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#kind')).toHaveValue('station');
    await expect(page.locator('#station')).toHaveValue('의정부');
    await expect(page.locator('.tabs button[data-k="station"]')).toHaveAttribute('aria-pressed', 'true');
    if (typed) await page.locator('#station').fill(typed);
    await page.locator('#body').fill('GTX 개통 기다려요');
    await page.locator('#send').click();
    await expect(page.locator('#msg')).toContainText('올렸어요');
    expect(seen.length).toBe(1);
    expect(seen[0].station).toBe(want);
    expect(seen[0].kind).toBe('station');
    expect(errs).toEqual([]);
    await ctx.close();
  });
}

test('[R-374d] sid 가 역ID 모양이 아니면 무시(이름만)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'ko-KR' });
  const { page, errs } = await base(ctx);
  const seen = [];
  await mockBoard(page, [], seen);
  await page.goto('./board.html?kind=station&station=' + encodeURIComponent('의정부') + '&sid=' + encodeURIComponent('<b>x'));
  await expect(page.locator('#board')).toBeVisible({ timeout: 15_000 });
  await page.locator('#body').fill('GTX 개통 기다려요');
  await page.locator('#send').click();
  await expect(page.locator('#msg')).toContainText('올렸어요');
  expect(seen[0].station).toBe('의정부');
  expect(errs).toEqual([]);
  await ctx.close();
});
