/* v390 「우리 집에서 몇 분」 카드: 질문 셋 고르기 · 비슷한 단지 · 30분 안 동네 · 허가 · 경기 아파트 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url);
const rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
const A = req(join(ROOT, 'js/home-asks.js')), S = J('data/walk-apts.json'), G = J('data/walk-apts-gg.json'), P = J('data/permit.json');
const base = { card: null, kind: 'time', when: 'now', bus: 0, dest: '강남역', apt: true, min: 38, walk: 3, tf: 0, other: 38, gate: null, gateThen: null, zero: [], zeroThen: [], like: 32, reach: 1200, info: '436세대', seen: [] };
const ask = o => A.asks({ ...base, ...o }), keys = o => ask(o).top.map(q => q.k), every = o => { const r = ask(o); return r.top.concat(r.rest); };

test('[v390] 그 집에서 눈에 띄는 것이 맨 앞 질문이 된다', () => {
  assert.equal(keys({ walk: 22 })[0], 'bus'); assert.equal(ask({ walk: 22 }).top[0].q, '역이 먼데 버스는?');
  assert.equal(keys({ other: 20 })[0], 'then'); assert.equal(ask({ other: 20 }).top[0].a, '20분');
  assert.equal(keys({ min: null, walk: 0, other: 41 })[0], 'then'); assert.equal(keys({ min: null, walk: 0, other: null })[0], 'bus');
  assert.equal(keys({ gate: 6, gateThen: 6 })[0], 'gate'); assert.equal(keys({ gate: null, gateThen: 9 })[0], 'gate31');
  assert.equal(keys({ kind: 'gate' })[0], 'time'); assert.equal(keys({ card: 'reach', reach2: 1300 })[0], 'time');
});
test('[v390] 질문은 늘 셋, 나머지는 「다른 질문」에 다 있다 — 없어진 기능이 없다', () => {
  for (const card of [null, 'like', 'reach', 'info']) for (const kind of card ? ['time'] : ['time', 'gate', 'zero']) for (const when of ['now', 'then']) for (const bus of [0, 1, 2]) {
    const f = { card, kind, when, bus, railMin: 38, busMin: 38 }, r = ask(f), K = every(f).map(q => q.k), tag = JSON.stringify([card, kind, when, bus]);
    assert.equal(r.top.length, 3, tag); assert.equal(new Set(K).size, K.length, tag + ' 겹침');
    if (kind !== 'time' || card) assert.ok(K.includes('time'), tag);
    assert.ok(K.includes(when === 'now' ? 'then' : 'now'), tag); if (!bus) assert.ok(K.includes('bus'), tag); else if (kind === 'time' && !card) assert.ok(K.includes('rail'), tag);
    for (const k of ['gate', 'zero']) assert.equal(K.includes(k) || K.includes(k + '31'), kind !== k, tag + k);
    for (const k of ['like', 'reach', 'info']) assert.equal(K.includes(k), card !== k, tag + k);
  }
  assert.ok(!every({ apt: false }).some(q => q.k === 'info')); assert.ok(!every({ like: null }).some(q => q.k === 'like'));
});
test('[v390] 못 센 답을 숫자로 꾸미지 않는다', () => {
  const q = k => o => every(o).find(x => x.k === k).a;
  assert.equal(q('bus')({}), null); assert.equal(q('bus')({ busMin: 38 }), '그대로'); assert.equal(q('bus')({ busMin: 30 }), '30분');
  assert.equal(q('gate')({ gate: undefined }), null); assert.equal(q('gate')({ gate: null }), '30분 넘음'); assert.equal(q('zero')({ zero: undefined }), null); assert.equal(q('zero')({ zero: null }), '걸어갈 역 없음'); assert.equal(q('zero')({ zero: ['도심', '강남'] }), '도심·강남'); assert.equal(q('reach')({ reach: undefined }), null);
});
test('[v390] 비슷한 단지: 세대수·나이·5분 이상 빠름을 지키고 가까운 차례', () => {
  const L = S.apts.map((a, i) => ({ a, y: S.years[i] })), h = L.find(o => o.a[4] === 436 && o.y === 1995) || L.find(o => o.a[4] > 400 && o.y), t = a => 20 + a[0] % 30;
  const r = A.similar(L, h, 40, t, 5); assert.equal(r.length, 5);
  r.forEach((x, i) => { assert.ok(x.o.a[4] >= h.a[4] * 0.7 && x.o.a[4] <= h.a[4] * 1.4 && Math.abs(x.o.y - h.y) <= 7 && x.min <= 35 && x.o !== h); if (i) assert.ok(x.d >= r[i - 1].d); });
  assert.deepEqual(A.similar(L, h, null, t, 5), []); assert.deepEqual(A.similar(L, { a: [...h.a.slice(0, 4), 0, ...h.a.slice(5)], y: h.y }, 40, t, 5), []);
});
test('[v390] 30분 안 동네: 동네 단지 수를 더하면 전체와 같다', () => {
  const L = S.apts.concat(G.apts).map(a => ({ a })), own = new Set(S.apts), t = a => a[0] % 7 ? a[0] % 60 : null, r = A.reach(L, t, a => own.has(a));
  assert.equal(r.n, L.filter(o => t(o.a) != null && t(o.a) <= 30).length); assert.equal(r.seoul + r.gg, r.n); assert.equal(r.towns.reduce((s, x) => s + x.n, 0), r.n); assert.ok(r.towns.every(x => t(x.a) === x.min));
});
test('[v390] 허가: 40곳, 기간이 지나면 「필요함」이라고 하지 않는다', () => {
  assert.equal(P.areas.length, 40); assert.equal(P.areas.filter(r => /^[가-힣]+구$/.test(r.sgg)).length, 25);
  const have = new Set(S.apts.concat(G.apts).map(a => a[2])); for (const r of P.areas) assert.ok(have.has(r.sgg), r.sgg);
  assert.deepEqual(A.permit(P, '강남구', '2026-12-25'), { to: '2027-06-30', old: false }); assert.equal(A.permit(P, '강남구', '2027-07-01').old, true); assert.equal(A.permit(P, '김포시', '2026-12-25'), null); assert.equal(A.permit(null, '강남구', '2026-12-25'), null);
});
test('[v390] 경기 아파트: 번호가 서울과 안 겹치고 준공 연도가 같은 차례', () => {
  assert.ok(G.apts.length > 7000); assert.equal(G.years.length, G.apts.length); assert.equal(S.years.length, S.apts.length);
  assert.equal(new Set(S.apts.concat(G.apts).map(a => a[0])).size, S.apts.length + G.apts.length); assert.ok(G.years.concat(S.years).every(y => !y || (y > 1950 && y < 2028)));
  assert.ok(G.apts.every(a => [0, 2].includes(a[5])), '경기는 정문을 찾은 곳이 없다 — "정문에서"라고 적으면 안 됨');
});
test('[v390] 화면 연결: 저장 목록·배포 목록·출처·옛 문구', () => {
  const h = rd('home.html'), p = rd('js/home-page.js'), b = rd('tools/build_public.js'), s = J('data/sources.json').sources;
  assert.ok(h.indexOf('js/home-asks.js') > 0 && h.indexOf('js/home-asks.js') < h.indexOf('js/home-page.js')); assert.ok(rd('sw.js').includes("'./js/home-asks.js'"));
  for (const f of ['data/walk-apts-gg.json', 'data/permit.json']) { assert.ok(b.includes("'" + f + "'"), f); assert.ok(s.some(x => x.feeds.includes(f)), f); assert.ok(p.includes("'" + f + "'"), f); }
  for (const old of ['아직 서울만', '아파트 (서울)', '재는 중이라 아직']) assert.ok(!(h + p).includes(old), old);
  for (const id of ['trail', 'cap', 'asks', 'other', 'rows', 'menu', 'seg', 'pick']) assert.ok(h.includes('id="' + id + '"'), id);
  assert.ok(!/추천|사세요|오를|유망/.test(h + p + rd('js/home-asks.js')), '권하는 말'); assert.match(rd('js/home-cards.js'), /TOP 3/, '첫 화면 카드(js/home-cards.js)는 그대로');
});
test('[v390] 단지 찾기: 띄어 쓴 말·영어 상표·괄호·「아파트」를 붙여도 찾는다', () => {
  const L = S.apts.concat(G.apts).map(a => [A.norm(a[1]), A.norm(a[3]), A.norm(a[2] + a[3]) + A.norm(a[1]), a]), hit = q => L.filter(r => A.match(q, r[0], r[1], r[2]) >= 0).map(r => r[3][3] + ' ' + r[3][1]);
  for (const [q, want] of [['정자동 아이파크', '정자동 현대I-PARK1'], ['느티마을3단지', '정자동 느티마을(3단지)(공무원)'], ['상록마을 우성', '정자동 상록마을(3단지우성아파트)'], ['명륜2가 아남1', '명륜2가 아남1'], ['분당파크뷰 아파트', '정자동 분당파크뷰'], ['아남1아파트', '명륜2가 아남1']]) assert.ok(hit(q).includes(want), q + ' → ' + hit(q).slice(0, 5));
  assert.ok(hit('e편한세상').length === hit('이편한세상').length && hit('e편한세상').length > 100); assert.equal(hit('없는이름단지').length, 0); assert.equal(hit('  ').length, 0);
  for (const [n, , , a] of L) assert.equal(A.match(a[1], n, 'x', n), 0, a[1]);
});
