// 회귀(v348): 화면의 판 이름(js/sw-register.js PAGE_VERSION)과 서비스 워커의 판 이름(sw.js APP_CACHE)이 같아야 한다.
// 다르면 새 판을 올린 뒤 늘 '새 버전이 있어요' 띠가 뜨거나(이름 안 맞음), 진짜 새 판인데 안 뜬다.
// sw.js 판을 올릴 때 sw-register.js 도 같이 올릴 것.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('[R-348v] sw-register.js PAGE_VERSION = sw.js APP_CACHE', () => {
  const sw = read('sw.js').match(/const APP_CACHE = '([^']+)'/);
  const pg = read('js/sw-register.js').match(/const PAGE_VERSION = '([^']+)'/);
  assert.ok(sw, 'sw.js APP_CACHE 없음');
  assert.ok(pg, 'sw-register.js PAGE_VERSION 없음');
  assert.equal(pg[1], sw[1]);
});

test('[R-348v] sw.js 가 판 묻기(app-version?)에 답한다', () => {
  assert.match(read('sw.js'), /event\.data === 'app-version\?'[\s\S]{0,120}postMessage\(APP_CACHE\)/);
});
