// 회귀(v378 · F1b 교차 검증): 게시판 문자형 역 ID · SW 데이터 navigate·origin · 5개 HTML sw-register · 버전 일치
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');
const require = createRequire(import.meta.url);

test('[F1b-1] 문자형 역 ID(st-dongbuk-0, st-l2-sinchon) 통과 · st-1% 거부(fail-closed) · 29자 초과 ID 보호', async () => {
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  const seen = [];
  globalThis.window = {
    KR_BOARD_CONFIG: {
      supabaseUrl: 'https://abcdefgh.supabase.co',
      anonKey: 'x'.repeat(40),
    },
  };
  globalThis.fetch = async (u) => {
    seen.push(String(u));
    return { ok: true, json: async () => [] };
  };
  try {
    const B = require(join(ROOT, 'js/board.js'));

    await B.list({ kind: 'station', stationId: 'st-dongbuk-0' });
    await B.list({ kind: 'station', stationId: 'st-l2-sinchon' });
    const bad = await B.list({ kind: 'station', stationId: 'st-1%' });

    assert.equal(seen.length, 2, '형식 틀린 stationId 는 fetch 하지 않고 빈 목록(fail-closed)');
    assert.match(decodeURIComponent(seen[0]), /station=like\.\*·st-dongbuk-0/);
    assert.match(decodeURIComponent(seen[1]), /station=like\.\*·st-l2-sinchon/);
    assert.deepEqual(bad, []);

    assert.deepEqual(B.parseStation('왕십리·st-dongbuk-0'), { name: '왕십리', id: 'st-dongbuk-0' });
    assert.deepEqual(B.parseStation('신촌·st-l2-sinchon'), { name: '신촌', id: 'st-l2-sinchon' });
    assert.deepEqual(B.parseStation('테스트·st-1%'), { name: '테스트·st-1%', id: null });

    // 30자 안: 이름은 줄이고 ID 는 절대 자르지 않는다
    const tight = B.stationKey('메타폴리스', 'st-indeogwon-dongtan-line-10');
    assert.equal(tight, '메·st-indeogwon-dongtan-line-10');
    assert.ok(tight.length <= B.LIMIT.station);
    assert.equal(
      B.validate({ kind: 'station', station: '메타폴리스·st-indeogwon-dongtan-line-10', body: '테스트 글입니다' }).post.station,
      tight
    );

    // 29자 초과 ID: stationKey=null, validate 거부 (역 연결 없이 저장·ID 절단 금지)
    assert.equal(B.stationKey('길동생태공원', 'st-seoul-subway-line-9-phase4-1'), null);
    assert.equal(
      B.validate({ kind: 'station', station: '길동생태공원·st-seoul-subway-line-9-phase4-1', body: '테스트 글입니다' }).ok,
      false
    );
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch;
  }
});

test('[F1b-2] sw.js 데이터 분기에 navigate 처리 · isDataRequest 에 같은 origin 조건 · waitUntil', () => {
  const sw = read('sw.js');
  const dataFn = sw.match(/function isDataRequest\(url\)\s*\{[\s\S]*?\r?\n\}/);
  assert.ok(dataFn, 'isDataRequest 함수 없음');
  assert.match(dataFn[0], /url\.origin === self\.location\.origin/, 'isDataRequest 에 same-origin 조건 없음');

  const dataBranch = sw.match(/if \(isDataRequest\(url\)\)\s*\{[\s\S]*?\r?\n  \}/);
  assert.ok(dataBranch, 'isDataRequest 분기 없음');
  assert.match(dataBranch[0], /request\.mode === 'navigate'/, '데이터 분기에 navigate 분기 없음');
  assert.match(
    dataBranch[0],
    /new Request\(url\.href,\s*\{\s*cache:\s*'no-cache',\s*credentials:\s*'same-origin',\s*redirect:\s*'manual'\s*\}\)/,
    'navigate 새 Request 설정 불일치'
  );
  assert.match(dataBranch[0], /event\.waitUntil\(/, '데이터 캐시 저장에 event.waitUntil 없음');
});

test('[F1b-3] 5개 서브 HTML(gtx·rank·board·data·ladder)에 sw-register.js 등록', () => {
  for (const file of ['gtx.html', 'rank.html', 'board.html', 'data.html', 'ladder.html']) {
    const html = read(file);
    assert.match(html, /<script[^>]+src="js\/sw-register\.js"[^>]*><\/script>/, `${file} 에 js/sw-register.js 없음`);
  }
});

test('[F1b-4] sw.js APP_CACHE·DATA_CACHE · sw-register.js PAGE_VERSION 셋 다 같은 판', () => {
  const sw = read('sw.js');
  const reg = read('js/sw-register.js');
  const app = sw.match(/const APP_CACHE = 'kr-rail-map-app-(v\d+)'/);
  const data = sw.match(/const DATA_CACHE = 'kr-rail-map-data-(v\d+)-r'/);
  const page = reg.match(/const PAGE_VERSION = 'kr-rail-map-app-(v\d+)'/);
  assert.ok(app && data && page, '버전 상수 누락');
  assert.equal(app[1], data[1], 'APP_CACHE 와 DATA_CACHE 버전 불일치');
  assert.equal(app[1], page[1], 'APP_CACHE 와 PAGE_VERSION 버전 불일치');
});
