// v401 (회장 결정 12-25): 첫 화면에서 우리 집을 고르게 · 폰 단추 「우리 집 몇 분」 · 질문 네 묶음 · 색 설명은 지도 바로 아래
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = p => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n'), P = rd('js/home-page.js'), H = rd('home.html'), A = createRequire(import.meta.url)(join(ROOT, 'js/home-asks.js'));
const cut = (a, b) => { const i = P.indexOf(a), j = P.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return P.slice(i, j); }, one = re => { const m = re.exec(P); assert.ok(m, String(re)); return m[0]; };
const apts = [[1, '쌍용', '도봉구', '창동'], [2, '은마', '강남구', '대치동']], dests = [{ ids: ['g'], key: 'sg', name: '강남', label: '강남역' }, { ids: ['s'], key: 'ss', name: '서울', label: '서울역' }];
// 한 기기 = 저장소 하나. visit(search) = 그 주소로 새로 들어옴. shut = 저장을 막은 브라우저
function device(shut) {
  const box = {}, deny = () => { throw new Error('막힘'); }, localStorage = shut ? { getItem: deny, setItem: deny } : { getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = v; } };
  const code = [one(/var auto = .*/), one(/var KEY = \{[^}]*\};/), one(/var NAME = \{[^}]*\};/), 'var ' + one(/LIMS = \[[^\]]*\]/) + ';', cut('  function url(t, all)', '  function revisit(')].join('\n'), start = one(/eg = !homeOf\(own\(\)\) && [^;]*;/);
  const visit = (search = '') => new Function('apts', 'dests', 'W', 'FIRST', 'LAND', 'aptOf', 'cellOf', 'depart', 'foe', 'history', 'location', 'localStorage', 'extra', code + '\nvar trail = [], S; ' + start + ' S = pathOf(location.search).pop(); return { S, demo, keepHome, link, url, kept, pick: function (o) { keepHome(o); S.home = o; }, look: function (o) { S.home = o; } };')(
    apts, dests, { at: (u, v) => (u === 5 && v === -7 ? 9 : -1) }, { name: '쌍용', dong: '창동', dest: '강남' }, {}, a => ({ apt: a, key: 'a' + a[0] }), () => ({ spot: '5_-7', key: 'c9' }), d => ({ ...d }), () => null, {}, { origin: 'https://x', pathname: '/home.html', search }, localStorage, () => '');
  return { visit, box };
}
const eunma = { apt: apts[1], key: 'a2' };
test('[v401] 처음 온 사람: 보기 집이고, 주소에는 보기 집을 안 적고, 보낼 때는 적는다', () => {
  const v = device().visit(); assert.equal(v.S.home.key, 'a1'); assert.equal(v.demo(), true); assert.equal(v.url(v.S), 'to=g'); assert.equal(v.link(), 'https://x/home.html?to=g&h=1'); assert.match(v.url(v.S, true), /^h=1&/, '방문 기록에는 늘 적는다');
});
test('[v401] 한 번 고르면 다음에도 그 집, 역·짚은 곳도 기억한다', () => {
  const d = device(), v = d.visit(); v.pick(eunma); assert.equal(v.demo(), false); assert.equal(v.url(v.S), 'h=2&to=g');
  const w = d.visit(); assert.equal(w.S.home.key, 'a2'); assert.equal(w.demo(), false); assert.equal(d.visit('?ref=entry-map').S.home.key, 'a2');
  w.pick(dests[1]); assert.equal(d.visit().S.home.key, 'ss'); w.pick({ spot: '5_-7' }); assert.equal(d.visit().S.home.key, 'c9');
  const e = device(), x = e.visit(); x.pick({ apt: apts[0], key: 'a1' }); assert.equal(e.visit().demo(), false, '보기 집에 사는 사람이 고르면 다시 묻지 않는다');
});
test('[v401] 받은 주소가 먼저고, 받은 집은 고른 것으로 치지 않는다', () => {
  const d = device(), v = d.visit('?h=2&to=g'); assert.equal(v.S.home.key, 'a2'); assert.equal(v.demo(), false); assert.deepEqual(d.box, {}); assert.equal(d.visit().demo(), true);
  assert.equal(d.visit('?h=1&to=g').demo(), false, '보기 집을 일부러 보내 준 주소'); d.visit().pick(eunma); assert.equal(d.visit('?h=1&to=g').S.home.key, 'a1'); assert.equal(d.visit().S.home.key, 'a2');
});
test('[v401] 저장을 막은 브라우저·망가진 값에서도 멈추지 않는다', () => {
  const v = device(true).visit(); assert.equal(v.demo(), true); v.pick(eunma); assert.equal(v.demo(), false); assert.equal(v.S.home.key, 'a2');
  for (const bad of ['h=999', 'x', 'h=', '<b>', 'c=1_1']) { const d = device(); d.box['mincut-home'] = bad; const w = d.visit(); assert.equal(w.S.home.key, 'a1', bad); assert.equal(w.demo(), true, bad); }
});
test('[v401] 보기 집으로 질문을 누른 뒤 집을 고르고 뒤로 가면 고른 집으로 보인다 (저장이 막혀도)', () => {
  for (const shut of [false, true]) { const v = device(shut).visit(), past = { trail: [['처음', v.url(v.S, true)]] }; assert.equal(v.kept(past)[0].home.key, 'a1'); v.pick(eunma); assert.equal(v.kept(past)[0].home.key, 'a2'); }
  const w = device().visit('?h=1&to=g'), past = { trail: [['처음', w.url(w.S, true)]] }; w.pick(eunma); assert.equal(w.kept(past)[0].home.key, 'a1', '받은 집은 받은 그대로');
});
test('[v401] 기억하는 것은 이름으로 고르거나 「우리 집」으로 짚은 때만 (목록에서 구경한 집은 아니다)', () => {
  assert.equal(P.split('keepHome(').length - 1, 3); assert.match(P, /keepHome\(h\); setHome\(h\);/); assert.match(P, /if \(S\.card !== 'reach'\) keepHome\(spotted\); setHome\(spotted\);/); assert.match(P, /setHome\(o\.go\(\)\)/);
});
const base = { card: null, kind: 'time', when: 'now', bus: 0, dest: '강남역', apt: true, seoul: true, carOk: true, carMin: [30, 25, 40], min: 38, walk: 3, tf: 0, other: 38, gate: null, gateThen: null, zero: [], zeroThen: [], like: 32, reach: 1200, info: '436세대', seen: [] };
test('[v401] 질문 네 묶음: 모든 질문이 꼭 한 묶음에만 있다', () => {
  for (const card of [null, 'like', 'reach', 'info']) for (const kind of card ? ['time'] : ['time', 'gate', 'zero', 'land', 'duel', 'gu', 'wave', 'score', 'insight', 'lines']) for (const when of ['now', 'then']) for (const [bus, car] of [[0, 0], [1, 0], [2, 0], [0, 1], [0, 3]]) {
    const r = A.asks({ ...base, card, kind, when, bus, car, gateThen: when === 'now' ? 9 : null, railMin: 38, reach2: 1300 }), tag = JSON.stringify([card, kind, when, bus, car]);
    assert.deepEqual(r.groups.flatMap(g => g.list.map(q => q.k)).sort(), r.rest.map(q => q.k).sort(), tag); assert.ok(r.groups.length <= 4 && r.groups.every(g => g.list.length), tag);
  }
  assert.deepEqual(A.asks(base).groups.map(g => g.name), ['가는 길', '동네', '견주기', '땅과 집값']);
});
test('[v401] 점수는 그 집의 점수로, 못 받았으면 「재 보기」 · 물결은 쉬운 말로', () => {
  const f = o => { const r = A.asks({ ...base, ...o }); return r.top.concat(r.rest); }; assert.equal(f({}).find(q => q.k === 'score').a, null); assert.equal(f({ score: 52.34 }).find(q => q.k === 'score').a, '52.3점'); assert.equal(f({}).find(q => q.k === 'wave').q, '강남역까지 30분 안 지도');
  assert.ok(!/물결은|100점 만점'\)/.test(rd('js/home-asks.js'))); assert.match(P, /\(S\.kind !== 'time' \|\| to === u2\) && !thrifty\(\)/);
});
test('[v401] 색 설명은 지도 바로 아래, 질문보다 위 · 빨강과 주황의 뜻도 거기에', () => {
  const at = s => { const i = H.indexOf(s); assert.ok(i > 0, s); return i; }; for (const id of ['rule', 'gain', 'means', 'offkey']) assert.ok(at('id="' + id + '"') > at('id="seg"') && at('id="' + id + '"') < at('id="num"'), id);
  assert.ok(at('id="num"') < at('id="asks"') && at('id="asks"') < at('id="other"')); assert.doesNotMatch(H, /다른 질문 모두 보기/); assert.doesNotMatch(P, /style\.visibility/);
});
test('[v401] 폰 첫 지도: 알약은 우리 집, 우리 역은 더보기에', () => {
  const c = rd('css/style.css'), m = c.slice(c.indexOf('#toolbar > .tb-gtx { min-height: 44px; }')); assert.ok(m.indexOf('#toolbar > .tb-home { display: none; }') > 0 && m.indexOf('#toolbar > .tb-home { display: none; }') < m.indexOf('#m-gtx {'));
  assert.match(rd('index.html'), /class="tb-gtx" href="gtx\.html\?ref=entry-map"/);
});
