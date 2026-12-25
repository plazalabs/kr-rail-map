/* 버스 원자료 → 앱 자료 (data/bus-stops.bin · bus-main.bin/json · bus-town.bin/json · bus-names.json, 화면 = home.html [버스도])
 *
 * 원자료: data/_walk/bus_time/*.csv (깃 제외, data/_walk/tools/bustime4.py 가 만듦)
 *   서울시 OA-21217 정류장 구간별 운행시간(평일 10일) · OA-1095 노선별 정류소 · TOPIS 배차 · 경기도 버스 기반정보(data.go.kr 15080658)
 * 모양 (모두 little-endian)
 *   bus-stops.bin = 정류소마다 [x×10 int16, y×10 int16] (칸 자리 단위 = 100m, walk-cells 와 같은 자리) 뒤에 서울 안인지 비트
 *   bus-main/town.bin = 노선을 이어 붙인 것. 정류소마다 [정류소 번호 uint16, 앞 정류소에서 초 14비트 | 어림 1비트(14) | 서지 않음 1비트(15) uint16]
 *   .json = { n: 정류소 차례 줄 수, routes: [[노선번호, 종류, 정류소 수, 배차×2, 회차 차례(0 = 모르거나 한 바퀴 도는 노선)]…] }  종류: 0 서울 광역·1 간선·2 지선·3 마을 / 4 경기 광역·5 일반·6 농어촌·7 마을
 * 실행: node data/build_bus.js
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..'), B = path.join(__dirname, '_walk/bus_time'), J = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const split = l => { if (!l.includes('"')) return l.split(','); const o = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
const csv = f => { const L = fs.readFileSync(path.join(B, f), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(split), h = L[0]; return { ix: Object.fromEntries(h.map((k, i) => [k, i])), rows: L.slice(1) }; };
const KIND = { '서울광역': 0, '서울간선': 1, '서울지선': 2, '서울마을': 3, '경기광역': 4, '경기일반좌석': 5, '경기농어촌': 6, '경기마을': 7 };

const cells = J('data/walk-cells.json');
const toCell = (lng, lat) => { const g = lng - 127, l = lat - 37.55, v = [1, g, l, g * l, l * l, g * g, g * g * l, g * l * l, l * l * l, g * g * g]; return ['x', 'y'].map(k => cells.fit[k].reduce((s, a, i) => s + a * v[i], 0)); };
const R = csv('버스노선_4판.csv'), use = new Map(R.rows.filter(r => r[R.ix['계산에 씀']] === '1').map(r => [r[R.ix['노선ID']], r]));
const T = csv('버스정류소_3판.csv'), where = new Map(T.rows.map(r => [r[0], r]));
const S = csv('버스마디_시간_4판.csv'), g = k => S.ix[k], routes = new Map();
for (const r of S.rows) {
  const id = r[g('노선ID')]; if (!use.has(id)) continue;
  let q = routes.get(id); if (!q) routes.set(id, q = [[r[g('앞 정류소ID')], 0, 0, +r[g('앞 서지 않음')]]]);
  if (q[q.length - 1][0] !== r[g('앞 정류소ID')]) throw new Error('차례가 끊김 ' + id + ' ' + r[g('차례')]);
  const s = r[g('출근초')]; if (s === '' || +s > 16383) throw new Error('시간 없음 ' + id + ' ' + r[g('차례')]);
  q.push([r[g('정류소ID')], +s, +(r[g('근거')] === '3'), +r[g('서지 않음')]]);
}
const seen = new Set(); routes.forEach(q => q.forEach(s => seen.add(s[0])));
const stops = [...seen].map(id => { const w = where.get(id); if (!w) throw new Error('정류소 자리 없음 ' + id); const c = toCell(+w[3], +w[2]); return { id, name: w[1], x: Math.round(c[0] * 10), y: Math.round(c[1] * 10), seoul: +(+id.slice(0, 3) >= 100 && +id.slice(0, 3) <= 125) }; })
  .sort((a, b) => a.y - b.y || a.x - b.x);
if (stops.length > 65535) throw new Error('정류소가 65,535 곳을 넘음');
const no = new Map(stops.map((s, i) => [s.id, i])), n = stops.length;
const sb = Buffer.alloc(n * 4 + Math.ceil(n / 8)); stops.forEach((s, i) => { sb.writeInt16LE(s.x, i * 4); sb.writeInt16LE(s.y, i * 4 + 2); if (s.seoul) sb[n * 4 + (i >> 3)] |= 1 << (i & 7); });
const out = { 'bus-stops.bin': sb, 'bus-names.json': Buffer.from(JSON.stringify(stops.map(s => s.name))) };
for (const [f, town] of [['bus-main', false], ['bus-town', true]]) {
  const list = [], buf = [];
  for (const [id, q] of routes) {
    const r = use.get(id), k = r[0] === '경기' && /직행좌석|광역급행/.test(r[R.ix['세부종류']]) ? 4 : KIND[r[0] + r[1]]; if (k === undefined) throw new Error('모르는 종류 ' + r[0] + r[1]); if ((r[1] === '마을') !== town) continue;
    const turn = +r[R.ix['회차 차례']] || 0; if (turn > q.length) throw new Error('회차 차례가 노선보다 김 ' + id);
    list.push([r[R.ix['노선번호']], k, q.length, Math.round(+r[R.ix['출퇴근배차']] * 2), turn < q.length ? turn : 0]);
    for (const s of q) { const b = Buffer.alloc(4); b.writeUInt16LE(no.get(s[0]), 0); b.writeUInt16LE(s[1] | s[2] << 14 | s[3] << 15, 2); buf.push(b); }
  }
  out[f + '.bin'] = Buffer.concat(buf); out[f + '.json'] = Buffer.from(JSON.stringify({ n: buf.length, stops: n, routes: list }));
  console.log(f, '노선', list.length, '정류소 차례', buf.length);
}
for (const [f, b] of Object.entries(out)) { fs.writeFileSync(path.join(__dirname, f), b); console.log(f, Math.round(b.length / 1024) + 'KB', '눌러서', Math.round(zlib.gzipSync(b, { level: 9 }).length / 1024) + 'KB'); }
console.log('정류소', n, '서울 안', stops.filter(s => s.seoul).length);
