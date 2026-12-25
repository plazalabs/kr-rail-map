/* v404 「그때 이 집」 카드 점검(12-25 밤) 열 가지 */
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = f => readFileSync(join(ROOT, f), 'utf8'), J = f => JSON.parse(rd(f)), req = createRequire(import.meta.url), H = req(join(ROOT, 'js/home-pair.js')), V = req(join(ROOT, 'js/home-price.js')), Q = req(join(ROOT, 'js/home-asks.js'));
const D = J('data/pair.json'), A = J('data/apt-price.json'), W = J('data/walk-apts.json'), M = H.create(D), P = V.create(A), year = new Map(W.apts.map((a, i) => [a[0], W.years[i]])), page = rd('js/home-page.js'), code = s => rd(s).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
const C = { stn: '창동역', name: 'GTX-C' }, me = { me: true, name: '우리 집' };
test('[v404-1] GTX 이름이 보인다: 「GTX가 열리면」, 「창동역 GTX-C로 20분 빨라짐」', () => {
  assert.equal(H.faster(C, 67, 47), '창동역 GTX-C로 20분 빨라짐'); assert.equal(H.faster({ stn: '여의도역', name: '신안산선' }, 40, 30), '여의도역 신안산선으로 10분 빨라짐'); assert.equal(H.faster(null, 55, 36), '지금보다 19분 빨라짐');
  const r = H.soon([{ ...me, a: 67, b: 47, line: C }, { name: '마장동 현대', a: 35, b: 35 }, { name: '관악산휴먼시아2단지', a: 66, b: 66 }], '강남역'); assert.deepEqual(r, { title: 'GTX가 열리면', rows: [{ me: true, text: '우리 집만 20분 빨라짐', sub: '창동역 GTX-C · 강남역까지', min: '67분 → 47분' }], same: '마장동 현대 35분, 관악산휴먼시아2단지 66분은 그대로' });
  assert.match(page, /HomePair\.faster\(newLine\(r, rail\('then'\)\), now\.min, r\.min\)/); assert.match(page, /'2031년에 계획대로 열렸을 때의 추정\./);
});
test('[v404-1] 노선 이름은 길찾기 자료에서: 안 연 수도권 노선 이름이 모두 짧게 줄어든다. GTX 를 안 타면 GTX 라고 하지 않는다', () => {
  const L = J('data/lines.geojson').features.map(f => f.properties).filter(p => p.status && p.status !== 'open'); L.forEach(p => { const n = H.shortLine(p.name_ko); assert.ok(n && n.length <= 14 && !/[()]/.test(n), p.name_ko); if (/^GTX/.test(p.name_ko)) assert.match(n, /^GTX-[A-Z]$/); });
  assert.deepEqual(['GTX-A 서울역~수서', '7호선 도봉산~옥정 연장', '위례선(트램)', '월곶~판교선', '9호선 4단계 연장'].map(H.shortLine), ['GTX-A', '7호선 연장', '위례선', '월곶~판교선', '9호선 연장']);
  const r = H.soon([{ ...me, a: 50, b: 40, line: { stn: '가역', name: '신안산선' } }], '여의도역'); assert.equal(r.title, '새 노선이 열리면'); assert.equal(r.rows[0].text, '우리 집 10분 빨라짐'); assert.equal(H.soon([{ ...me, a: 50, b: 40 }], '강남역', true).title, '동부간선 지하도로가 열리면');
});
test('[v404-2] 「쌈」「비쌈」 대신 「덜 오름」「더 오름」, 2014년 이후에 지은 단지는 견주기에서 뺀다', () => {
  assert.doesNotMatch(code('js/home-price.js'), /쌈|쌉니다|비싸|예상보다/); assert.equal(V.gap(P.best(1737)).say, '덜 오름'); let n = 0;
  for (const [id, L] of Object.entries(A.apts)) if (year.get(+id) >= 2014) L.forEach(r => { n++; assert.equal(r[6], 0); assert.equal(r[7], 0); }); assert.ok(n >= 70); const x = P.best(2333); assert.equal(x.rank, 0); assert.ok(x.now > 0); assert.doesNotMatch(rd('home.html').match(/\.pr-big b\{[^}]*\}/)[0], /--ok/);
});
test('[v404-3] 짝이 없어도 카드가 남는다: 집값이 있으면 지금 집값, 없으면 「GTX가 열리면」만', () => {
  assert.deepEqual(M.solo(69), { area: 77, now: 318400, deals: 46, ym: 0 }); assert.equal(M.solo(5888), null); assert.match(page, /그때 같은 값이던 짝을 못 찾았습니다/); assert.match(page, /on = cardOn\(\)/);
  for (const id of Object.keys(D.solo)) { assert.equal(M.sizes(+id).length, 0, id); const s = M.solo(+id); assert.ok(s.now > 0 && P.of(+id).some(r => s.ym ? r.last * 100 === s.now : r.now * 100 === s.now), id); }
});
test('[v404-4] 버스가 더 빠르면 버스가 큰 글자, 전철은 바로 아래 줄', () => {
  const f = { card: null, kind: 'time', when: 'now', bus: 1, auto: true, dest: '강남역', apt: true, seoul: false, carOk: false, min: 62, railMin: 102, walk: 1, tf: 0, other: 62, soon: true, seen: [] }; assert.deepEqual(Q.asks(f).top[0], { k: 'rail', q: '전철만 타면?', a: '102분' });
  assert.match(page, /b\.min < r\.min/); assert.match(page, /S\.how === 'only'/);
});
test('[v404-4] 저절로 버스로 바꾼 집은 주소에 b 를 안 적고(다른 지도·카드는 적음), 「전철만」을 고르면 b=0. 방문 기록에는 표시가 남고, 집이 바뀌면 지운다', () => {
  const cut = (a, b) => { const i = page.indexOf(a), j = page.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return page.slice(i, j).replace(/\r/g, ''); }, m = new Function('var KEY = { duel: "d" }, eg = false; function sample() { return false; }\n' + cut('  function url(t, all)', '  /* 고른 집은') + cut('  function leave(t)', '  function railNow') + '\nreturn { url: url, leave: leave };')();
  const t = { how: 'auto', kind: 'time', when: 'now', bus: 1, car: 0, sub: '', card: null, pick: 'to', home: { key: 'a1', apt: [1] }, dest: { key: 's2', ids: ['2'] }, vs: null }; assert.equal(m.url(t), 'h=1&to=2'); assert.equal(m.url(t, true), 'h=1&to=2&b=1&ab=1'); assert.equal(m.url({ ...t, how: '' }), 'h=1&to=2&b=1'); assert.equal(m.url({ ...t, how: 'only', bus: 0 }), 'h=1&to=2&b=0'); assert.equal(m.url({ ...t, how: 'only', bus: 0, car: 1 }), 'h=1&to=2&r=1');
  assert.match(m.url({ ...t, kind: 'duel' }), /b=1/); assert.match(m.url({ ...t, card: 'like' }), /b=1/); assert.deepEqual([m.leave({ how: 'auto', bus: 1 }), m.leave({ how: '', bus: 1 }), m.leave({ how: 'only', bus: 0 })], [{ how: '', bus: 0 }, { how: '', bus: 1 }, { how: '', bus: 0 }]);
  assert.match(page, /S\.bus !== bus0\)\) recolor\(\)/); assert.match(page, /year: years\.get\(a\[0\]\)/);
});
test('[v404 검사] 제목과 글: 늦어지기만 하면 「2031년에는」, 새로 갈 수 있게 된 집에 「만」을 안 붙이고, 「(예)」는 떼고 적는다', () => {
  assert.equal(H.soon([{ ...me, a: 30, b: 32 }, { name: '가', a: 20, b: 20 }], '강남역').title, '2031년에는'); assert.equal(H.soon([{ ...me, a: null, b: 40, line: C }, { name: '가', a: 20, b: 20 }], '강남역').rows[0].text, '우리 집 갈 수 있게 됨'); assert.equal(H.soon([{ me: true, name: '창동 쌍용 (예)', a: 35, b: 35 }, { name: '가', a: 20, b: 20 }], '강남역').same, '두 집 모두 강남역까지 그대로: 창동 쌍용 35분, 가 20분');
});
test('[v404-7·8] 카드가 2031년을 보여 주면 「2031년에는?」을 안 묻고, 모두 그대로면 한 줄', () => {
  const f = { card: null, kind: 'time', when: 'now', bus: 0, dest: '강남역', apt: true, seoul: true, carOk: true, min: 67, walk: 15, tf: 2, other: 47, seen: [] }, k = o => { const r = Q.asks({ ...f, ...o }); return r.top.concat(r.rest).map(q => q.k); }; assert.ok(k({}).includes('then')); assert.ok(!k({ soon: true }).includes('then')); assert.ok(k({ soon: true, when: 'then' }).includes('now'));
  const g = H.soon([{ ...me, a: 35, b: 35 }, { name: '가', a: 38, b: 38 }, { name: '나', a: 67, b: 67 }], '강남역'); assert.deepEqual(g, { title: 'GTX가 열리면', rows: [], same: '세 집 모두 강남역까지 그대로: 우리 집 35분, 가 38분, 나 67분' });
  assert.equal(H.soon([{ ...me, a: 55, b: 36 }, { name: '가', a: 29, b: 29 }, { name: '나', a: null, b: null }], '강남역', true).same, '가 29분은 그대로, 나 차 시간 없음'); assert.equal(H.soon([{ ...me, a: null, b: null }], '강남역').same, '강남역까지 길 없음');
});
test('[v404-9·10] 처음 크기의 첫 짝은 지금 값이 벌어진 것이 있으면 그것, 빨라짐은 파랑', () => {
  D.pairs.forEach((s, g) => s.forEach(L => { const far = L.map(j => { const a = D.groups[g][3], b = D.groups[j][3]; return Math.max(a, b) / Math.min(a, b) >= 1.1; }); if (far.includes(true)) assert.ok(far[0], String(g)); }));
  assert.match(rd('home.html'), /\.how \.up\{color:var\(--accent\)/); assert.match(rd('home.html'), /\.pa-if\.up b\{color:var\(--ok\)\}/);
});
