// 회귀(v371): 서비스 워커 설치 때 앱 셸을 브라우저 HTTP 캐시가 아니라 서버에서 새로 받아야 한다(cache: 'reload').
// v370 로컬 검사: 새 판 캐시(app-v370)에 옛 gtx.html(8,745B)이 담겨, 업데이트한 사람도 옛 화면을 봤다.
// 같이: gtx.html 어두운 모드 '카드 공유'(주 단추) 글자 대비 4.5:1 이상.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('[R-371a] sw.js install 이 APP_SHELL 을 cache reload 요청으로 받는다', () => {
  const sw = read('sw.js');
  // v379: addAll 대신 하나씩 받아 redirected 응답을 감싼다(Cloudflare Pretty URLs) — reload 요청은 그대로
  assert.match(sw, /APP_SHELL\.map\(async \(u\) => \{\s*const req = new Request\(u, \{ cache: 'reload' \}\);\s*const res = await fetch\(req\);/);
  assert.doesNotMatch(sw, /addAll\(APP_SHELL\)/);
});

function lum(h) {
  h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const c = [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('[R-371b] gtx.html 주 단추 글자(--on-accent) / 바탕(--accent) 밝은·어두운 둘 다 4.5:1 이상', () => {
  const html = read('gtx.html');
  assert.match(html, /\.actions \.primary\{[^}]*color:var\(--on-accent\)/);
  const blocks = [...html.matchAll(/:root\{([^}]*)\}/g)].map(m => m[1]).slice(0, 2);
  assert.equal(blocks.length, 2);
  for (const b of blocks) {
    const acc = /--accent:(#[0-9a-fA-F]{3,6})/.exec(b)[1], on = /--on-accent:(#[0-9a-fA-F]{3,6})/.exec(b)[1];
    assert.ok(ratio(acc, on) >= 4.5, `${on} on ${acc} = ${ratio(acc, on).toFixed(2)}`);
  }
});

test('[R-373] 캐시에 없을 때 부르는 fetch 도 HTTP 캐시 다시 확인(no-cache) · 내비게이션은 redirect manual · 404.html 앱 셸에', () => {
  const sw = read('sw.js');
  assert.doesNotMatch(sw, /return fetch\(request\)\.then/);
  assert.match(sw, /new Request\(url\.href, \{ cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' \}\)/);
  // v378: 데이터 분기는 navigate 면 url.href 로, 아니면 request 로 — 둘 다 no-cache (xreview B3)
  assert.match(sw, /: new Request\(request, \{ cache: 'no-cache' \}\);\s*return fetch\(fresh\)\.then/);
  assert.match(sw, /'\.\/404\.html',\n\];/);
});
