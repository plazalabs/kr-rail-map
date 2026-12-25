/* v394 구마다 견주면 · 30분 물결 (js/home-towns.js) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url), rd = p => readFileSync(join(ROOT, p), 'utf8'), T = req(join(ROOT, 'js/home-towns.js'));
test('[v394] 구 평균: 건물 없는 칸과 못 가는 칸은 평균에서 빼고, 갈 수 있는 몫은 따로', () => {
  const dong = ['가구 ㄱ동', '가구 ㄴ동', '가구 ㄴ동', '나시 ㄷ동', '나시 ㄷ동', '다군 ㄹ면'], N = T.names(6, i => dong[i]); assert.deepEqual(N.list, ['가구', '나시', '다군']);
  const M = T.mean(Uint8Array.of(10, 30, 99, 20, 255, 255), N, [0, 0, 1, 0, 0, 0]); assert.deepEqual(M, [{ avg: 20, has: 100 }, { avg: 20, has: 50 }, { avg: null, has: 0 }]);
  assert.deepEqual([...T.paint(M, N, 6)], [20, 20, 20, 20, 20, 255]);
});
test('[v394] 물결의 몫: 정한 분과 같은 칸까지, 앞 n 칸만, 못 가는 칸은 밖', () => { const A = Uint8Array.of(10, 30, 31, 255, 5); assert.equal(T.within(A, 30, 4, [0, 0, 0, 0, 0]), 50); assert.equal(T.within(A, 30, 5, [0, 1, 0, 0, 0]), 50); assert.equal(T.within(A, 30, 0, []), 0); });
test('[v394] 화면: 주소의 지도 이름이 서로 다르고, 새 파일이 저장본에 있다', () => {
  const p = rd('js/home-page.js'), K = [.../var KEY = \{([^}]*)\}/.exec(p)[1].matchAll(/'(.)'/g)].map(m => m[1]); assert.equal(new Set(K).size, K.length); assert.ok(K.length >= 6);
  assert.match(rd('home.html'), /js\/home-towns\.js/); assert.ok(rd('sw.js').includes("'./js/home-towns.js'"));
  const H = req(join(ROOT, 'js/home-asks.js')), ks = k => { const r = H.asks({ card: null, kind: k, when: 'now', bus: 0, car: 0, dest: '강남역', apt: true, min: 38, walk: 3, tf: 0, other: 38 }); return r.top.concat(r.rest).map(q => q.k); };
  assert.ok(ks('time').includes('gu') && ks('time').includes('wave')); assert.ok(!ks('gu').includes('gu')); assert.ok(!ks('wave').includes('wave'));
});
