// v389 '우리 집에서 몇 분' [버스도] — 전철만보다 늦어지지 않는지, 버스 계산이 짝을 다 따져 본 값과 같은지, 규칙(광역버스·회차지·서지 않는 정류소)을 지키는지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const rd = p => readFileSync(join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p)), req = createRequire(import.meta.url);
const ab = p => { const b = readFileSync(join(ROOT, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const lines = J('data/lines.geojson').features, st = J('data/stations.geojson').features, ctx = vm.createContext({ console });
vm.runInContext(rd('js/route.js').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder; RF.buildGraph(lines, st); RF.loadTransfers(J('data/transfer-times.json')); RF.loadHeadways(J('data/headways.json'));
const W = req(join(ROOT, 'js/walk-time.js')).create({ RF, lines, doc: J('data/walk-cells.json'), bin: readFileSync(join(ROOT, 'data/walk-cells.bin')), more: { doc: J('data/walk-gg.json'), bin: readFileSync(join(ROOT, 'data/walk-gg.bin')) }, stops: new Map(st.map(f => [f.properties.id, f.properties.lines || []])) });
const sets = ['bus-main', 'bus-town'].map(f => ({ doc: J(`data/${f}.json`), bin: ab(`data/${f}.bin`) })), stops = ab('data/bus-stops.bin'), names = J('data/bus-names.json');
const B = req(join(ROOT, 'js/bus-time.js')).create({ W, stops, sets });
const apts = J('data/walk-apts.json').apts, station = n => ({ ids: st.filter(f => f.properties.name_ko === n && f.geometry.coordinates[1] > 37 && f.geometry.coordinates[1] < 38.2).map(f => f.properties.id) });
const grey = (() => { for (let i = 5000; i < W.seoul; i++) if (!W.stops(i) && !W.bare[i] && B._.feet(W.cellPlace(i), 'now').length > 5) return i; })();   // 역은 멀고 정류소는 가까운 땅
const HOMES = [['서울 단지', W.aptPlace(apts[1050])], ['역이 먼 서울 땅', W.cellPlace(grey)], ['서울 역', station('강남')], ['경기 땅', W.cellPlace(W.seoul + 40000)]];

test('[v389] 자료 모양: 정류소·노선 줄 수가 맞고 배차는 한 시간 안, 노선 첫 정류소의 달린 시간은 0', () => {
  const n = sets[0].doc.stops; assert.equal(stops.byteLength, n * 4 + Math.ceil(n / 8)); assert.equal(names.length, n); assert.ok(n < 65536);
  for (const s of sets) {
    assert.equal(s.bin.byteLength, s.doc.n * 4); assert.equal(s.doc.routes.reduce((a, r) => a + r[2], 0), s.doc.n); const v = new DataView(s.bin); let p = 0;
    for (const r of s.doc.routes) { assert.ok(r[2] >= 2 && r[3] > 0 && r[3] <= 120 && r[4] < r[2], r[0]); assert.equal(v.getUint16(p * 4 + 2, true) & 16383, 0, r[0]); assert.doesNotMatch(r[0], /예약|학통|학생|등교|하교|퇴근/); p += r[2]; }
  }
});
for (const [when, dir] of [['now', 1], ['now', -1], ['then', 1]]) test(`[v389] 버스도 ≤ 전철만, 칸 색 = 길 설명, 토막을 더하면 전체 (${when}, ${dir > 0 ? '집에서' : '집으로'})`, () => {
  for (const [nm, pl] of HOMES) {
    const tb = dir > 0 ? W.from(pl, when) : W.to(pl, when), min = W.fill(tb), x = B.make(tb), o = B.fill(x, min); let up = 0;
    for (let i = 0; i < W.n; i++) { assert.ok(o[i] <= min[i]); if (o[i] < min[i]) up++; } assert.ok(up > 1000, nm);
    for (let i = 11; i < W.n; i += 1499) {
      const r = B.meet(x, W.cellPlace(i)), v = r ? Math.min(250, r.min) : 255; assert.ok(Math.abs(v - o[i]) <= 1, `${nm} ${W.dong(i)} ${v} ${o[i]}`); if (!r || !r.legs) continue;
      assert.equal(r.legs.reduce((s, g) => s + g.min, 0), r.min); const k = r.legs.filter(g => g.k !== 'walk').map(g => g.k).join('>');
      assert.ok(['bus', 'bus>bus', 'bus>rail', 'rail>bus', 'bus>rail>bus', 'bus>bus>rail', 'rail>bus>bus'].includes(k), k);
      for (const g of r.legs) if (g.k === 'bus') { assert.ok(g.b > g.a); const q = B.routes.find(z => z.a <= g.a && g.b < z.z); assert.equal(q.name, g.name); assert.ok(!(q.turn > g.a && q.turn < g.b), '회차지를 지나 탐 ' + g.name); assert.ok(!(q.kind === 4 && B._.seoul[g.from] && B._.seoul[g.to]), '광역버스로 서울 안에서만 탐 ' + g.name); assert.ok(!B._.skip[g.a] && !B._.skip[g.b]); }
    }
  }
});
test('[v389] 버스 한 번 = 탄 곳·내린 곳 짝을 모두 따져 본 값 (두 방향)', () => {
  const { bus, feet, at, run, skip, seoul } = B._;
  for (const [nm, pl] of HOMES) for (const dir of [1, -1]) {
    const A = new Float64Array(B.n).fill(Infinity), T = new Float64Array(B.n).fill(Infinity); feet(pl, 'now').forEach(f => { A[f[0]] = f[1]; });
    for (const r of B.routes) for (let i = r.a; i < r.z; i++) { if (skip[i]) continue; let t = r.wait; for (let j = i + 1; j < r.z; j++) { t += run[j]; if (skip[j] || (r.turn > i && r.turn < j) || (r.kind === 4 && seoul[at[i]] && seoul[at[j]])) continue; const [p, q] = dir > 0 ? [at[i], at[j]] : [at[j], at[i]]; if (A[p] + t < T[q]) T[q] = A[p] + t; } }
    const O = bus(A, dir).t; let n = 0; for (let s = 0; s < B.n; s++) { if (T[s] === Infinity) { assert.equal(O[s], Infinity); continue; } n++; assert.ok(Math.abs(O[s] - T[s]) < 1e-6, `${nm} ${names[s]} ${O[s]} ${T[s]}`); } assert.ok(n > 20, nm);
  }
});
test('[v389] 버스에서 내려 전철을 타는 계산 = 그 역에서 떠나는 표 (역 하나씩, 두 방향, 지금과 2031년)', () => {
  const at = n => { const id = station(n).ids; for (let i = 0; i < W.stations; i++) if (W.only(i) === false && W.ids(i).some(x => id.includes(x))) return i; };
  for (const nm of ['불광', '수서', '신림']) for (const when of ['now', 'then']) for (const dir of [1, -1]) {
    const i = at(nm), E = new Float64Array(W.stations).fill(Infinity); E[i] = 7; const pl = { ends: [[i, 7]], x: 0, y: 0 }, a = W.ride(E, when, dir).t, b = (dir > 0 ? W.from(pl, when) : W.to(pl, when)).t; let n = 0;
    for (let j = 0; j < W.stations; j++) if (j !== i && b[j] < Infinity && b[j] > 7) { n++; assert.ok(Math.abs(a[j] - b[j]) <= 0.51, `${nm} ${when} ${dir} ${W.ids(j)} ${a[j]} ${b[j]}`); } assert.ok(n > 300);
  }
});
test('[v389] 화면: 버스 코드와 자료는 누를 때만 받고, 배포 목록과 출처 표에 있다', () => {
  const h = rd('home.html'), p = rd('js/home-page.js'), b = rd('tools/build_public.js'), s = J('data/sources.json').sources;
  assert.doesNotMatch(h, /<script[^>]*bus-time/); assert.match(p, /script\('js\/bus-time\.js'\)/);
  for (const f of ['bus-stops.bin', 'bus-names.json', 'bus-main.json', 'bus-main.bin', 'bus-town.json', 'bus-town.bin']) { assert.ok(b.includes(`'data/${f}'`), f); assert.ok(s.some(x => x.feeds.includes('data/' + f)), f); }
});
test('[v389] 자료를 받는 사이에 되돌려 누르면 앞서 누른 것은 없던 일이 된다 (v390 질문 카드의 turn)', async () => {
  const src = process.env.HOME_PAGE ? readFileSync(process.env.HOME_PAGE, 'utf8') : rd('js/home-page.js'), cut = n => { const a = src.indexOf('  function ' + n + '('), b = src.indexOf('\n  }', a); assert.ok(a > 0 && b > a, n); return src.slice(a, b + 4).replace(/\r/g, ''); };
  const line = n => { const a = src.indexOf('  function ' + n + '('); assert.ok(a > 0, n); return src.slice(a, src.indexOf('\n', a)); }, one = src.match(/  var ONE = .*/)[0], names = src.match(/  var NAME = .*/)[0];
  const load = (ready) => {   // 화면 없이 상태 옮기는 함수만 돌린다. 자료는 wait 에 모아 두었다가 시험이 풀어 준다
    const c = vm.createContext({ log: [], wait: [], setTimeout: f => f(), window: ready ? { BusTime: 1 } : {}, Promise });
    vm.runInContext(`var H = { key: 'h' }, D = { key: 'd' }, S = { home: H, dest: D, kind: 'time', when: 'now', bus: 0, car: 0, card: null, pick: 'to', ask: 0 }, trail = [], seen = [], L = null, bus = { ask: 0, sets: [1, 1], made: [1, 1, 1] }, view = {}, $ = () => ({}), save = () => {}, track = () => {}, hush = () => {}, ask = () => {}, follow = () => log.push('follow'), recolor = () => log.push('recolor ' + S.kind), still = () => log.push('still ' + S.kind), show = still, grid = () => null, carFit = t => t, top2 = () => {}, fade = () => {}, colorsOf = () => {}, paint = () => {}, tables = new Map();
      var later = () => new Promise(ok => wait.push(ok)), car = {}, getCar = later, getBus = later, busReady = () => !!window.BusTime, layers = later, papers = later, getPrice = later, price = null;` + [one, names, line('snap'), line('alike'), line('twin'), line('step'), line('back'), cut('turn'), cut('go'), cut('move2'), cut('setWhen')].concat(src.match(/  var auto = .*/)[0]).join('\n') + ';trail = [snap("처음")];this.S = S; this.go = go; this.back = back; this.setWhen = setWhen; this.move2 = move2; this.names = () => trail.map(t => t.name).join(">");', c);
    c.done = async () => { for (let k = 0; k < 3; k++) { c.wait.splice(0).forEach(f => f()); for (let i = 0; i < 12; i++) await null; } }; return c;
  };
  let c = load(1); c.go('bus'); await c.done(); assert.equal(c.S.bus, 1); assert.equal(c.names(), '처음>버스'); assert.deepEqual([...c.log], ['recolor time']);
  c = load(); c.go('bus'); c.back(0); await c.done(); assert.equal(c.S.bus, 0, '처음으로 되돌렸는데 버스가 켜짐'); assert.equal(c.names(), '처음');
  c = load(); c.go('bus'); c.go('town'); await c.done(); assert.equal(c.S.bus, 2); assert.equal(c.names(), '처음>마을버스');
  c = load(); c.go('bus'); c.go('gate'); await c.done(); assert.equal(c.S.kind, 'gate'); assert.equal(c.S.bus, 0); assert.ok(!c.log.includes('recolor gate'), 'GTX 입구 지도에 걸리는 시간 값을 칠함');
  c = load(); c.go('gate'); c.setWhen('then'); await c.done(); assert.equal(c.S.kind, 'time', '2031년을 눌렀는데 앞서 누른 GTX 입구로 바뀜'); assert.equal(c.S.when, 'then');
  c = load(); c.go('gate'); c.move2('home', { key: 'x', name: 'x' }); await c.done(); assert.equal(c.S.home.key, 'x'); assert.equal(c.S.kind, 'time');
  c = load(1); c.go('then'); await c.done(); assert.equal(c.names(), '처음>2031년'); c.setWhen('now'); assert.equal(c.names(), '처음', '지도 위 단추로 되돌리면 길도 되돌아간다');
  c = load(1); c.go('like'); await c.done(); c.move2('home', { key: 'y', name: '행당대림' }); await c.done(); assert.equal(c.names(), '처음>비슷한 단지>행당대림'); assert.equal(c.S.card, null); c.move2('home', { key: 'z', name: '딴집' }); assert.equal(c.names(), '처음', '옛 단지 이름이 남음'); assert.equal(c.S.home.key, 'z');
  c = load(); for (const k of ['like', 'info', 'reach', 'bus', 'reach', 'then', 'now']) { c.go(k); await c.done(); } assert.equal(c.S.pick, 'from'); assert.ok(c.names().startsWith('처음') && c.names().split('>').length <= 5, c.names()); assert.equal(new Set(c.names().split('>')).size, c.names().split('>').length, '같은 이름 두 번: ' + c.names());
  c.back(0); await c.done(); assert.equal(c.names(), '처음'); assert.equal(c.S.pick, 'to'); assert.equal(c.S.bus, 0); assert.equal(c.S.card, null);
});
