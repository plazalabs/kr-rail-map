// 회귀(v379 · Cloudflare Pages 이전, 교차 검증 B13): Pretty URLs 가 /gtx.html → /gtx 로 308 을 준다.
// fetch 가 따라가 받은 응답(redirected=true)을 캐시했다가 화면 이동에 돌려주면 크롬 오류 화면 → 깨끗한 응답으로 감싸 넣는지,
// 확장자 없는 주소(/gtx)로 와도 설치 때 받은 gtx.html 을 주는지, 옛 주소가 남지 않았는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');

test('[v379] cleanResponse — redirected 응답을 깨끗하게 다시 만든다', async () => {
  const m = sw.match(/async function cleanResponse\(res\) \{[\s\S]*?\n\}/);
  assert.ok(m, 'cleanResponse 함수가 있다');
  const cleanResponse = new Function('return (' + m[0] + ')')();
  const red = new Response('<p>gtx</p>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  Object.defineProperty(red, 'redirected', { value: true });
  const out = await cleanResponse(red);
  assert.equal(out.redirected, false);
  assert.equal(out.status, 200);
  assert.equal(out.headers.get('Content-Type'), 'text/html');
  assert.equal(await out.text(), '<p>gtx</p>');
  const plain = new Response('x');
  assert.equal(await cleanResponse(plain), plain, '안 넘어온 응답은 그대로');
});

test('[v379] 설치·앱 셸·데이터 캐시에 넣는 곳 전부 cleanResponse 를 거친다', () => {
  assert.ok(!/cache\.addAll\(/.test(sw), 'addAll 은 redirected 응답을 그대로 넣는다 — 쓰지 않음');
  const puts = sw.match(/cache\.put\([^;]*\);?/g) || [];
  const shellPuts = puts.filter(p => !/TILE|trimTileCache/.test(p) && !/request, copy\)\.then\(\(\) => trimTileCache/.test(p));
  for (const p of shellPuts) {
    if (/trimTileCache/.test(p)) continue;
    assert.ok(/cleanResponse/.test(p), '캐시에 넣는 곳: ' + p);
  }
});

test('[v379] 확장자 없는 화면 주소는 캐시의 …html 로', () => {
  assert.match(sw, /caches\.match\(docKey \+ '\.html'\)/);
});

test('[v379] 캐시 이름·페이지 판이 v379 이상으로 같다(앱·데이터 둘 다 올림)', () => {
  const reg = readFileSync(join(ROOT, 'js/sw-register.js'), 'utf8');
  const app = sw.match(/const APP_CACHE = '([^']+)'/)[1];
  const n = +app.match(/^kr-rail-map-app-v(\d+)$/)[1];
  assert.ok(n >= 379, app);
  assert.match(sw, new RegExp("const DATA_CACHE = 'kr-rail-map-data-v" + n + "-r'"));
  assert.equal(reg.match(/const PAGE_VERSION = '([^']+)'/)[1], app);
});

test('[v379] 사이트 파일에 옛 주소(plazalabs.github.io)가 없다 · Umami 는 새 주소', () => {
  for (const f of ['index.html', 'board.html', 'data.html', 'gtx.html', 'ladder.html', 'rank.html', '404.html', 'robots.txt', 'sitemap.xml', 'build_pages.py',
    'js/station-share.js', 'js/gtx-page.js', 'js/rank-page.js', 'js/market-map.js', 'data/build_og_gtx.js', 'data/build_og_rank.js']) {
    const s = readFileSync(join(ROOT, f), 'utf8');
    assert.ok(!s.includes('plazalabs.github.io'), f + ' 에 옛 주소');
    assert.ok(!s.includes('/kr-rail-map/'), f + ' 에 /kr-rail-map/');
    if (/\.html$/.test(f) || f === 'build_pages.py') assert.ok(s.includes('data-domains="mincut.pages.dev"'), f + ' Umami data-domains');
  }
});
