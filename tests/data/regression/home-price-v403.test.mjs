/* v403 바깥 코드 검사(12-25 밤, 69점) 지적: 단지 집값 그림과 「그때 이 집」 글 */
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = f => readFileSync(join(ROOT, f), 'utf8'), J = f => JSON.parse(rd(f)), req = createRequire(import.meta.url), V = req(join(ROOT, 'js/home-price.js')), H = req(join(ROOT, 'js/home-pair.js'));
// 그림을 그려 볼 만큼만 있는 작은 화면
class E { constructor(t) { this.tag = t; this.kids = []; this.attr = {}; this.style = {}; this.dataset = {}; this.className = ''; this.on = {}; } append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.attr[k] = v; } addEventListener(k, f) { this.on[k] = f; } set textContent(v) { this.kids = v === '' ? [] : [String(v)]; } get textContent() { return this.kids.map(k => typeof k === 'string' ? k : k.textContent).join(''); } find(f) { return this.kids.flatMap(k => typeof k === 'string' ? [] : [...(f(k) ? [k] : []), ...k.find(f)]); } querySelector() { return null; } }
globalThis.document = { createElement: t => new E(t), createElementNS: (_, t) => new E(t) };
const D = J('data/apt-price.json'), P = V.create(D), apts = J('data/walk-apts.json').apts, by = new Map(apts.map(a => [a[0], a])), nameOf = id => by.get(id) ? by.get(id)[3] + ' ' + by.get(id)[1] : '';
const draw = (id, kind) => { const box = new E('div'), a = by.get(id); assert.ok(V.draw(box, { price: P, id, kind, won: H.won, nameOf, near: apts.filter(x => x[2] === a[2] && x[3] === a[3] && x[0] !== id).map(x => x[0]), go() {} })); return box; };
const near = box => { const u = box.kids.findIndex(k => k.textContent === '같은 동의 다른 단지'); return u < 0 ? [] : box.kids[u + 1].kids.map(li => li.kids[0]); };
test('[v403] 번호가 둘인 단지: 같은 동 목록에 자기가 안 나오고, 이웃에서는 한 줄만', () => {
  for (const [b, a] of Object.entries(D.same)) for (const id of [+a, +b]) if (by.has(id)) near(draw(id)).forEach(r => assert.ok(!r.textContent.startsWith(nameOf(+a) + r.textContent.slice(nameOf(+a).length).match(/^\d/)?.[0]), r.textContent));
  const other = apts.find(x => x[3] === by.get(7)[3] && x[2] === by.get(7)[2] && x[0] !== 7 && x[0] !== 3929 && P.of(x[0]).length), L = near(draw(other[0])).map(r => r.textContent); assert.equal(new Set(L).size, L.length);
});
test('[v403] 앞선 곳 목록에서 자기 줄은 「이 단지」이고 눌리지 않는다', () => {
  const own = draw(3211, 4).find(k => k.className === 'row own'); assert.equal(own.length, 1); assert.equal(own[0].tag, 'div'); assert.match(own[0].textContent, /이 단지 · 예상보다/);
});
test('[v403] 마지막 거래가 2026년이 아니면 끝 숫자는 그 해 자리에, 해를 붙여서', () => {
  let n = 0; for (const [id, L] of Object.entries(D.apts)) for (const r of L) { const y = r[11], e = y.reduce((a, v, i) => v ? i : a, -1); if (e >= 20 || y.filter(Boolean).length < 5 || !by.has(+id) || n > 20) continue; n++; const t = draw(+id, r[0]).find(k => k.tag === 'text' && k.textContent.includes('(' + (2006 + e) + ')')); assert.equal(t.length, 1, id); assert.ok(t[0].attr.x <= 22 + e * 15.3 + 17); } assert.ok(n > 5);
});
test('[v403] 거래 달과 경계값 문장', () => {
  assert.equal(V.month(2611), '2026년 11월'); assert.equal(V.month(905), '2009년 5월'); assert.equal(H.spread([70000, 140000]), '값이 같던 두 집이 지금은 두 배로 벌어졌습니다.'); assert.match(H.spread([1, 3]), /세 배로/); assert.match(H.spread([1, 3.2]), /세 배 넘게/); assert.equal(H.regret('가', 5, 5).join(''), '그때 가에 갔어도 지금 같은 값');
});
test('[v403] 짝이 있는 묶음은 모두 집값에도 있고, 새 파일은 배포와 출처에 있다', () => {
  for (const g of J('data/pair.json').groups) assert.ok(P.of(g[0]).some(r => r.rank && Math.abs(r.area - g[1]) <= 3), String(g)); assert.match(rd('data/sources.json'), /data\/apt-price\.json/); const b = rd('tools/build_public.js'); assert.ok(b.includes('data/apt-price.json')); assert.equal(new Set(D.rest.map(r => r[6].split(' ')[0])).has(''), false);
});
test('[v403] 화면 연결: 뒤로 가기에 크기와 짝, 받는 사이 옮기기, 차로 서울 밖, 거래 적은 우리 집 점선', () => {
  const p = rd('js/home-page.js'); assert.match(p, /revisit\(kept\(e\.state\) \|\| pathOf\(location\.search\), location\.search\)/); assert.match(p, /showPrice\(box, S\.home\.apt\); box\.dataset\.id = k;/); assert.match(p, /차 시간은 아직 서울 안끼리만 셉니다\.'\)\)/); assert.match(p, /c \+ \(o\.few \? ' few' : ''\)/);
  // 우리 집으로 골랐을 때와 견주는 집일 때 차 시간의 자리를 똑같이(500m) 찾는다
  assert.match(p, /p\.car = W\.near\(a\[6\], a\[7\], 5\)/); assert.match(p, /o\.cc = W\.near\(o\.x, o\.y, 5\)/); assert.deepEqual(H.minutes(null, null, '차 시간 없음'), ['차 시간 없음', '']); assert.deepEqual(H.minutes(null, null), ['길 없음', '']);
});
