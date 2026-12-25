/* 서울 찻길 그물 → 앱 자료 (data/car-road.bin · car-road.json, 계산 = js/car-time.js, 화면 = home.html 「차로 가면?」)
 *
 * 원자료: data/_walk/duet_1225e/road (클로드 듀엣, 깃 제외) — 찻길 Overture 2026-12-16 · 서울시 도로별 통행속도 2026-11 평일 21일 · 서비스링크 보간점.
 *   속도가 없는 큰길은 길 종류 평균, 골목은 시속 13km 어림. 갈림길에서 도는 시간·좌회전 금지·주차는 없다. 서울 안끼리만 맞다.
 * 모양 (little-endian, n = 점, e = 길, c = 서울 칸): 점 x·y(칸 자리 × 20 = 5m) int16×2n | 점마다 나가는 길 수 uint8×n | 길의 끝점 - 이 점 int16×e
 *   | 출근 초×2 uint16×e | 낮 - 출근 int16×e | 저녁 - 출근 int16×e (골목은 셋이 같아 0) | 칸마다 붙은 점 수 uint8×c | 붙은 점 uint16×k | 붙은 점까지 초×2 uint16×k.   칸 차례 = walk-cells
 *   .json = { n, e, c, k, tunnel: [지하도로인 길 차례…] }   ODbL-1.0 — 이 파일 그대로 받을 수 있게 data.html 에 적어 둔다
 * 실행: node data/build_car.js */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const R = path.join(__dirname, '_walk/duet_1225e/road'), rd = (d, f) => fs.readFileSync(path.join(d, f), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const doc = JSON.parse(fs.readFileSync(path.join(__dirname, 'walk-cells.json'), 'utf8'));
const toCell = (lng, lat) => { const g = lng - 127, l = lat - 37.55, v = [1, g, l, g * l, l * l, g * g, g * g * l, g * l * l, l * l * l, g * g * g]; return ['x', 'y'].map(k => doc.fit[k].reduce((s, a, i) => s + a * v[i], 0)); };
const P = rd(R, '찻길_점.csv'), E = rd(R, '찻길_길.csv'), C = rd(path.join(__dirname, '_walk/duet_1225f/car2'), '칸_찻길_세점까지_2판.csv')   /* 2판: 터널·고속도로에 바로 붙던 칸을 고침, 한 칸에 점이 셋보다 많을 수 있음 */, n = P.length;
if (n > 65535 || P.some((p, i) => +p[0] !== i)) throw new Error('점 번호가 차례대로가 아님');
const gate = new Set(); E.forEach(e => { if (e[7] === '1') { gate.add(+e[0]); gate.add(+e[1]); } });
// 줄이 많은 쪽부터 다시 매기지 않고 자리(y, x) 차례로 매긴다 — 이웃 번호가 가까워져 눌렀을 때 작다
const xy = P.map(p => toCell(+p[2], +p[1])), order = P.map((_, i) => i).sort((a, b) => Math.round(xy[a][1] / 5) - Math.round(xy[b][1] / 5) || xy[a][0] - xy[b][0]), no = new Int32Array(n); order.forEach((o, i) => { no[o] = i; });
const L = E.map(e => ({ a: no[+e[0]], b: no[+e[1]], s: [3, 4, 5].map(k => Math.max(1, Math.round(+e[k] * 2))), t: e[7] === '1' })).sort((p, q) => p.a - q.a || p.b - q.b), e = L.length;
if (L.some(l => l.s.some(v => !(v >= 0 && v <= 65535)))) throw new Error('초가 이상함');
// 칸 번호(듀엣) → 앱 칸 차례. build_walk_cells.js 의 byRow 와 같은 차례
const byRow = (a, b) => a[2] - b[2] || (a[5] + a[6] < b[5] + b[6] ? -1 : a[5] + a[6] > b[5] + b[6] ? 1 : 0) || a[1] - b[1];
const cells = fs.readFileSync(path.join(__dirname, '_walk/cells.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => l.split(',')).sort(byRow);
if (cells.length !== doc.n) throw new Error('칸 수가 다름'); const at = new Map(cells.map((c, i) => [c[0], i])), near = cells.map(() => []);
for (const [c, p, s] of C) { if (!at.has(c)) throw new Error('모르는 칸 ' + c); if (gate.has(+p) && +p >= 49417 && +p <= 49424) throw new Error('나들목에 붙은 칸 ' + c); near[at.get(c)].push([no[+p], Math.round(+s * 2)]); }
if (near.some(a => !a.length || a.length > 30)) throw new Error('점이 안 붙은 칸');
// 칸 번호가 정말 같은 자리인지: 칸 가운데와 붙은 점의 거리가 붙은 초(분속 150m)와 맞아야 한다
let bad = 0; near.forEach((a, i) => { const [p, s] = a[0], q = xy[order[p]], w = toCell(+cells[i][4], +cells[i][3]), d = Math.hypot(q[0] - w[0], q[1] - w[1]) * 100 / 150 * 60; if (Math.abs(d - s / 2) > 12) bad++; });
console.log('자리가 안 맞는 칸', bad, '/', cells.length); if (bad > cells.length * 0.01) throw new Error('칸 번호가 어긋남');
const k = near.reduce((s, a) => s + a.length, 0), buf = [], i16 = v => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeInt16LE(x, i * 2)); buf.push(b); }, u16 = v => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16LE(x, i * 2)); buf.push(b); }, u8 = v => buf.push(Buffer.from(v));
const deg = new Array(n).fill(0); L.forEach(l => deg[l.a]++); if (Math.max(...deg) > 255) throw new Error('갈래가 너무 많음');
const pad = () => { if (buf.reduce((s, b) => s + b.length, 0) % 2) buf.push(Buffer.alloc(1)); };
i16(order.map(o => Math.round(xy[o][0] * 20))); i16(order.map(o => Math.round(xy[o][1] * 20))); u8(deg); pad(); i16(L.map(l => (l.b - l.a) << 16 >> 16)); u16(L.map(l => l.s[0])); for (const t of [1, 2]) i16(L.map(l => l.s[t] - l.s[0]));
u8(near.map(a => a.length)); pad(); u16(near.flatMap(a => a.map(p => p[0]))); u16(near.flatMap(a => a.map(p => p[1])));
const bin = Buffer.concat(buf); fs.writeFileSync(path.join(__dirname, 'car-road.bin'), bin);
fs.writeFileSync(path.join(__dirname, 'car-road.json'), JSON.stringify({ schema: 'mincut/car-road/1', licence: 'ODbL-1.0', attribution: '© OpenStreetMap contributors, Overture Maps Foundation · 서울특별시 통행속도(2026년 11월)', n, e, c: near.length, k, tunnel: L.flatMap((l, i) => l.t ? [i] : []) }));
console.log('점', n, '길', e, '칸-점', k, Math.round(bin.length / 1024) + 'KB', '눌러서', Math.round(zlib.gzipSync(bin, { level: 9 }).length / 1024) + 'KB', '지하도로', L.filter(l => l.t).length);
