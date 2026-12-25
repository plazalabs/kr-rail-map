// v384 '우리 집에서 몇 분' (home.html) — 걷기 자료 + 길찾기 합이 길찾기와 같은 말을 하는지, 2031년이 지금보다 느려지지 않는지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
const lines = J('data/lines.geojson').features, st = J('data/stations.geojson').features;
const ctx = vm.createContext({ console });
vm.runInContext(rd('js/route.js').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder; RF.buildGraph(lines, st); RF.loadTransfers(J('data/transfer-times.json')); RF.loadHeadways(J('data/headways.json'));
const doc = J('data/walk-cells.json'), bin = readFileSync(join(ROOT, 'data/walk-cells.bin')), apts = J('data/walk-apts.json').apts;
const gg = J('data/walk-gg.json'), ggBin = readFileSync(join(ROOT, 'data/walk-gg.bin')), ALL = doc.stations.concat(gg.stations);
const W = createRequire(import.meta.url)(join(ROOT, 'js/walk-time.js')).create({ RF, lines, doc, bin, more: { doc: gg, bin: ggBin } });
const id = n => st.filter(f => f.properties.name_ko === n && f.geometry.coordinates[1] > 37 && f.geometry.coordinates[1] < 38.2 && f.geometry.coordinates[0] < 127.8).map(f => f.properties.id);
const T = Object.fromEntries(['강남', '광화문', '여의도'].map(d => [d, { now: W.table(id(d), 'now'), then: W.table(id(d), 'then') }]));

test('[v384] 자료 모양: 칸·아파트가 가리키는 역 번호가 모두 있고 bin 길이가 맞다', () => {
  const ids = new Set(st.map(f => f.properties.id));
  assert.deepEqual(ALL.flat().filter(s => !ids.has(s)), []);
  for (const [d, b] of [[doc, bin], [gg, ggBin]]) {
    assert.equal(b.length, d.n + d.total * 3); let n = 0; for (let i = 2; i < d.runs.length; i += 4) n += d.runs[i]; assert.equal(n, d.n);
    for (let p = d.n; p < b.length; p += 3) assert.ok(b.readUInt16LE(p) < ALL.length);
  }
  const spot = new Set(); for (let i = 0; i < W.n; i++) spot.add(W.x[i] + ',' + W.y[i]); assert.equal(spot.size, W.n, '같은 자리 칸이 둘 없다');
  assert.equal(new Set(doc.gu.map(g => g[0])).size, 25, '서울 25개 구 이름이 모두 있다'); assert.ok(gg.cities.length === 27);
  for (const a of apts) { assert.ok(a.length >= 8 && a.length % 2 === 0, a[1]); for (let p = 8; p < a.length; p += 2) assert.ok(a[p] < doc.stations.length); }
  assert.ok(apts.filter(a => a.length === 8).length <= 10, '걸어서 갈 역이 없는 서울 단지는 몇 곳뿐 (버스로는 간다)');
  assert.equal(new Set(apts.map(a => a[0])).size, apts.length);
  assert.ok(!apts.some(a => a[0] === 6019), '잠실5단지는 2915 하나만');
});
test('[v384] 2031년이 지금보다 느린 칸이 없다', () => {
  for (const d in T) { const a = W.fill(T[d].now), b = W.fill(T[d].then); let slow = 0; a.forEach((v, i) => { if (v !== 255 && b[i] > v + (/^(고양|파주)시/.test(W.dong(i)) ? 2 : 0)) slow++; }); assert.ok(slow === 0, d + ' ' + slow + '칸'); }   // 고양·파주: GTX-A 가 새 역 창릉에 서면 1~2분 늦어지는 게 맞다
});
test('[v384] 화면의 전철 시간 = 길찾기(findRoute) 시간, 우리 집에서 본 값 = 가는 곳에서 본 값, 1분 안', () => {
  const bad = [], off = []; let n = 0, none = 0;
  const to = [...['강남', '광화문', '판교', '연신내', '수서'].map(d => [d, { ids: id(d) }]), ...[5000, 15000, 22000, 33000, 50000, 80000, 110000].map(c => ['칸' + c, W.cellPlace(c)])];
  const back = {}; for (const [d, pl] of to) back[d] = { now: W.to(pl, 'now'), then: W.to(pl, 'then') };
  for (let i = 40; i < apts.length; i += 430) for (const w of ['now', 'then']) {
    const home = W.aptPlace(apts[i]), F = W.from(home, w);
    for (const [d, pl] of to) {
      const r = W.meet(F, pl), q = W.meet(back[d][w], home), tag = [apts[i][1], d, w].join(' '); n++;
      if (r && q && Math.abs(r.min - q.min) > 1 && Math.abs(r.min - q.min) <= 4) off.push(tag); else if (!r !== !q || (r && Math.abs(r.min - q.min) > 4)) bad.push('두 방향 ' + tag + ' ' + (r && r.min) + ' ' + (q && q.min));
      if (!r) continue; if (r.walk + r.ride + r.walk2 !== r.min) bad.push('합 ' + tag);
      if (r.foot) continue; const p = W.path(F, r);
      if (!p) none++; else if (Math.abs(p.minutes - r.ride) > 1) bad.push('길 ' + tag + ' ' + p.minutes + ' ' + r.ride);
    }
  }
  assert.ok(n > 200); assert.deepEqual(bad, []); assert.ok(off.length <= n * 0.02, '두 방향이 2~4분 다른 것 ' + off.length + '/' + n + ' ' + off.slice(0, 5)); assert.ok(none <= n * 0.02, '길 없음 ' + none);
});
test('[v384] 지도를 누르면 집은 그대로, 가는 곳이 바뀐다 (회장 지적 12-25)', () => {
  const j = rd('js/home-page.js'), h = rd('home.html');
  assert.match(j, /pick: 'to', bus: 0, car: 0, sub: '', vs: null, card: null, ask: 0 \}/); assert.match(j, /if \(S\.pick === 'to'\) \{[^}]*setDest\(cellOf\(i\)\)/);
  assert.match(h, /data-p="to" aria-pressed="true">가는 곳</);
  const home = W.aptPlace(apts[100]), F = W.from(home, 'now'), all = W.fill(F);
  for (let c = 0; c < W.n; c += 1500) { const r = W.meet(F, W.cellPlace(c)); assert.ok(r ? Math.abs(all[c] - Math.min(250, r.min)) <= 1 : all[c] === 255, '칸 색 = 누른 값 ' + c); }
});
test('[v384] GTX 승강장은 그 노선을 처음 탈 때만 쓴다', () => {
  assert.ok(Object.keys(doc.only).length >= 15);
  const i = Object.keys(doc.only).find(k => doc.only[k].includes('gtx-c') || doc.only[k].some(l => l.startsWith('gtx-c')));
  assert.equal(T['강남'].now.t[i], Infinity, 'GTX-C 는 아직 안 열렸다');
  assert.ok(T['강남'].then.t[i] < 60);
});
test('[v384] 아직 안 연 GTX 승강장까지 걷는 시간을 지금 값으로 쓰지 않는다', () => {
  const a = apts.find(x => x[0] === 1560), pl = W.aptPlace(a), g = id('광운대');
  const plain = Math.min(...pl.ends.filter(e => !doc.only[e[0]] && doc.stations[e[0]].some(s => g.includes(s))).map(e => e[1]));
  assert.equal(W.meet(W.from(pl, 'now'), { ids: g }).min, Math.round(plain));
});
test('[v384] 화면 연결: 저장 목록·배포 목록·입구·출처', () => {
  const sw = rd('sw.js'), pub = rd('tools/build_public.js');
  for (const f of ['home.html', 'js/walk-time.js', 'js/home-page.js']) assert.ok(sw.includes("'./" + f + "'"), 'sw ' + f);
  for (const f of ['home.html', 'data/walk-cells.json', 'data/walk-cells.bin', 'data/walk-apts.json', 'data/walk-gg.json', 'data/walk-gg.bin']) assert.ok(pub.includes("'" + f + "'"), 'dist ' + f);
  assert.match(rd('index.html'), /href="home\.html\?ref=entry-map"/); assert.match(rd('gtx.html'), /href="home\.html\?ref=entry-gtx"/);
  const h = rd('home.html'); assert.match(h, /© OpenStreetMap contributors/); assert.match(h, /추정값/); assert.ok(!/카카오/.test(h + rd('js/home-page.js')));
});
test('[v384] 서비스 워커가 미리 받는 파일이 배포 목록에 다 있다 (하나라도 없으면 설치가 통째로 실패)', () => {
  const pub = rd('tools/build_public.js'), dirs = ['js/', 'css/', 'line/', 'icons/', 'image/', 'vendor/'];
  const shell = [...rd('sw.js').match(/const APP_SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']+)'/g)].map(m => m[1]);
  assert.ok(shell.length > 50);
  assert.deepEqual(shell.filter(f => !dirs.some(d => f.startsWith(d)) && !pub.includes("'" + f + "'")), []);
});
test('[v384] 지도 키우기: 단추·두 손가락·휠이 있고 25개 구를 다 적는다 (회장 지적 12-25)', () => {
  const h = rd('home.html'), j = rd('js/home-page.js');
  assert.ok(!j.includes('기다림과 전철'), '말은 쉽게 (회장 지적 12-25)');
  assert.ok(apts.some(a => a[5] === 1) && apts.some(a => a[5] === 2), '찾은 정문과 짐작한 정문을 가른다');
  for (const id of ['zin', 'zout', 'zall']) assert.match(h, new RegExp('id="' + id + '" aria-label='));
  for (const ev of ['wheel', 'touchstart', 'touchmove']) assert.ok(j.includes("m.addEventListener('" + ev + "'"), ev);
  assert.match(j, /ring, fs, true\)/, '구 이름은 자리가 없어도 꼭 적는다');
});
test('[v385] 집(아파트·역·짚은 곳) × 가는 곳(아파트·역·짚은 곳) × 단추 2개: 분이 같고 사라지지 않는다 (로컬 검사 12-25)', () => {
  const kinds = { 아파트: [W.aptPlace(apts[100]), W.aptPlace(apts[3000])], 역: ['수원', '일산', '의정부'].map(n => ({ ids: id(n) })), 칸: [15000, 50000, 110000].map(W.cellPlace) }, bad = []; let n = 0, off = 0;
  for (const p of kinds.역) assert.ok(p.ids.length, '역을 못 찾음');
  const all = Object.entries(kinds).flatMap(([k, L]) => L.map((p, i) => [k + i, p])), F = new Map();
  for (const w of ['now', 'then']) { for (const [k, p] of all) F.set(k + w, [W.from(p, w), W.to(p, w)]);
    for (const [a, h] of all) for (const [b, d] of all) { if (a === b) continue; n++;
      const r = W.meet(F.get(a + w)[0], d), q = W.meet(F.get(b + w)[1], h), gap = r && q ? Math.abs(r.min - q.min) : 0, tag = [a, b, w, r && r.min, q && q.min].join(' ');
      if (!r || !q || gap > 4) bad.push(tag); else if (gap > 1) off++;
      if (q && q.walk + q.ride + q.walk2 !== q.min) bad.push('합 ' + tag);
    } }
  assert.deepEqual(bad, []); assert.ok(n > 100 && off <= n * 0.03, off + '/' + n);
  const g = { ids: id('강남') }, s = { ids: id('수원') }; for (const [w, m] of [['now', 64], ['then', 38]]) assert.equal(W.meet(W.to(g, w), s).min, m);
});
test('[v385] 역이 없을 때 어느 쪽인지 안다 · 굵은 선 · 버스 안내 · 2031년 단추는 지도 위', () => {
  assert.equal(W.served({ ids: id('강남') }, 'now'), true); assert.equal(W.served({ ends: [], x: 0, y: 0 }, 'now'), false);
  const h = rd('home.html'); assert.match(h, /걷기와 전철만 잰 시간입니다\./); assert.ok(!h.includes('검은 금')); const seg = h.indexOf('id="seg"'); assert.ok(seg > h.indexOf('id="map"') && seg < h.indexOf('id="num"'), '2031년 단추는 지도 위, 큰 숫자 바로 앞');
});
test('[v386] 정문을 주소로 짐작한 단지는 "정문 근처에서"라고 적는다 (회장 결정 12-25)', () => {
  assert.match(rd('js/home-page.js'), /H\.apt\[5\] === 1 \? ' 정문에서' : ' 정문 근처에서'/);
  assert.ok(apts.every(a => [0, 1, 2].includes(a[5])) && apts.filter(a => a[5] === 2).length > 0);
});
test('[v387] 청산·야목은 바른 역 자리에서 잰다: 역이 선 칸은 걸어서 6분 안', () => {
  for (const n of ['청산', '야목']) {
    const f = st.find(x => x.properties.name_ko === n && x.geometry.coordinates[1] > 37 && x.geometry.coordinates[0] < 127.8), q = W.toCell(...f.geometry.coordinates), c = W.near(q[0], q[1], 3);
    assert.ok(c >= 0, n); const e = W.cellPlace(c).ends.find(x => ALL[x[0]].includes(f.properties.id)); assert.ok(e && e[1] <= 6, n + ' ' + (e && e[1]));
  }
});
test('[v388] GTX 입구로 들어가 같은 역 일반 출구로 0분에 나오지 않는다 (비판 2차 12-25: 덕정역 18분이 2.6분이던 것)', () => {
  const only = Object.assign({}, doc.only, gg.only), seen = new Set(); let n = 0;
  for (let c = 0; c < W.n; c++) { const e = W.ends(c); for (const g of e) { if (!only[g[0]] || seen.has(g[0])) continue;
    const r = e.find(x => !only[x[0]] && ALL[x[0]].some(s => ALL[g[0]].includes(s))); if (!r || r[1] - g[1] < 3) continue; seen.add(g[0]); n++;
    for (const w of ['now', 'then']) { const t = W.from(W.cellPlace(c), w); assert.ok(!(t.g[r[0]].only && ALL[r[0]].includes(t.g[r[0]].id)), W.dong(c) + ' ' + t.t[r[0]] + ' < ' + r[1]); } } }
  assert.ok(n >= 4, String(n));
});
