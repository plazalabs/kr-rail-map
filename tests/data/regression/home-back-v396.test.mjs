/* v396 (로컬 검사 v395 17번): 뒤로 가기가 카드를 건너뛰고 앞 페이지로 나가던 것. 주소 ↔ 상태가 서로 되돌아오는지 화면 코드 그대로 떼어 돌려 본다 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), P = readFileSync(join(ROOT, 'js/home-page.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = P.indexOf(a), j = P.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return P.slice(i, j); };
const one = re => { const m = re.exec(P); assert.ok(m, String(re)); return m[0]; };
const code = [one(/var auto = .*/), one(/var KEY = \{[^}]*\};/), one(/var NAME = \{[^}]*\};/), one(/LIMS = \[[^\]]*\]/).replace(/^/, 'var ') + ';', cut('  function url(t, all)', '  function revisit(')].join('\n');
const apts = [[1, '가', '구', '첫동'], [2, '나', '구', '동'], [3, '다', '구', '동']], dests = [{ ids: ['g'], key: 'sg', name: '강남', label: '강남역' }, { ids: ['s'], key: 'ss', name: '서울', label: '서울역' }];
const calls = [], history = { pushState: (s, t, u) => calls.push(['push', JSON.parse(JSON.stringify(s)), u]), replaceState: (s, t, u) => calls.push(['replace', JSON.parse(JSON.stringify(s)), u]) };
const M = new Function('apts', 'dests', 'W', 'FIRST', 'LAND', 'aptOf', 'cellOf', 'depart', 'foe', 'history', 'location', 'extra', code + '\nvar S, trail; return { url, read, kept, pathOf, save: function (s, t, push) { S = s; trail = t; save(push); } };')(
  apts, dests, { at: (u, v) => (u === 5 && v === -7 ? 9 : -1) }, { name: '가', dong: '첫동', dest: '강남' }, { z: 1, c: 1, w: 1, r: 1 }, a => ({ apt: a, key: 'a' + a[0] }), () => ({ spot: '5_-7', key: 'c9' }), d => ({ ...d }), h => ({ apt: apts[2], key: 'a3' }), history, { pathname: '/home.html' }, () => '');
const flat = t => ({ ...t, home: t.home.key, dest: t.dest.key, vs: t.vs && t.vs.key });
test('[v396] 상태 → 주소 → 상태가 그대로 돌아온다 (모든 카드 × 때 × 타는 것)', () => {
  const H = M.read(''), seen = [];
  for (const kind of ['time', 'gate', 'zero', 'land', 'duel', 'gu', 'wave', 'score']) for (const when of ['now', 'then']) for (const [bus, car] of [[0, 0], [1, 0], [2, 0], [0, 1], [0, 3]]) for (const card of kind === 'time' ? [null, 'like', 'reach', 'info'] : [null]) {
    if (car && ['gate', 'zero', 'duel'].includes(kind)) continue;   // 이 셋은 차로 보지 않는다
    const t = { ...H, kind, when, bus, car, card, sub: { land: 'w', wave: '40', score: 'g' }[kind] || '', pick: card === 'reach' ? 'from' : 'to', home: card === 'like' || card === 'info' ? { apt: apts[1], key: 'a2' } : { spot: '5_-7', key: 'c9' }, dest: dests[1], vs: kind === 'duel' ? { ids: ['g'], key: 'sg' } : null };
    assert.deepEqual(flat(M.read(M.url(t, true))), flat(t)); seen.push(1);
  }
  assert.ok(seen.length > 60);
});
test('[v396] 카드가 바뀌면 새 칸, 같은 카드면 고쳐 적고, 칸에는 지나온 카드가 다 들어 있다', () => {
  const a = { ...M.read(''), name: '처음' }, b = { ...a, name: '차', car: 1 }; M.save(b, [a, b], true); M.save(b, [a, b], false);
  assert.deepEqual(calls.map(c => c[0]), ['push', 'replace']); assert.equal(calls[0][2], '/home.html?h=1&to=g&r=1');
  const L = M.kept(calls[0][1]); assert.deepEqual(L.map(t => [t.name, t.car]), [['처음', 0], ['차', 1]]); for (const bad of [null, {}, { trail: [] }, { trail: [[1, 2]] }]) assert.equal(M.kept(bad), null);
});
test('[v396] 받은 주소 하나면 「처음」이 앞에 놓인다, 모르는 값은 첫 화면으로', () => {
  assert.deepEqual(M.pathOf('?v=u&r=1').map(t => [t.name, t.kind, t.car]), [['처음', 'time', 0], ['구별', 'gu', 1]]); assert.equal(M.pathOf('').length, 1); assert.equal(M.pathOf('?v=zz&r=9&h=777').length, 1);
});
test('[v396] 뒤로·앞으로 가기를 듣고, 폰에서는 지도부터 보인다', () => {
  assert.match(P, /addEventListener\('popstate'/); assert.match(P, /innerWidth < 900 \? \$\('map'\)/); assert.doesNotMatch(readFileSync(join(ROOT, 'js/home-asks.js'), 'utf8'), /더 막혀/);
});
