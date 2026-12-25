/* 교통 종합 점수 (data/score.bin · score.json, 화면 = home.html 「종합 점수는?」, v395)
 *
 * 듀엣 앱의 배점 그대로: 세 도심까지 전철 35 · 차 25 · GTX 입구까지 걷기 15 · 안 갈아타는 버스 10 · 동부간선 지하도로 나들목 10(2031년만) · 큰길 5 = 100점.
 * 서울 칸마다 저마다의 몫(0~1)을 재서 바이트(×250)로 담는다: [전철 지금, 전철 2031, 차 지금, 차 2031, GTX 지금, GTX 2031, 버스, 나들목, 큰길] × 칸 수
 *  - 전철: 걷기+전철로 도심·여의도·강남까지의 평균. 20분이면 만점, 65분이면 0점 (갈아타는 수고 10분은 안 넣음 — 듀엣과 다른 점)
 *  - 차: 저녁(6~8시)에 세 도심 저마다 가장 가까운 역까지의 평균. 10분이면 만점, 50분이면 0점
 *  - GTX: 걸어서 5분이면 만점, 30분이면 0점 / 버스: 도심마다 한 번에 가는 큰길 버스 20분이면 만점, 80분이면 0점, 셋의 평균
 *  - 나들목: 월릉·군자 나들목까지 저녁에 차로 5분이면 만점, 20분이면 0점 (듀엣 차 시간 2판) / 큰길: 폭 25m 넘는 길까지 곧은 거리 100m 안 만점, 500m 0점
 * 실행: node data/build_score.js (약 20초) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib'), ROOT = path.join(__dirname, '..');
const J = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')), AB = p => { const b = fs.readFileSync(path.join(ROOT, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, cl = v => Math.max(0, Math.min(1, v));
const lines = J('data/lines.geojson').features, st = J('data/stations.geojson').features, ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/route.js'), 'utf8').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
const RF = ctx.RouteFinder; RF.buildGraph(lines, st); RF.loadTransfers(J('data/transfer-times.json')); RF.loadHeadways(J('data/headways.json'));
const doc = J('data/walk-cells.json'), W = require('../js/walk-time.js').create({ RF, lines, doc, bin: fs.readFileSync(path.join(ROOT, 'data/walk-cells.bin')), stops: new Map(st.map(f => [f.properties.id, f.properties.lines || []])) }), n = W.seoul;
const L = require('../js/home-layers.js').create(W, J('data/centers.json')), C = require('../js/car-time.js').create({ doc: J('data/car-road.json'), bin: AB('data/car-road.bin'), W });
const B = require('../js/bus-time.js').create({ W, stops: AB('data/bus-stops.bin'), sets: [{ doc: J('data/bus-main.json'), bin: AB('data/bus-main.bin') }] });
const hubs = ['cbd', 'ybd', 'gbd'].map(k => J('data/access.json').destinations.find(d => d.id === k).member_ids), at = new Map(st.map(f => [f.properties.id, f.geometry.coordinates]));
const out = Array.from({ length: 9 }, () => new Float64Array(n));

for (const [q, w] of [[0, 'now'], [1, 'then']]) for (let i = 0; i < n; i++) {
  const e = W.ends(i), h = L.hubs(e, w), g = L.gate(e, w); out[q][i] = h.every(x => x.best < Infinity) ? cl((65 - (h[0].best + h[1].best + h[2].best) / 3) / 45) : 0; out[4 + q][i] = g ? cl((30 - g.min) / 25) : 0;
}
for (const [q, tn] of [[2, false], [3, true]]) {
  const sum = new Float64Array(n); for (const ids of hubs) { const near = new Float64Array(n).fill(1e9), seen = new Set(); for (const id of ids) { const [x, y] = W.toCell(...at.get(id)), c = W.near(x, y, 5); if (c < 0 || c >= n || seen.has(c)) continue; seen.add(c); const t = C.to(c, 2, tn); for (let i = 0; i < n; i++) { const m = C.min(t, i); if (m != null && m < near[i]) near[i] = m; } } for (let i = 0; i < n; i++) sum[i] += near[i]; }
  for (let i = 0; i < n; i++) out[q][i] = cl((50 - sum[i] / 3) / 40);
}
for (const ids of hubs) {   // 도심 쪽 정류소에서 거꾸로 버스 한 번
  const A = new Float64Array(B.n).fill(Infinity); B._.feet({ ids }, 'now').forEach(f => { A[f[0]] = f[1]; }); const t = B._.bus(A, -1).t;
  for (let i = 0; i < n; i++) { let b = Infinity; for (const f of B._.feet({ x: W.x[i], y: W.y[i], ends: W.ends(i) }, 'now')) if (t[f[0]] + f[1] < b) b = t[f[0]] + f[1]; out[6][i] += cl((80 - b) / 60) / 3; }
}
const byRow = (a, b) => a[2] - b[2] || (a[5] + a[6] < b[5] + b[6] ? -1 : a[5] + a[6] > b[5] + b[6] ? 1 : 0) || a[1] - b[1], csv = f => fs.readFileSync(path.join(__dirname, '_walk', f), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(l => l.split(','));
const cell = new Map(csv('cells.csv').slice(1).sort(byRow).map((c, i) => [c[0], i])), T = csv('duet_1225f/car2/04_서울_칸_차시간_마켓용_2판.csv'), kw = T[0].findIndex(h => h.includes('월릉나들목')), kg = T[0].findIndex(h => h.includes('군자나들목')); if (kw < 0 || kg < 0) throw new Error('나들목 칸 없음');
for (const r of T.slice(1)) if (r[kw] === '' || r[kg] === '') throw new Error('나들목 빈 칸 ' + r[0]); else out[7][cell.get(r[0])] = cl((20 - Math.min(+r[kw], +r[kg])) / 15);
{ // 큰길: 줄을 25m 마다 찍어 가까운 점까지의 거리
  const D = J('data/land-road.json'), G = new Map(), key = (x, y) => (x + 1000) * 4096 + y + 1000; for (const [, w, l] of D.road) { let x = 0, y = 0, px, py; for (let i = 0; i < l.length; i += 2) { x += l[i]; y += l[i + 1]; const X = x / D.scale, Y = y / D.scale; if (i) { const m = Math.ceil(Math.hypot(X - px, Y - py) * 4) || 1; for (let k = 0; k <= m; k++) { const u = px + (X - px) * k / m, v = py + (Y - py) * k / m, c = key(Math.floor(u), Math.floor(v)); (G.get(c) || G.set(c, []).get(c)).push(u, v); } } px = X; py = Y; } }
  for (let i = 0; i < n; i++) { let m = 6; const X = W.x[i], Y = W.y[i]; for (let u = -5; u <= 5; u++) for (let v = -5; v <= 5; v++) { const a = G.get(key(Math.floor(X) + u, Math.floor(Y) + v)); if (a) for (let k = 0; k < a.length; k += 2) { const d = Math.hypot(a[k] - X, a[k + 1] - Y); if (d < m) m = d; } } out[8][i] = cl((5 - m) / 4); }
}
const bin = Buffer.concat(out.map(a => Buffer.from(Uint8Array.from(a, v => Math.round(v * 250))))); fs.writeFileSync(path.join(__dirname, 'score.bin'), bin);
fs.writeFileSync(path.join(__dirname, 'score.json'), JSON.stringify({ schema: 'mincut/score/1', n, planes: ['railNow', 'railThen', 'carNow', 'carThen', 'gtxNow', 'gtxThen', 'bus', 'ramp', 'road'], full: 250, weights: [35, 25, 15, 10, 10, 5], names: ['세 도심까지 전철', '세 도심까지 차 (저녁)', 'GTX 입구까지 걷기', '안 갈아타는 버스', '지하도로 나들목 (2031년)', '큰길까지 거리'] }));
const wt = [35, 25, 15, 10, 10, 5], tot = (i, t) => out[t][i] * 35 + out[2 + t][i] * 25 + out[4 + t][i] * 15 + out[6][i] * 10 + (t ? out[7][i] * 10 : 0) + out[8][i] * 5;
for (const t of [0, 1]) { const v = []; for (let i = 0; i < n; i++) if (!W.bare[i]) v.push(tot(i, t)); v.sort((a, b) => a - b); console.log(t ? '2031' : '지금', '점수 5·25·50·75·95% ·끝', [0.05, 0.25, 0.5, 0.75, 0.95, 0.9999].map(p => v[Math.floor(p * v.length)].toFixed(1)).join(' ')); }
out.forEach((a, k) => { let s = 0, z = 0, f = 0, c = 0; for (let i = 0; i < n; i++) if (!W.bare[i]) { c++; s += a[i]; if (!a[i]) z++; if (a[i] >= 1) f++; } console.log(k, '평균', (s / c).toFixed(2), '0점', (z / c * 100).toFixed(0) + '%', '만점', (f / c * 100).toFixed(0) + '%'); });
console.log(Math.round(bin.length / 1024) + 'KB', '눌러서', Math.round(zlib.gzipSync(bin, { level: 9 }).length / 1024) + 'KB');
