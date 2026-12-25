// v399: 첫 지도에 큰길·용도지역·중심지·정비구역 깔기 + 반중력 코드 검사(58점) 지적이 다시 나오지 않게
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, existsSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path'; import vm from 'node:vm';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p)), req = createRequire(import.meta.url);
const ctx = vm.createContext({ console, setTimeout }); ctx.window = ctx; vm.runInContext(rd('js/land-layer.js'), ctx); const L = ctx.LandLayer, plain = o => JSON.parse(JSON.stringify(o));

test('[v399] 칸 자리를 경위도로 되돌렸다가 다시 칸으로 바꾸면 제자리(1m 안)', () => {
  const fit = J('data/walk-cells.json').fit; assert.deepEqual(plain(L.FIT), { x: fit.x, y: fit.y });
  const at = (a, g, l) => a[0] + a[1] * g + a[2] * l + a[3] * g * l + a[4] * l * l + a[5] * g * g + a[6] * g * g * l + a[7] * g * l * l + a[8] * l * l * l + a[9] * g * g * g;
  for (const [x, y] of [[10, 10], [200, 150], [390, 300], [-200, 500], [600, -300]]) { const [lng, lat] = L.geo(x, y), g = lng - 127, l = lat - 37.55; assert.ok(Math.hypot(at(fit.x, g, l) - x, at(fit.y, g, l) - y) < 0.01, `${x},${y}`); }
});
test('[v399] 네 가지 다 그려지고 빛깔이 밝은·어두운 화면에 다 있다', () => {
  for (const [k, f] of [['w', 'land-road'], ['z', 'land-zone'], ['c', 'land-zone'], ['r', 'land-redev']]) {
    const fc = L.build(k, J(`data/${f}.json`)), F = fc.features || fc; assert.ok(F.length, k);
    for (const [c] of L.KINDS[k].key) { assert.ok(L.LIGHT[c], c); assert.ok(L.DARK[c], c); }
  }
});
test('[v399] 첫 지도: 단추 넷이 있고 처음엔 꺼져 있고, 저장·배포 목록에 들어 있다', () => {
  const h = rd('index.html'); for (const k of 'wzcr') { const m = h.match(new RegExp(`<input[^>]*id="layer-land-${k}"[^>]*>`)); assert.ok(m, k); assert.ok(!/checked/.test(m[0]), k); assert.ok(h.includes(`data-land="${k}"`), k); }
  assert.match(rd('sw.js'), /land-layer\.js/); assert.ok(!/data\/land-/.test(h), '처음부터 받지 않는다'); assert.match(rd('home.html'), /og-home\.jpg/); assert.ok(existsSync(join(ROOT, 'image/og-home.jpg')));
});
test('[v399] 맞대결 몫을 더하면 늘 100%', () => {
  const D = req(join(ROOT, 'js/home-duel.js')); for (let a = 0; a <= 40; a++) for (let b = 0; a + b <= 40; b++) { const m = Uint8Array.from({ length: 40 }, (_, i) => i < a ? 0 : i < a + b ? 4 : 2), s = D.share(m, 40, new Uint8Array(40)); assert.equal(s.a + s.b + s.same, 100, `${a} ${b}`); }
});
test('[v399] 구마다 빨라진 분: 두 때 다 갈 수 있는 칸끼리만 견준다', () => {
  const T = req(join(ROOT, 'js/home-towns.js')); assert.deepEqual(T.gain([50, 40, 255], [40, 40, 90], { id: [0, 0, 0], list: ['가구', '나구'] }, [0, 0, 0]), [5, 0]);
});
test('[v399] 집값을 모르는 동은 「둘 다 보통」이 아니다', () => {
  const s = rd('js/home-insight.js'); assert.match(s, /r\.gain == null \|\| r\.price == null \? 0 : 4/);
});
test('[v399] 주소에 이상한 말이 와도 물체의 타고난 이름을 읽지 않는다', () => {
  const p = rd('js/home-page.js'), r = p.slice(p.indexOf('function read(text)'), p.indexOf('function kept(')); assert.ok(!/\}\[q\.get\(/.test(r)); assert.ok(!/LAND\[s\]/.test(r));
});
test('[v399] 서울 밖이면 종합 점수를 묻지 않고, 차로 못 재는 곳에서는 저녁을 묻지 않는다', () => {
  const A = req(join(ROOT, 'js/home-asks.js')), all = o => { const r = A.asks({ card: null, kind: 'time', when: 'now', bus: 0, dest: '강남역', min: 30, walk: 3, tf: 0, other: 30, seen: [], ...o }); return r.top.concat(r.rest).map(q => q.k); };
  assert.ok(!all({ seoul: false }).includes('score')); assert.ok(all({ seoul: true, carOk: false }).includes('score')); assert.ok(!all({ car: 1, carOk: false, seoul: true }).includes('eve'));
});
