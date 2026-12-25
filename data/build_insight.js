/* 교통과 집값 겹쳐 보기 (data/insight.json, 화면 = home.html 「새 노선 동네의 집값은?」, v397)
 *
 * 서울 동마다 [지금 분, 2031년 분, 예상보다 더 빨라지는 분, 집값 %, 아래 %, 위 %]
 *  - 분: 건물 있는 100m 칸마다 도심·여의도·강남까지 전철로 걸리는 시간(걷기 포함)의 평균을 다시 동으로 평균. 걸어서 30분 안에 역이 없는 칸은 뺀다.
 *  - 예상: 동 전체에 지금 분 → 2031년 분의 직선을 긋고, 그 선보다 얼마나 더 빠른가. 지금 먼 동네가 더 줄어드는 것은 당연하니 그 몫을 뺀 값이다.
 *  - 집값: 듀엣이 국토교통부 실거래로 센 표(data/_walk/duet_1225g, 2006~2016년과 2025~2026년 11월을 같은 단지끼리, 크기·지은 때·옛날 값을 맞춘 뒤 앞선 정도). 거래가 적으면 null, 단지가 한두 곳뿐이면 범위가 null
 * 0.3㎢(30칸)보다 작은 동은 교통을 견주지 않는다. 실행: node data/build_insight.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), ROOT = path.join(__dirname, '..'), J = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')), LEAST = 30, FAST = 4;
const lines = J('data/lines.geojson').features, st = J('data/stations.geojson').features, ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/route.js'), 'utf8').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder; RF.buildGraph(lines, st); RF.loadTransfers(J('data/transfer-times.json')); RF.loadHeadways(J('data/headways.json'));
const W = require('../js/walk-time.js').create({ RF, lines, doc: J('data/walk-cells.json'), bin: fs.readFileSync(path.join(ROOT, 'data/walk-cells.bin')), stops: new Map(st.map(f => [f.properties.id, f.properties.lines || []])) });
const L = require('../js/home-layers.js').create(W, J('data/centers.json')), D = new Map();
for (let i = 0; i < W.seoul; i++) {
  if (W.bare[i]) continue; const k = W.dong(i), r = D.get(k) || D.set(k, { n: 0, m: 0, a: 0, b: 0 }).get(k), e = W.ends(i); r.n++;
  const t = ['now', 'then'].map(w => L.hubs(e, w).reduce((s, h) => s + h.best, 0) / 3); if (t[0] < Infinity && t[1] < Infinity) { r.m++; r.a += t[0]; r.b += t[1]; }
}
const P = new Map(fs.readFileSync(path.join(__dirname, '_walk/duet_1225g/13_서울_동별_집값_1판.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => { const c = l.split(','), f = v => v === '' ? null : +v; return [c[0] + ' ' + c[1], [f(c[5]), f(c[6]), f(c[7])]]; }));
const big = [...D].filter(([, r]) => r.n >= LEAST && r.m / r.n >= 0.5).map(([k, r]) => ({ k, a: r.a / r.m, b: r.b / r.m }));
const ma = big.reduce((s, r) => s + r.a, 0) / big.length, mb = big.reduce((s, r) => s + r.b, 0) / big.length, s1 = big.reduce((s, r) => s + (r.a - ma) * (r.b - mb), 0) / big.reduce((s, r) => s + (r.a - ma) ** 2, 0), s0 = mb - s1 * ma;
const res = big.reduce((s, r) => s + (r.b - s0 - s1 * r.a) ** 2, 0), tot = big.reduce((s, r) => s + (r.b - mb) ** 2, 0), one = v => +v.toFixed(1), out = {};
for (const k of D.keys()) { const r = big.find(x => x.k === k), p = P.get(k); if (!p) throw new Error('집값 표에 없는 동 ' + k); out[k] = [r ? one(r.a) : null, r ? one(r.b) : null, r ? one(s0 + s1 * r.a - r.b) : null, ...p]; }
fs.writeFileSync(path.join(__dirname, 'insight.json'), JSON.stringify({ schema: 'mincut/insight/1', fast: FAST, dear: 3, line: [+s0.toFixed(3), +s1.toFixed(4)], fit: +(1 - res / tot).toFixed(3), dongs: out }));
const A = Object.entries(out), fast = r => r[2] != null && r[2] >= FAST, dear = r => r[3] != null && r[3] >= 3 && r[4] != null && r[4] > 0;
console.log('동', A.length, '견준 동', big.length, '직선', s0.toFixed(2), s1.toFixed(3), '맞는 정도', (1 - res / tot).toFixed(3));
console.log('교통 앞섬', A.filter(x => fast(x[1])).length, '집값 앞섬', A.filter(x => dear(x[1])).length, '둘 다', A.filter(x => fast(x[1]) && dear(x[1])).map(x => x[0] + ' ' + x[1][2] + '분 ' + x[1][3] + '%').join(', '));
const both = A.filter(x => x[1][2] != null && x[1][3] != null), mx = f => both.reduce((s, x) => s + f(x[1]), 0) / both.length, ex = mx(r => r[2]), ey = mx(r => r[3]); console.log('둘의 관계(상관)', (mx(r => (r[2] - ex) * (r[3] - ey)) / Math.sqrt(mx(r => (r[2] - ex) ** 2) * mx(r => (r[3] - ey) ** 2))).toFixed(2), '동', both.length);
console.log('교통 위 12', A.filter(x => x[1][2] != null).sort((a, b) => b[1][2] - a[1][2]).slice(0, 12).map(x => x[0] + ' ' + x[1].slice(0, 5).join('/')).join(' | '));
