// 회귀(v366): 데이터는 서비스 워커 Cache First → 데이터 캐시 이름이 앱 버전과 같이 올라가야 다시 찾은 사람도 새 자료를 받는다.
// v358~v365 동안 data-v357 에 멈춰 지도 노선 카드가 예전 문구를 보여 줌(로컬 v365 실패).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sw = readFileSync('sw.js', 'utf8');
test('[R-366-1] sw.js 데이터 캐시 버전 = 앱 캐시 버전', () => {
  const app = (sw.match(/APP_CACHE = 'kr-rail-map-app-v(\d+)'/) || [])[1];
  const data = (sw.match(/DATA_CACHE = 'kr-rail-map-data-v(\d+)-r'/) || [])[1];
  assert.ok(app && data, '버전 못 찾음');
  assert.equal(data, app, `데이터 캐시 v${data} ≠ 앱 v${app}`);
});
test('[R-366-2] rank.json 에 GTX-C 예전 날짜 문구 없음', () => {
  const rank = readFileSync('data/rank.json', 'utf8');
  assert.ok(!rank.includes('2026년 9월 본공사 착공'), 'rank.json 에 예전 문구 남음');
  assert.ok(rank.includes('2026-09-15 착공 (국토교통부 2026-09-14 발표)'), 'rank.json 에 새 문구 없음');
});
